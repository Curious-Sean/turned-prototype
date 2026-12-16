import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { kontoAnlegen } from "../src/server/konto";
import { cookieAus, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Legt ein Konto an, meldet es an und schliesst den ersten Login ab. Gibt das Sitzungs-Cookie zurück. */
async function fertigesKonto(benutzername: string): Promise<string> {
  await kontoAnlegen(u.auth, { benutzername, startpasswort: "start-passwort-20" });
  const login = await u.anfrage("/api/auth/sign-in/username", { body: { username: benutzername, password: "start-passwort-20" } });
  const cookie = cookieAus(login);
  const erster = await u.anfrage("/api/erster-login", {
    cookie,
    body: { neuesPasswort: `${benutzername}-eigenes-passwort`, sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } },
  });
  expect(erster.status).toBe(204);
  return cookie;
}

/** Tut so, als hätte sich der Datenschutztext geändert: Die gespeicherte Zustimmung trägt ein älteres Datum. */
async function datenschutzVeraltet(benutzername: string): Promise<void> {
  await u.alsVerwaltung(`
    UPDATE einwilligung SET textfassung = regexp_replace(textfassung, '/[0-9]{4}-[0-9]{2}-[0-9]{2}/', '/2000-01-01/')
    WHERE art = 'datenschutz' AND person_id = (SELECT id FROM person WHERE username = '${benutzername}')`);
}

describe("Zustimmung zu einer neuen Textfassung", () => {
  test("nach einer neuen Fassung fehlt nur diese Zustimmung, ein neues Passwort verlangt turned nicht", async () => {
    const cookie = await fertigesKonto("lena");
    await datenschutzVeraltet("lena");

    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();

    expect(ich).toMatchObject({ mussPasswortWechseln: false, offeneZustimmungen: ["datenschutz"] });
  });

  test("die Person stimmt der neuen Fassung zu und kann weiter", async () => {
    const cookie = await fertigesKonto("mara");
    await datenschutzVeraltet("mara");

    const antwort = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "en", arten: ["datenschutz"] } });

    expect(antwort.status).toBe(204);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ mussPasswortWechseln: false, offeneZustimmungen: [] });
    const liste: unknown = await (await u.anfrage("/api/zustimmungen", { cookie })).json();
    expect(liste).toHaveLength(3);
  });

  test("ohne Zustimmung zu jeder offenen Fassung geht es nicht weiter", async () => {
    const cookie = await fertigesKonto("nils");
    await datenschutzVeraltet("nils");

    const antwort = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "de", arten: ["nutzungsbedingungen"] } });

    expect(antwort.status).toBe(400);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ offeneZustimmungen: ["datenschutz"] });
  });

  test("ist nichts offen, gibt es nichts nachzuholen", async () => {
    const cookie = await fertigesKonto("olga");

    const antwort = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "de", arten: ["datenschutz"] } });

    expect(antwort.status).toBe(409);
  });
});
