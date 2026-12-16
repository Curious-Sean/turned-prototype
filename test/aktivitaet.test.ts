import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { aktivitaetSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 37: aktive Minuten, siehe 04-oberflaeche.md, "Heatmap", und 02-datenmodell.md, Tabelle aktivitaet. Eine Minute
// zählt, wenn darin getippt, geklickt oder gescrollt wurde. Die Oberfläche meldet sie, die Minute setzt der Server.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function minuten(cookie: string) {
  const antwort = await u.anfrage("/api/aktivitaet", { cookie });
  expect(antwort.status).toBe(200);
  return aktivitaetSchema.parse(await antwort.json()).minuten;
}

describe("Aktive Minuten", () => {
  test("mehrere Meldungen in derselben Minute zählen als eine aktive Minute, die laufende", async () => {
    const cookie = await personAnmelden(u, "ada");
    expect(await minuten(cookie)).toEqual([]);
    const vorher = Date.now();

    const erste = await u.anfrage("/api/aktivitaet", { cookie, methode: "POST" });
    const zweite = await u.anfrage("/api/aktivitaet", { cookie, methode: "POST" });

    expect([erste.status, zweite.status]).toEqual([204, 204]);
    const gezaehlt = await minuten(cookie);
    expect(gezaehlt).toHaveLength(1);
    const minute = new Date(gezaehlt[0] ?? "");
    expect(minute.getUTCSeconds()).toBe(0);
    expect(minute.getUTCMilliseconds()).toBe(0);
    expect(Math.abs(minute.getTime() - Math.floor(vorher / 60_000) * 60_000)).toBeLessThanOrEqual(60_000);
  });

  test("die Minuten einer Person sieht eine andere nicht", async () => {
    const bea = await personAnmelden(u, "bea");
    const cem = await personAnmelden(u, "cem");

    await u.anfrage("/api/aktivitaet", { cookie: bea, methode: "POST" });

    expect(await minuten(cem)).toEqual([]);
    expect(await minuten(bea)).toHaveLength(1);
  });

  test("ohne Anmeldung zählt nichts", async () => {
    expect((await u.anfrage("/api/aktivitaet", { methode: "POST" })).status).toBe(401);
  });
});
