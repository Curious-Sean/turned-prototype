import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { GILT_MINUTEN, handyfotosErstellen, HOECHSTENS_VERSUCHE, jpegOhneAngaben } from "../src/server/handyfoto";
import { handyAppErstellen, wegPerTunnel } from "../src/server/handytunnel";
import { fotoVerschluesseln } from "../src/shared/fotoschluessel";
import { HANDYFOTOS_JE_CODE, handyfotoSchema, handykanalSchema } from "../src/shared/schemas";
import { freieSession, personAnmelden, umgebungErstellen, URSPRUNG, type Umgebung } from "./umgebung";

// Ticket 505: Fotos vom Handy per QR-Code. Das Token darf nur hochladen, solange der Computer danach fragt und höchstens 50 Fotos.
// Ticket 508: Das Handy verschlüsselt, und über den Tunnel erreicht es nur die Seite zum Hochladen.

let u: Umgebung;
let uhr = new Date("2026-12-25T10:00:00Z");
let bereit = true;
const fotos = handyfotosErstellen(() => uhr);
beforeAll(async () => {
  u = await umgebungErstellen([], undefined, {
    jetzt: () => uhr,
    handyfotos: fotos,
    handyweg: () => Promise.resolve(bereit ? { adresse: "https://a-b.z1.trycloudflare.com", ueberCloudflare: true } : null),
  });
});
afterAll(async () => {
  await u.schliessen();
});

const text = (t: string) => [...new TextEncoder().encode(t)];
const abschnitt = (marke: number, inhalt: number[]) => [0xff, marke, (inhalt.length + 2) >> 8, (inhalt.length + 2) & 0xff, ...inhalt];
const KOPF = [0xff, 0xd8, ...abschnitt(0xe0, text("JFIF"))];
/** Bilddaten mit FF 00 und einer Neustartmarke, die keine Abschnitte beginnen. */
const BILD = [...abschnitt(0xda, [1, 2]), 7, 0xff, 0x00, 8, 0xff, 0xd0, 9, 0xff, 0xd9];
const SAUBER = new Uint8Array([...KOPF, ...BILD]);
const MIT_EXIF = new Uint8Array([...KOPF, ...abschnitt(0xe1, text("Exif GPS 47.05")), ...abschnitt(0xfe, text("iPhone")), ...BILD, ...text("Anhang")]);

async function oeffnen(cookie: string) {
  const antwort = await u.anfrage(`/api/sessions/${await freieSession(u, cookie)}/handykanal`, { cookie, body: {} });
  expect(antwort.status).toBe(201);
  return handykanalSchema.parse(await antwort.json());
}
/** Wie das Handy: ohne Cookie, mit der Herkunft einer anderen Adresse. */
async function hochladen({ token, schluessel }: { token: string; schluessel: string }, daten = SAUBER) {
  return (await u.app.request(`${URSPRUNG}/api/handyfoto`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, origin: "http://192.168.1.20:3000" },
    body: fotoVerschluesseln(Buffer.from(schluessel, "base64url"), daten),
  })).status;
}
const abholen = (cookie: string, id: string, erhalten: string[] = []) => u.anfrage(`/api/handykanal/${id}/abholen`, { cookie, body: { erhalten } });

