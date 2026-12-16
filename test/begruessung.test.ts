import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ichSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 41, entschieden vom Gründer am 14.12.2026: Beim ersten Login begrüsst Turny die Person mit dem Knopf
// "Demo ansehen". Der Server merkt sich pro Person, dass sie die Begrüssung gesehen hat; Schliessen zählt als gesehen.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function ich(cookie: string) {
  return ichSchema.parse(await (await u.anfrage("/api/ich", { cookie })).json());
}

describe("Begrüssung", () => {
  test("ein neues Konto hat die Begrüssung noch nicht gesehen", async () => {
    const cookie = await personAnmelden(u, "neu");

    expect((await ich(cookie)).begruessungGesehen).toBe(false);
  });

  test("gesehen bleibt gesehen, auch bei der nächsten Anmeldung, und gilt nur für diese Person", async () => {
    const ana = await personAnmelden(u, "ana");
    const ben = await personAnmelden(u, "ben");

    const antwort = await u.anfrage("/api/ich", { cookie: ana, methode: "PATCH", body: { begruessungGesehen: true } });

    expect(antwort.status).toBe(200);
    expect((await ich(ana)).begruessungGesehen).toBe(true);
    expect((await ich(ben)).begruessungGesehen).toBe(false);
  });

  test("zurück auf ungesehen setzt die Person sie nicht", async () => {
    const cookie = await personAnmelden(u, "cleo");
    await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { begruessungGesehen: true } });

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { begruessungGesehen: false } });

    expect(antwort.status).toBe(400);
    expect((await ich(cookie)).begruessungGesehen).toBe(true);
  });
});
