import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { einladungSchema, inhaltEintragSchema, lernzielListeSchema, papierkorbEintragSchema, sessionSchema, tagebuchBlattSchema } from "../src/shared/schemas";
import { cohereAttrappe, type CohereAttrappe } from "./cohere-attrappe";
import { alleEreignisse, hochladen, personAnmelden, personMitPasswort, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 582, Tagebuch (04-oberflaeche.md, "Tagebuch"; 05-transparenz-datenschutz.md): Rückblick auf Tag und Woche, ohne
// Modell. Kein Text daraus erreicht Turny, einen anderen Anbieter oder Freunde.

let u: Umgebung;
let cohere: CohereAttrappe;
beforeAll(async () => {
  cohere = cohereAttrappe();
  u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"], undefined, { cohere });
});
afterAll(async () => {
  await u.schliessen();
});

// Mittwoch, 2. Dezember 2026, mit der Woche davor.
const TAG = "2026-12-02";
const WOCHE = "2026-11-30";
const WOCHE_DAVOR = "2026-11-23";

async function schreiben(cookie: string, pfad: string, body: object) {
  return (await u.anfrage(`/api/tagebuch/${pfad}`, { cookie, methode: "PATCH", body })).status;
}

async function blatt(cookie: string, pfad: string) {
  const antwort = await u.anfrage(`/api/tagebuch/${pfad}`, { cookie });
  expect(antwort.status).toBe(200);
  return tagebuchBlattSchema.parse(await antwort.json());
}

async function eintraege(cookie: string) {
  return inhaltEintragSchema.array().parse(await (await u.anfrage("/api/inhalte/tagebuch", { cookie })).json());
}

async function papierkorb(cookie: string) {
  return papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
}

describe("Eintragen, ändern, löschen", () => {
  test("ein Tag und eine Woche stehen unter Inhalte, neueste zuerst; wer alles leert, hat keinen Eintrag", async () => {
    const cookie = await personAnmelden(u, "nora");

    expect(await schreiben(cookie, `tag/${TAG}`, { stufe: 4 })).toBe(204);
    expect(await schreiben(cookie, `tag/${TAG}`, { satz: "Konzentriert gelernt." })).toBe(204);
    expect(await schreiben(cookie, `woche/${WOCHE_DAVOR}`, { gelungen: "Karten am Morgen" })).toBe(204);

    expect((await eintraege(cookie)).map((e) => [e.text, e.tagebuch])).toEqual([
      ["Konzentriert gelernt.", { art: "tag", datum: TAG, stufe: 4, satz: "Konzentriert gelernt." }],
      ["Karten am Morgen", { art: "woche", datum: WOCHE_DAVOR, stufe: null, satz: "" }],
    ]);

    await schreiben(cookie, `tag/${TAG}`, { stufe: null, satz: "" });
    expect((await blatt(cookie, `tag/${TAG}`)).eintrag).toBeNull();
    expect(await eintraege(cookie)).toHaveLength(1);
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("die Prioritäten des Tages kommen aus dem letzten Wochenrückblick davor, nicht aus dem der laufenden Woche", async () => {
    const cookie = await personAnmelden(u, "nils");
    await schreiben(cookie, `woche/${WOCHE}`, { vorhaben: "Neurologie" });
    expect((await blatt(cookie, `tag/${TAG}`)).prioritaeten).toBe("");

    await schreiben(cookie, `woche/${WOCHE_DAVOR}`, { vorhaben: "Kardiologie" });
    expect((await blatt(cookie, `tag/${TAG}`)).prioritaeten).toBe("Kardiologie");
  });

  test("kein Rückblick auf die Zukunft, keine Woche ab einem anderen Tag als Montag", async () => {
    const cookie = await personAnmelden(u, "nele");
    expect(await schreiben(cookie, "tag/2999-01-01", { satz: "Voraus" })).toBe(400);
    expect(await schreiben(cookie, `woche/${TAG}`, { gelungen: "Mittwoch" })).toBe(404);
  });

  test("gelöscht liegt der Eintrag im Papierkorb; beim Wiederherstellen tauscht er mit einem neuen desselben Tages", async () => {
    const cookie = await personAnmelden(u, "ida");
    await schreiben(cookie, `tag/${TAG}`, { satz: "Alt" });
    const id = (await blatt(cookie, `tag/${TAG}`)).eintrag?.id ?? "";

    expect((await u.anfrage(`/api/tagebuch/${id}`, { cookie, methode: "DELETE" })).status).toBe(204);
    expect((await blatt(cookie, `tag/${TAG}`)).eintrag).toBeNull();
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel, e.text])).toEqual([["tagebuch", "2.12.2026", "Alt"]]);

    await schreiben(cookie, `tag/${TAG}`, { satz: "Neu" });
    await u.anfrage(`/api/papierkorb/tagebuch/${id}/wiederherstellen`, { cookie, body: {} });
    expect((await blatt(cookie, `tag/${TAG}`)).eintrag?.satz).toBe("Alt");
    expect((await papierkorb(cookie)).map((e) => e.text)).toEqual(["Neu"]);

    await u.alsVerwaltung("UPDATE tagebuch SET geloescht_am = now() - interval '31 days' WHERE geloescht_am IS NOT NULL");
    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage });
    expect(await papierkorb(cookie)).toEqual([]);
  });
});