describe("Foto vom Handy", () => {
  test("das Foto kommt ohne EXIF beim Computer an und ist nach dem Abholen gelöscht", async () => {
    const cookie = await personAnmelden(u, "lena");
    const kanal = await oeffnen(cookie);
    const { id } = kanal;

    expect(await hochladen(kanal, MIT_EXIF)).toBe(204);

    const angekommen = handyfotoSchema.array().parse(await (await abholen(cookie, id)).json());
    expect(angekommen.map((f) => new Uint8Array(Buffer.from(f.jpeg, "base64")))).toEqual([SAUBER]);
    expect(await (await abholen(cookie, id, angekommen.map((f) => f.id))).json()).toEqual([]);
  });

  test("das Token liest nichts, und eine andere Person holt nichts ab", async () => {
    const cookie = await personAnmelden(u, "eva");
    const fremd = await personAnmelden(u, "tim");
    const kanal = await oeffnen(cookie);
    const { id, token } = kanal;
    await hochladen(kanal);

    const mitToken = await u.app.request(`${URSPRUNG}/api/handykanal/${id}/abholen`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, origin: URSPRUNG, "content-type": "application/json" },
      body: JSON.stringify({ erhalten: [] }),
    });

    expect(mitToken.status).toBe(401);
    expect((await abholen(fremd, id)).status).toBe(404);
    expect((await u.anfrage(`/api/sessions/${await freieSession(u, cookie)}/handykanal`, { cookie: fremd, body: {} })).status).toBe(404);
  });

  test("das Token gilt, solange der Computer nach Fotos fragt, und 10 Minuten danach nicht mehr", async () => {
    const cookie = await personAnmelden(u, "ida");
    const alt = await oeffnen(cookie);
    await hochladen(alt);

    for (let i = 0; i < 3; i++) {
      uhr = new Date(uhr.getTime() + (GILT_MINUTEN - 1) * 60_000);
      expect((await abholen(cookie, alt.id)).status).toBe(200);
    }
    expect(await hochladen(alt)).toBe(204);

    uhr = new Date(uhr.getTime() + GILT_MINUTEN * 60_000);
    expect(await hochladen(alt)).toBe(404);
    expect((await abholen(cookie, alt.id)).status).toBe(404);
    expect(await hochladen(await oeffnen(cookie))).toBe(204);
  });

  test("Schliessen beendet das Token", async () => {
    const cookie = await personAnmelden(u, "mia");
    const erster = await oeffnen(cookie);
    const zweiter = await oeffnen(cookie);

    await u.anfrage(`/api/handykanal/${erster.id}`, { cookie, methode: "DELETE" });
    expect([await hochladen(erster), await hochladen(zweiter)]).toEqual([404, 204]);
  });

  test("nach 50 Fotos oder 70 Versuchen ist Schluss, auch bei gleichzeitigen Anfragen", async () => {
    const cookie = await personAnmelden(u, "noa");
    const kanal = await oeffnen(cookie);
    const status = await Promise.all(Array.from({ length: HANDYFOTOS_JE_CODE + 3 }, () => hochladen(kanal)));
    expect(status.filter((s) => s === 204)).toHaveLength(HANDYFOTOS_JE_CODE);
    expect(status.filter((s) => s === 429)).toHaveLength(3);

    const anderer = await oeffnen(cookie);
    for (let i = 0; i < HOECHSTENS_VERSUCHE; i++) expect(await hochladen(anderer, new Uint8Array(text("kein Bild")))).toBe(400);
    expect(await hochladen(anderer)).toBe(429);
  });

  test("ein unverschlüsseltes oder fremd verschlüsseltes Foto nimmt der Server nicht an", async () => {
    const kanal = await oeffnen(await personAnmelden(u, "uma"));
    const offen = await u.app.request(`${URSPRUNG}/api/handyfoto`, { method: "POST", headers: { authorization: `Bearer ${kanal.token}` }, body: SAUBER });

    expect(offen.status).toBe(400);
    expect(await hochladen({ ...kanal, schluessel: Buffer.alloc(32).toString("base64url") })).toBe(400);
  });

  test("der Tunnel führt zum Hochladen, aber zu keinem andern Weg von Turned", async () => {
    const cookie = await personAnmelden(u, "ria");
    const { id, token, schluessel } = await oeffnen(cookie);
    const tunnel = handyAppErstellen(fotos);

    const hoch = await tunnel.request("/api/handyfoto", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: fotoVerschluesseln(Buffer.from(schluessel, "base64url"), SAUBER),
    });
    expect(hoch.status).toBe(204);
    for (const pfad of ["/", "/api/ich", "/api/profil", "/admin", "/index.html", "/handy/../index.html"]) {
      expect((await tunnel.request(pfad, { headers: { cookie } })).status, pfad).toBe(404);
    }
    for (const pfad of ["/api/zustimmungen", `/api/handykanal/${id}/abholen`]) {
      expect((await tunnel.request(pfad, { method: "POST", headers: { cookie, origin: URSPRUNG } })).status, pfad).toBe(404);
    }
  });

  test("ohne verbundenen Tunnel gibt es keinen QR-Code", async () => {
    const cookie = await personAnmelden(u, "leo");
    bereit = false;
    const antwort = await u.anfrage(`/api/sessions/${await freieSession(u, cookie)}/handykanal`, { cookie, body: {} });
    bereit = true;
    expect(antwort.status).toBe(503);
  });

  test("die Adresse kommt vom Tunnel, aber nur eine von Cloudflare und nur, wenn er verbunden ist", async () => {
    const cloudflared = (status: number, hostname: string) => wegPerTunnel("http://tunnel:2000", (url) =>
      Promise.resolve(new URL(url instanceof Request ? url.url : url).pathname === "/ready" ? new Response("{}", { status }) : Response.json({ hostname })));

    expect(await cloudflared(200, "a-b.z1.trycloudflare.com")()).toEqual({ adresse: "https://a-b.z1.trycloudflare.com", ueberCloudflare: true });
    expect(await cloudflared(503, "a-b.z1.trycloudflare.com")()).toBeNull();
    expect(await cloudflared(200, "")()).toBeNull();
    expect(await cloudflared(200, "boese.example/a.trycloudflare.com")()).toBeNull();
  });

  test("ein abgeschnittenes JPEG gilt nicht als Bild", () => {
    for (let laenge = 0; laenge < SAUBER.length; laenge++) expect(jpegOhneAngaben(SAUBER.subarray(0, laenge))).toBeNull();
  });
});
