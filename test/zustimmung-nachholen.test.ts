import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Tut so, als hätte sich der Datenschutztext geändert: Die gespeicherte Zustimmung trägt ein älteres Datum. */
async function datenschutzVeraltet(benutzername: string): Promise<void> {
  await u.alsVerwaltung(`
    UPDATE einwilligung SET textfassung = regexp_replace(textfassung, '/[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]?/', '/2000-01-01/')
    WHERE art = 'datenschutz' AND person_id = (SELECT id FROM person WHERE username = '${benutzername}')`);
}

describe("Zustimmung zu einer neuen Textfassung", () => {
  test("nach einer neuen Fassung fehlt nur diese Zustimmung", async () => {
    const cookie = await personAnmelden(u, "lena");
    await datenschutzVeraltet("lena");

    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();

    expect(ich).toMatchObject({ offeneZustimmungen: ["datenschutz"] });
  });

  test("die Person stimmt der neuen Fassung zu und kann weiter", async () => {
    const cookie = await personAnmelden(u, "mara");
    await datenschutzVeraltet("mara");

    const antwort = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "en", arten: ["datenschutz"] } });

    expect(antwort.status).toBe(204);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ offeneZustimmungen: [] });
    const liste: unknown = await (await u.anfrage("/api/zustimmungen", { cookie })).json();
    expect(liste).toHaveLength(3);
  });

  test("ohne Zustimmung zu jeder offenen Fassung geht es nicht weiter", async () => {
    const cookie = await personAnmelden(u, "nils");
    await datenschutzVeraltet("nils");

    const antwort = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "de", arten: ["nutzungsbedingungen"] } });

    expect(antwort.status).toBe(400);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ offeneZustimmungen: ["datenschutz"] });
  });

  test("ist nichts offen, gibt es nichts nachzuholen", async () => {
    const cookie = await personAnmelden(u, "olga");

    const antwort = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "de", arten: ["datenschutz"] } });

    expect(antwort.status).toBe(409);
  });
});
