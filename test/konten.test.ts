import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { person } from "../src/server/db/schema";
import { administratorMachen, passwortZuruecksetzen } from "../src/server/konto";
import { ichSchema, kontenSchema, startpasswortSchema, type Konto } from "../src/shared/schemas";
import { cookieAus, personAnmelden, personMitPasswort, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 540: Konten in der Verwaltung.

let u: Umgebung;
let chefin: string;
beforeAll(async () => {
  u = await umgebungErstellen();
  chefin = await administratorAnmelden("chefin");
});
afterAll(async () => {
  await u.schliessen();
});

async function administratorAnmelden(benutzername: string): Promise<string> {
  const cookie = await personAnmelden(u, benutzername);
  await administratorMachen(u.auth, benutzername);
  return cookie;
}
const einloggen = (username: string, password: string) => u.anfrage("/api/auth/sign-in/username", { body: { username, password } });
const aendern = (cookie: string, id: string, body: object) => u.anfrage(`/api/admin/konten/${id}`, { cookie, methode: "PATCH", body });
async function konto(benutzername: string): Promise<Konto> {
  const { konten } = kontenSchema.parse(await (await u.anfrage("/api/admin/konten", { cookie: chefin })).json());
  const gefunden = konten.find((k) => k.benutzername === benutzername);
  if (!gefunden) throw new Error(`${benutzername} fehlt in der Liste`);
  return gefunden;
}

describe("Konten in der Verwaltung (Ticket 540)", () => {
  test("ohne die Rolle antwortet jeder Weg mit 403", async () => {
    const cookie = await personAnmelden(u, "otto");
    const { id } = await konto("chefin");

    const antworten = await Promise.all([
      u.anfrage("/api/admin/konten", { cookie }),
      u.anfrage("/api/admin/konten", { cookie, body: { benutzername: "neu", administrator: true } }),
      aendern(cookie, id, { gesperrt: true }),
      u.anfrage(`/api/admin/konten/${id}/passwort`, { cookie, body: {} }),
    ]);

    expect(antworten.map((a) => a.status)).toEqual([403, 403, 403, 403]);
  });

  test("ein angelegtes Konto kann sich mit dem Startpasswort anmelden, der Name ist nur einmal frei", async () => {
    const antwort = await u.anfrage("/api/admin/konten", { cookie: chefin, body: { benutzername: " Mia ", administrator: false } });
    const { benutzername, startpasswort } = startpasswortSchema.parse(await antwort.json());

    expect(antwort.status).toBe(201);
    expect(benutzername).toBe("mia");
    expect((await einloggen("mia", startpasswort)).status).toBe(200);
    expect(await konto("mia")).toMatchObject({ administrator: false, gesperrt: false, eigenes: false });
    const nochmals = await u.anfrage("/api/admin/konten", { cookie: chefin, body: { benutzername: "mia", administrator: false } });
    expect(nochmals.status).toBe(409);
    expect(await nochmals.json()).toMatchObject({ code: "benutzername_vergeben" });
  });

  test("eine gesperrte Person ist abgemeldet und kann sich erst nach dem Entsperren wieder anmelden", async () => {
    const { cookie, passwort } = await personMitPasswort(u, "sven");
    const { id } = await konto("sven");

    expect((await aendern(chefin, id, { gesperrt: true })).status).toBe(200);

    expect((await u.anfrage("/api/ich", { cookie })).status).toBe(401);
    const login = await einloggen("sven", passwort);
    expect(login.status).toBe(403);
    expect(await login.json()).toMatchObject({ code: "konto_gesperrt" });
    // Wer das Passwort nicht kennt, erfährt nichts von der Sperre.
    expect((await einloggen("sven", "falsches-passwort")).status).toBe(401);

    await aendern(chefin, id, { gesperrt: false });
    expect((await einloggen("sven", passwort)).status).toBe(200);
  });

  test("das eigene Konto lässt sich nicht sperren, herabstufen oder zurücksetzen", async () => {
    const { id } = await konto("chefin");

    expect((await aendern(chefin, id, { gesperrt: true })).status).toBe(409);
    expect((await aendern(chefin, id, { administrator: false })).status).toBe(409);
    expect((await u.anfrage(`/api/admin/konten/${id}/passwort`, { cookie: chefin, body: {} })).status).toBe(409);
  });

  test("stufen sich zwei Administratoren gleichzeitig herab, bleibt einer", async () => {
    const zweite = await administratorAnmelden("zweite");
    const [a, b] = [await konto("chefin"), await konto("zweite")];

    const antworten = await Promise.all([aendern(chefin, b.id, { administrator: false }), aendern(zweite, a.id, { administrator: false })]);

    expect(antworten.map((x) => x.status).sort()).toEqual([200, 403]);
    // Für die weiteren Tests ist die Chefin wieder Administratorin.
    await administratorMachen(u.auth, "chefin");
  });

  test("nach dem Zurücksetzen sieht die Person den Zeitpunkt, bis sie ein eigenes Passwort wählt", async () => {
    const { cookie: alt, passwort } = await personMitPasswort(u, "rita");
    const { id } = await konto("rita");

    const antwort = await u.anfrage(`/api/admin/konten/${id}/passwort`, { cookie: chefin, body: {} });
    const { startpasswort } = startpasswortSchema.parse(await antwort.json());

    expect((await u.anfrage("/api/ich", { cookie: alt })).status).toBe(401);
    expect((await einloggen("rita", passwort)).status).toBe(401);
    const cookie = cookieAus(await einloggen("rita", startpasswort));
    const ich = async () => ichSchema.parse(await (await u.anfrage("/api/ich", { cookie })).json());
    expect(await ich()).toMatchObject({ mussPasswortWechseln: true, offeneZustimmungen: [] });
    expect((await ich()).passwortZurueckgesetztAm).toBeDefined();

    await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "rita-waehlt-selbst", sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } },
    });
    expect((await ich()).passwortZurueckgesetztAm).toBeUndefined();
  });

  test("nach dem Befehl im Terminal steht kein Zeitpunkt da", async () => {
    await personAnmelden(u, "tom");
    const { startpasswort } = await passwortZuruecksetzen(u.auth, "tom");
    const cookie = cookieAus(await einloggen("tom", startpasswort));

    const ich = ichSchema.parse(await (await u.anfrage("/api/ich", { cookie })).json());

    expect(ich.mussPasswortWechseln).toBe(true);
    expect(ich.passwortZurueckgesetztAm).toBeUndefined();
  });

  test("eine Person kann ihre Sperre nicht selbst in der Datenbank ändern", async () => {
    await personAnmelden(u, "udo");
    const { id } = await konto("udo");

    await expect(alsPerson(u.db, id, (tx) => tx.update(person).set({ gesperrt: true }).where(eq(person.id, id)))).rejects.toThrow();
  });
});
