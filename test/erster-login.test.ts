import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { kontoAnlegen } from "../src/server/konto";
import { zustimmungListeSchema } from "../src/shared/schemas";
import { cookieAus, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function anmelden(benutzername: string, passwort: string): Promise<{ status: number; cookie: string }> {
  const antwort = await u.anfrage("/api/auth/sign-in/username", { body: { username: benutzername, password: passwort } });
  return { status: antwort.status, cookie: cookieAus(antwort) };
}

const BEIDE_ZUSTIMMUNGEN = { nutzungsbedingungen: true, datenschutz: true };

describe("Erster Login", () => {
  test("mit dem Startpasswort lehnt der Server alles ausser dem ersten Login ab (Ticket 525)", async () => {
    await kontoAnlegen(u.auth, { benutzername: "cora", startpasswort: "start-passwort-525" });
    const { cookie } = await anmelden("cora", "start-passwort-525");

    const vorher = await u.anfrage("/api/themen", { cookie });
    expect(vorher.status).toBe(403);
    expect(await vorher.json()).toMatchObject({ code: "startpasswort" });
    expect((await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { sprache: "en" } })).status).toBe(403);

    const erster = await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "eigenes-passwort-525", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN },
    });
    expect(erster.status).toBe(204);
    expect((await u.anfrage("/api/themen", { cookie })).status).toBe(200);
  });

  test("nach dem Anlegen verlangt das Konto ein eigenes Passwort und beide Zustimmungen", async () => {
    await kontoAnlegen(u.auth, { benutzername: "carla", startpasswort: "start-passwort-3" });
    const { cookie } = await anmelden("carla", "start-passwort-3");

    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();

    expect(ich).toEqual({
      benutzername: "carla",
      sprache: "de",
      mussPasswortWechseln: true,
      offeneZustimmungen: ["nutzungsbedingungen", "datenschutz"],
      hintergrund: "",
      ablenkungsHinweis: true,
      pomodoroPause: 5,
      pausenton: true,
      countdown: false,
      countdownSekunden: 90,
      mitschriftAutomatisch: true,
      zwischenfrage: true,
      zwischenfrageSekunden: 5,
      zusammenfassenAb: 170_000,
      karteikartenAlleThemen: false,
      xpAnzeigen: true,
      nachfrageBeiStille: true,
      stricken: true,
      tagEndetUm: "00:00",
      zeitfaktor: 1,
      zahlenImZusammenhang: true,
      streakAnzeigen: true,
      verwaltungAnzeigen: true,
      kontextGetrennt: false,
      turnyBegeistert: false,
      turnyErmutigend: false,
      uebersichtAusgeblendet: [],
      leitlinienWebsites: [],
      ressourcen: [],
      feiern: [],
      vorlagen: [],
      bildkriterium: "",
      mistralOcr: true,
      turnyEigenerText: "",
      begruessungGesehen: false,
      administrator: false,
    });
  });

  test("mit eigenem Passwort und beiden Zustimmungen ist der erste Login erledigt", async () => {
    await kontoAnlegen(u.auth, { benutzername: "dario", startpasswort: "start-passwort-4" });
    const { cookie } = await anmelden("dario", "start-passwort-4");

    const antwort = await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "mein-eigenes-passwort", sprache: "en", zustimmungen: BEIDE_ZUSTIMMUNGEN },
    });

    expect(antwort.status).toBe(204);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toEqual({
      benutzername: "dario",
      sprache: "en",
      mussPasswortWechseln: false,
      offeneZustimmungen: [],
      hintergrund: "",
      ablenkungsHinweis: true,
      pomodoroPause: 5,
      pausenton: true,
      countdown: false,
      countdownSekunden: 90,
      mitschriftAutomatisch: true,
      zwischenfrage: true,
      zwischenfrageSekunden: 5,
      zusammenfassenAb: 170_000,
      karteikartenAlleThemen: false,
      xpAnzeigen: true,
      nachfrageBeiStille: true,
      stricken: true,
      tagEndetUm: "00:00",
      zeitfaktor: 1,
      zahlenImZusammenhang: true,
      streakAnzeigen: true,
      verwaltungAnzeigen: true,
      kontextGetrennt: false,
      turnyBegeistert: false,
      turnyErmutigend: false,
      uebersichtAusgeblendet: [],
      leitlinienWebsites: [],
      ressourcen: [],
      feiern: [],
      vorlagen: [],
      bildkriterium: "",
      mistralOcr: true,
      turnyEigenerText: "",
      begruessungGesehen: false,
      administrator: false,
    });
  });

  test("danach gilt nur noch das eigene Passwort", async () => {
    await kontoAnlegen(u.auth, { benutzername: "emil", startpasswort: "start-passwort-5" });
    const { cookie } = await anmelden("emil", "start-passwort-5");
    await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "emils-eigenes-passwort", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN },
    });

    expect((await anmelden("emil", "start-passwort-5")).status).toBe(401);
    expect((await anmelden("emil", "emils-eigenes-passwort")).status).toBe(200);
  });

  test("Zustimmungen sind mit Zeitpunkt und Textfassung gespeichert", async () => {
    await kontoAnlegen(u.auth, { benutzername: "fiona", startpasswort: "start-passwort-6" });
    const { cookie } = await anmelden("fiona", "start-passwort-6");
    const vorher = Date.now();
    await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "fionas-eigenes-passwort", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN },
    });

    const liste = zustimmungListeSchema.parse(await (await u.anfrage("/api/zustimmungen", { cookie })).json());

    expect(liste.map((z) => z.art).sort()).toEqual(["datenschutz", "nutzungsbedingungen"]);
    for (const z of liste) {
      expect(z.textfassung).toMatch(/^(nutzungsbedingungen|datenschutz)\/\d{4}-\d{2}-\d{2}\/de$/);
      expect(z.wortlaut.length).toBeGreaterThan(20);
      expect(Date.parse(z.zeitpunkt)).toBeGreaterThanOrEqual(vorher - 1000);
    }
  });

  test("ohne beide Zustimmungen geht es nicht weiter", async () => {
    await kontoAnlegen(u.auth, { benutzername: "gina", startpasswort: "start-passwort-7" });
    const { cookie } = await anmelden("gina", "start-passwort-7");

    const antwort = await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "ginas-eigenes-passwort", sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: false } },
    });

    expect(antwort.status).toBe(400);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ mussPasswortWechseln: true, offeneZustimmungen: ["nutzungsbedingungen", "datenschutz"] });
  });

  test("das Startpasswort zählt nicht als eigenes Passwort", async () => {
    await kontoAnlegen(u.auth, { benutzername: "hugo", startpasswort: "start-passwort-8" });
    const { cookie } = await anmelden("hugo", "start-passwort-8");

    const antwort = await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "start-passwort-8", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN },
    });

    expect(antwort.status).toBe(400);
    expect(await antwort.json()).toMatchObject({ code: "gleiches_passwort" });
  });

  test("ein zweiter erster Login ist nicht möglich", async () => {
    await kontoAnlegen(u.auth, { benutzername: "ida", startpasswort: "start-passwort-9" });
    const { cookie } = await anmelden("ida", "start-passwort-9");
    const body = { neuesPasswort: "idas-eigenes-passwort", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN };
    await u.anfrage("/api/erster-login", { cookie, body });

    const zweite = await u.anfrage("/api/erster-login", { cookie, body: { ...body, neuesPasswort: "noch-ein-passwort" } });

    expect(zweite.status).toBe(409);
  });

  test("zwei gleichzeitige erste Logins speichern jede Zustimmung nur einmal", async () => {
    await kontoAnlegen(u.auth, { benutzername: "jana", startpasswort: "start-passwort-13" });
    const { cookie } = await anmelden("jana", "start-passwort-13");
    const body = { neuesPasswort: "janas-eigenes-passwort", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN };

    const antworten = await Promise.all([
      u.anfrage("/api/erster-login", { cookie, body }),
      u.anfrage("/api/erster-login", { cookie, body }),
    ]);

    expect(antworten.map((a) => a.status).sort()).toEqual([204, 409]);
    const liste: unknown = await (await u.anfrage("/api/zustimmungen", { cookie })).json();
    expect(liste).toHaveLength(2);
  });

  test("scheitert das Speichern der Zustimmungen, bleibt das Startpasswort gültig", async () => {
    await kontoAnlegen(u.auth, { benutzername: "kai", startpasswort: "start-passwort-14" });
    const { cookie } = await anmelden("kai", "start-passwort-14");
    // Fehler erzwingen: Ab jetzt darf der Server in dieser Test-Datenbank keine Zustimmung mehr schreiben.
    await u.alsVerwaltung("REVOKE INSERT ON einwilligung FROM turned_app");

    const antwort = await u.anfrage("/api/erster-login", {
      cookie,
      body: { neuesPasswort: "kais-eigenes-passwort", sprache: "de", zustimmungen: BEIDE_ZUSTIMMUNGEN },
    });
    await u.alsVerwaltung("GRANT INSERT ON einwilligung TO turned_app");

    expect(antwort.status).toBe(500);
    expect((await anmelden("kai", "kais-eigenes-passwort")).status).toBe(401);
    expect((await anmelden("kai", "start-passwort-14")).status).toBe(200);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ mussPasswortWechseln: true });
  });
});