test("der Überblick zählt Minuten, Sessions, Karten und gefestigte Lernziele, die Woche dazu Themen und Stufen", async () => {
  const cookie = await personAnmelden(u, "lena");
  const themaId = await themaAnlegen(u, cookie, "Kardiologie");
  await u.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: { lernziele: [{ wortlaut: "Vorlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
  });
  const person = "(SELECT id FROM person WHERE username = 'lena')";
  await u.alsVerwaltung(`
    WITH s AS (
      INSERT INTO session (person_id, thema_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
      VALUES (${person}, '${themaId}', 'Herz', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}') RETURNING id, person_id
    )
    INSERT INTO aktivitaet (person_id, minute, lernen, session_id)
      SELECT person_id, '2026-12-02 10:00+01'::timestamptz + n * interval '1 minute', true, id FROM s, generate_series(0, 2) AS n;
    -- 23:59 am Tag davor in Zürich, und eine Minute ohne Session.
    INSERT INTO aktivitaet (person_id, minute) VALUES (${person}, '2026-12-01 23:59+01'), (${person}, '2026-12-02 00:00+01');
    UPDATE lernziel SET stand = 'retained' WHERE thema_id = '${themaId}';
    INSERT INTO versuch (person_id, lernziel_id, art, frage, antwort, ergebnis, stand_danach, format, gestellt_am, beantwortet_am)
      SELECT person_id, id, art, 'F', 'A', 'richtig', v_stand, format, am::timestamptz, am::timestamptz FROM lernziel, (VALUES
        ('abfrage', 'unaided', 'free_recall', '2026-11-30 10:00+01'),
        ('abfrage', 'unaided', 'free_recall', '2026-12-02 11:00+01'),
        ('karteikarte', 'unaided', 'free_recall', '2026-12-02 11:05+01')) AS v(art, v_stand, format, am) WHERE thema_id = '${themaId}';`);
  await schreiben(cookie, `tag/${TAG}`, { stufe: 5 });

  expect((await blatt(cookie, `tag/${TAG}`)).ueberblick).toEqual({ minuten: 4, sessions: 1, karten: 1, gefestigt: 1 });
  const woche = await blatt(cookie, `woche/${WOCHE}`);
  expect(woche.ueberblick).toEqual({ minuten: 5, sessions: 1, karten: 1, gefestigt: 1 });
  expect(woche.themen).toEqual([{ name: "Kardiologie", minuten: 3 }, { name: null, minuten: 2 }]);
  expect(woche.tage.map((t) => t.stufe)).toEqual([null, null, 5, null, null, null, null]);
});

describe("Datenschutz", () => {
  const GEHEIM = "Zitronenfalter";

  test("kein Text eines Eintrags erreicht Turny oder einen anderen Anbieter", async () => {
    const cookie = await personAnmelden(u, "mara");
    await schreiben(cookie, `tag/${TAG}`, { stufe: 2, satz: GEHEIM, prioritaeten: GEHEIM });
    await schreiben(cookie, `woche/${WOCHE}`, { fokus: GEHEIM, gelungen: GEHEIM, hindernis: GEHEIM, vorhaben: GEHEIM });

    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const { id: dokumentId } = (await (await hochladen(u, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." })).json()) as { id: string };
    const lernziele = lernzielListeSchema.parse(
      await (
        await u.anfrage(`/api/themen/${themaId}/lernziele`, {
          cookie,
          body: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
        })
      ).json(),
    );
    const { id } = sessionSchema.parse(
      await (await u.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id) } })).json(),
    );
    await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Den Kreislauf grob.", sicherheit: 50 } }));
    await u.anfrage("/api/suche?q=Nachlast", { cookie });

    expect(u.api.anfragen.length).toBeGreaterThan(1);
    expect(cohere.anfragen.length).toBeGreaterThan(0);
    expect(JSON.stringify([u.api.anfragen, cohere.anfragen])).not.toContain(GEHEIM);
  });

  test("nur diese Dateien des Servers kennen die Tabelle, keine davon spricht mit einem Modell", () => {
    const ordner = new URL("../src/server/", import.meta.url);
    const kennen = readdirSync(ordner, { recursive: true, encoding: "utf8" })
      .filter((datei) => datei.endsWith(".ts") && /tagebuch/i.test(readFileSync(new URL(datei, ordner), "utf8")))
      .sort();
    expect(kennen).toEqual(["app.ts", "db/schema.ts", "inhalte.ts", "papierkorb.ts", "tagebuch.ts"]);
    for (const datei of ["inhalte.ts", "papierkorb.ts", "tagebuch.ts"]) {
      expect(readFileSync(new URL(datei, ordner), "utf8")).not.toMatch(/from "\.\/(gateway|bedeutung|jev|turny)"/);
    }
  });

  test("Freunde und Fremde bekommen ihn nicht", async () => {
    const ina = await personAnmelden(u, "ina");
    const jon = await personAnmelden(u, "jon");
    await schreiben(ina, `tag/${TAG}`, { satz: GEHEIM });
    const { token } = einladungSchema.parse(await (await u.anfrage("/api/freunde/einladungen", { cookie: ina, methode: "POST" })).json());
    expect((await u.anfrage(`/api/einladung/${token}`, { cookie: jon, methode: "POST" })).status).toBe(204);

    const freunde = await (await u.anfrage("/api/freunde", { cookie: jon })).text();
    expect(freunde).toContain("ina");
    expect(freunde).not.toContain(GEHEIM);
    expect((await blatt(jon, `tag/${TAG}`)).eintrag).toBeNull();
    expect(await eintraege(jon)).toEqual([]);
  });

  test("der Datenexport enthält die Einträge, auch die im Papierkorb, und Konto löschen löscht sie", async () => {
    const { cookie, passwort } = await personMitPasswort(u, "kim");
    await schreiben(cookie, `tag/${TAG}`, { satz: "Bleibt" });
    await schreiben(cookie, `woche/${WOCHE}`, { gelungen: "Gelöscht" });
    const woche = (await blatt(cookie, `woche/${WOCHE}`)).eintrag?.id ?? "";
    await u.anfrage(`/api/tagebuch/${woche}`, { cookie, methode: "DELETE" });

    const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));
    const lesen = (pfad: string) => new TextDecoder().decode(dateien.get(pfad));
    expect(lesen("Tabellen/tagebuch.json")).toContain("Bleibt");
    expect(lesen("Papierkorb/Tabellen/tagebuch.json")).toContain("Gelöscht");

    expect((await u.anfrage("/api/konto", { cookie, methode: "DELETE", body: { passwort } })).status).toBeLessThan(300);
    // Scheitert, falls noch eine Zeile da ist: 1 / 0.
    await u.alsVerwaltung("SELECT 1 / (CASE WHEN count(*) = 0 THEN 1 ELSE 0 END) FROM tagebuch WHERE satz = 'Bleibt' OR gelungen = 'Gelöscht'");
  });
});
