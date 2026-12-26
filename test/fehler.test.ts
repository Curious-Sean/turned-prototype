import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { meinFehlerSchema, lernzielListeSchema, sessionSchema, sessionUmfangSchema, wiederholKarteSchema, type SchrittEingabe } from "../src/shared/schemas";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { migrieren } from "../src/server/db/migrieren";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 33, "Meine Fehler" (03-lernablauf.md): alle Versuche mit Ergebnis falsch und alle Fehlvorstellungen, nach
// Thema. Ein Klick startet eine Wiederholung der Frage. Wie im Mockup wird dazu eine Karte angelegt. Behoben ist ein
// Fehler, wenn die Person die Karte später richtig beantwortet. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };
const FRAGE = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?";
const RICHTIG = "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.";

/** Der Plan aus plan.sse mit L1 und L2 im ersten Schritt, wie in abfrage.test.ts. */
const PLAN_ZWEI_ZIELE_ZUERST: Aufnahme = {
  datei: "plan.sse",
  ersetzen: {
    von: '\\"fuer\\":[\\"L2\\"]}],\\"schritte\\":[{\\"name\\":\\"Der Kreislauf\\",\\"lernziele\\":[\\"L1\\"],\\"voraussetzungen\\":[]},{\\"name\\":\\"Vorlast und Nachlast\\",\\"lernziele\\":[\\"G1\\"],\\"voraussetzungen\\":[1]},{\\"name\\":\\"Wie ACE-Hemmer wirken\\",\\"lernziele\\":[\\"L2\\"],\\"voraussetzungen\\":[1,2]}',
    durch: '\\"fuer\\":[]}],\\"schritte\\":[{\\"name\\":\\"Der Kreislauf\\",\\"lernziele\\":[\\"L1\\",\\"L2\\"],\\"voraussetzungen\\":[]},{\\"name\\":\\"Vorlast und Nachlast\\",\\"lernziele\\":[\\"G1\\"],\\"voraussetzungen\\":[1]}',
  },
};

function frageZu(lernziel: string): Aufnahme {
  return { datei: "schritt-frage.sse", ersetzen: { von: '\\"lernziel\\":\\"L1\\"', durch: `\\"lernziel\\":\\"${lernziel}\\"` } };
}

/** L1 und L2 richtig beantwortet, danach die Abfrage zu L1 falsch: In der Abfrage folgt keine Schleife, die Kette endet. */
const AUFNAHMEN = [
  PLAN_ZWEI_ZIELE_ZUERST,
  "schritt-vermutung.sse",
  "schritt-erklaerung.sse",
  "schritt-frage.sse",
  "bewertung-richtig.sse",
  "schritt-nach-frage.sse",
  "schritt-erklaerung.sse",
  frageZu("L2"),
  "bewertung-richtig.sse",
  frageZu("L1"),
  "bewertung-falsch.sse",
  "schritt-erledigt.sse",
];

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Lena lernt L1 und L2 richtig und beantwortet die Abfrage zu L1 falsch, mit der Sicherheit `sicherheit`. */
async function falscheAbfrage(sicherheit: 30 | 90) {
  const umgebung = await umgebungErstellen(AUFNAHMEN);
  const cookie = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) {
    dokumentIds.push(((await (await hochladen(umgebung, cookie, themaId, datei)).json()) as { id: string }).id);
  }
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
          ],
        },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds, lernzielIds: lernziele.map((l) => l.id), abfrageAbstand: "schritt", schwerpunkt: "ACE-Hemmer" },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
  await antworten(umgebung, cookie, id, { text: "Sie fördern die Ausscheidung?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
  await antworten(umgebung, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit });
  const { name } = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
  return { umgebung, cookie, themaId, sessionId: id, sessionName: name };
}

/**
 * Ticket 164: legt neben die falsche Abfrage eine zweite, abgeschlossene Frage mit Ergebnis falsch, eine Stunde später
 * beantwortet, mit 30 % Sicherheit und denselben Bewertungspunkten. Turnys Aufnahmen liefern nur eine falsche Antwort,
 * darum entsteht die zweite als Kopie in der Datenbank. `imGespraech`: Die Antwort ist eine Nachricht im Hauptgespräch.
 * Sonst trägt sie keine Nachricht, wie eine Antwort von einem anderen Ort, etwa einem künftigen.
 */
async function zweiteFalscheFrage(umgebung: Umgebung, frage: string, imGespraech: boolean) {
  await umgebung.alsVerwaltung(`
    CREATE TEMP TABLE kopie AS SELECT * FROM versuch WHERE ergebnis = 'falsch';
    ALTER TABLE kopie ADD COLUMN alt uuid;
    UPDATE kopie SET alt = id, id = gen_random_uuid(), frage = '${frage}', sicherheit = 30,
      gestellt_am = gestellt_am + interval '1 hour', beantwortet_am = beantwortet_am + interval '1 hour'
      ${imGespraech ? "" : ", antwort_nachricht_id = NULL"};
    CREATE TEMP TABLE zuordnung AS SELECT alt, id FROM kopie;
    ALTER TABLE kopie DROP COLUMN alt;
    INSERT INTO versuch SELECT * FROM kopie;
    INSERT INTO bewertungspunkt (person_id, versuch_id, nr, wortlaut, dokument_id, seite, zeitmarke, pruefergebnis, urteil, aussage, ursache)
      SELECT b.person_id, z.id, b.nr, b.wortlaut, b.dokument_id, b.seite, b.zeitmarke, b.pruefergebnis, b.urteil, b.aussage, b.ursache
      FROM bewertungspunkt b JOIN zuordnung z ON z.alt = b.versuch_id;
    DROP TABLE zuordnung;
    DROP TABLE kopie;
  `);
}

async function fehlerListe(umgebung: Umgebung, cookie: string) {
  const antwort = await umgebung.anfrage("/api/fehler", { cookie });
  expect(antwort.status).toBe(200);
  return meinFehlerSchema.array().parse(await antwort.json());
}

describe("Meine Fehler", () => {
  test("eine sichere, falsche Antwort steht als Fehlvorstellung in der Liste, richtige Antworten nicht", async () => {
    const { umgebung, cookie, themaId, sessionId, sessionName } = await falscheAbfrage(90);
    u = umgebung;

    const liste = await fehlerListe(u, cookie);
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({
      art: "fehlvorstellung",
      status: "offen",
      frage: FRAGE,
      antwort: "ACE-Hemmer erhöhen die Nachlast.",
      sicherheit: 90,
      ursache: "Verwechslung mit einem Vasokonstriktor",
      punkte: ["ACE-Hemmer senken die Nachlast", "Gegen tieferen Druck pumpt das Herz mit weniger Kraft"],
      themaId,
      thema: "Herzinsuffizienz",
      session: sessionName,
      // Ticket 164: "In der Session öffnen" braucht die Session, in der der Fehler passiert ist.
      sessionId,
      // Ticket 164: die Fundstelle wie ein Beleg im Gespräch, aus dem ersten Bewertungspunkt mit Fundstelle [D1 S. 1].
      fundstelle: {
        dokument: { kurz: "D1", dateiname: "skript.txt" },
        beleg: { dokument: "D1", seite: 1, zeitmarke: null },
        aussage: "ACE-Hemmer senken die Nachlast",
      },
      kurznummer: "L1",
      versuche: 1,
      kannUeben: true,
    });

    const tom = await personAnmelden(u, "tom");
    expect(await fehlerListe(u, tom)).toEqual([]);
  });

  test("eine unsichere, falsche Antwort ist eine Lücke", async () => {
    const { umgebung, cookie } = await falscheAbfrage(30);
    u = umgebung;

    expect((await fehlerListe(u, cookie)).map((f) => [f.art, f.sicherheit])).toEqual([["luecke", 30]]);
  });

  test("der neueste Fehler steht zuoberst, auch vor einer älteren Fehlvorstellung (Ticket 164)", async () => {
    const { umgebung, cookie } = await falscheAbfrage(90);
    u = umgebung;
    await zweiteFalscheFrage(u, "Warum sinkt die Nachlast?", true);

    expect((await fehlerListe(u, cookie)).map((f) => [f.frage, f.art])).toEqual([
      ["Warum sinkt die Nachlast?", "luecke"],
      [FRAGE, "fehlvorstellung"],
    ]);
  });

  test("nur eine falsche Antwort im Hauptgespräch erzeugt einen Fehler (Ticket 164)", async () => {
    const { umgebung, cookie } = await falscheAbfrage(90);
    u = umgebung;
    await zweiteFalscheFrage(u, "Eine Antwort von einem anderen Ort", false);

    expect((await fehlerListe(u, cookie)).map((f) => f.frage)).toEqual([FRAGE]);
  });

  test("Nochmal üben legt einmal eine Karte mit der Frage an, richtig beantwortet ist der Fehler behoben, falsch wieder offen", async () => {
    const { umgebung, cookie } = await falscheAbfrage(90);
    u = umgebung;
    const [fehler] = await fehlerListe(u, cookie);
    if (!fehler) throw new Error("Fehler fehlt");

    const angelegt = await u.anfrage(`/api/fehler/${fehler.id}/karte`, { cookie, methode: "POST" });
    expect(angelegt.status).toBe(200);
    const karte = wiederholKarteSchema.parse(await angelegt.json());
    expect(karte).toMatchObject({
      frage: FRAGE,
      antwort: "1. ACE-Hemmer senken die Nachlast\n2. Gegen tieferen Druck pumpt das Herz mit weniger Kraft",
      thema: "Herzinsuffizienz",
      kurznummer: "L1",
      gesperrt: true,
    });
    // Ein zweiter Klick legt keine zweite Karte an.
    const nochmal = wiederholKarteSchema.parse(await (await u.anfrage(`/api/fehler/${fehler.id}/karte`, { cookie, methode: "POST" })).json());
    expect(nochmal.id).toBe(karte.id);
    const auswahl = (await (await u.anfrage("/api/wiederholen?tiefe=detail&folge=faellig&zeit=30", { cookie })).json()) as { gesamt: number };
    expect(auswahl.gesamt).toBe(1);

    expect((await u.anfrage(`/api/karten/${karte.id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } })).status).toBe(200);
    expect(await fehlerListe(u, cookie)).toMatchObject([{ status: "behoben", versuche: 2 }]);

    await u.anfrage(`/api/karten/${karte.id}/wiederholung`, { cookie, body: { ergebnis: "falsch", sicherheit: 90 } });
    expect(await fehlerListe(u, cookie)).toMatchObject([{ status: "offen", versuche: 3 }]);

    // Eine fremde Person kann für den Fehler keine Karte anlegen.
    const tom = await personAnmelden(u, "tom");
    expect((await u.anfrage(`/api/fehler/${fehler.id}/karte`, { cookie: tom, methode: "POST" })).status).toBe(404);
  });
});

describe("Als Karteikarte speichern (Ticket 488)", () => {
  test("die Karte steht am Fehler, ein zweiter Klick entfernt sie, nach dem Wiederholen erst mit Bestätigung", async () => {
    const { umgebung, cookie } = await falscheAbfrage(90);
    u = umgebung;
    const [fehler] = await fehlerListe(u, cookie);
    if (!fehler) throw new Error("Fehler fehlt");
    const pfad = `/api/fehler/${fehler.id}/karte`;
    expect(fehler.alsKarte).toBe(false);
    expect((await u.anfrage(pfad, { cookie, methode: "DELETE" })).status).toBe(404);

    const karte = wiederholKarteSchema.parse(await (await u.anfrage(pfad, { cookie, methode: "POST" })).json());
    expect(await fehlerListe(u, cookie)).toMatchObject([{ alsKarte: true, status: "offen", versuche: 1 }]);
    const tom = await personAnmelden(u, "tom");
    expect((await u.anfrage(pfad, { cookie: tom, methode: "DELETE" })).status).toBe(404);

    expect((await u.anfrage(pfad, { cookie, methode: "DELETE" })).status).toBe(204);
    expect(await fehlerListe(u, cookie)).toMatchObject([{ alsKarte: false }]);

    // "Nochmal üben" findet die entfernte Karte wieder, statt an der eindeutigen Spalte zu scheitern.
    const wieder = await u.anfrage(pfad, { cookie, methode: "POST" });
    expect(wieder.status).toBe(200);
    expect(wiederholKarteSchema.parse(await wieder.json()).id).toBe(karte.id);

    await u.anfrage(`/api/karten/${karte.id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } });
    const gewarnt = await u.anfrage(pfad, { cookie, methode: "DELETE" });
    expect(gewarnt.status).toBe(409);
    expect(await gewarnt.json()).toMatchObject({ code: "geaendert" });
    expect((await u.anfrage(`${pfad}?bestaetigt=1`, { cookie, methode: "DELETE" })).status).toBe(204);
  });
});

describe("Gefestigt (Ticket 271)", () => {
  test("ein offener Fehler hält das Lernziel unter gefestigt, die richtig geübte Karte gibt es frei", async () => {
    const { umgebung, cookie, themaId } = await falscheAbfrage(30);
    u = umgebung;
    // Zwei Abfragen zu L1 ohne Hilfe, zwei Tage auseinander, in der Zukunft der falschen Abfrage.
    await u.alsVerwaltung(`
      INSERT INTO versuch (person_id, art, frage, lernziel_id, gestellt_am, beantwortet_am, ergebnis, stand_danach, xp, abgeschlossen)
        SELECT l.person_id, 'abfrage', 'Frage', l.id, now() + t.tage, now() + t.tage, 'richtig', 'unaided', 10, true
        FROM lernziel l, (VALUES (interval '1 day'), (interval '3 days')) AS t(tage) WHERE l.nr = 1;
      UPDATE lernziel SET stand = 'unaided' WHERE nr = 1;
    `);
    const standL1 = async () => {
      const liste = lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
      return liste.find((l) => l.kurznummer === "L1")?.stand;
    };
    await migrieren(u.verwaltungUrl);
    expect(await standL1()).toBe("unaided");

    const [fehler] = await fehlerListe(u, cookie);
    if (!fehler) throw new Error("Fehler fehlt");
    const karte = wiederholKarteSchema.parse(await (await u.anfrage(`/api/fehler/${fehler.id}/karte`, { cookie, methode: "POST" })).json());
    await u.anfrage(`/api/karten/${karte.id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } });

    expect(await standL1()).toBe("retained");
  });
});

describe("Lernziel einer Session ohne Thema (Ticket 292)", () => {
  test("der Fehler bleibt in der Liste, ohne Thema, und Nochmal üben legt eine Karte ohne Thema an", async () => {
    const { umgebung, cookie, sessionId } = await falscheAbfrage(90);
    u = umgebung;
    // Wie ein Herausziehen aus dem Thema: Session und ihre Lernziele gehören keinem Thema mehr.
    await u.alsVerwaltung(`
      UPDATE session SET thema_id = NULL WHERE id = '${sessionId}';
      UPDATE lernziel SET thema_id = NULL, session_id = '${sessionId}';
    `);
    const [fehler] = await fehlerListe(u, cookie);
    if (!fehler) throw new Error("Fehler fehlt");
    expect(fehler).toMatchObject({ themaId: null, thema: null });

    const angelegt = await u.anfrage(`/api/fehler/${fehler.id}/karte`, { cookie, methode: "POST" });
    expect(angelegt.status).toBe(200);
    expect(wiederholKarteSchema.parse(await angelegt.json())).toMatchObject({ themaId: null, thema: null, kurznummer: "L1", frage: FRAGE });
  });
});

describe("Session im Papierkorb (Ticket 198)", () => {
  test("die Warnung zählt den Fehler; behält die Person ihn, bleibt er ohne Session, auch nach dem Aufräumen", async () => {
    const { umgebung, cookie, themaId, sessionId } = await falscheAbfrage(90);
    u = umgebung;
    const umfang = sessionUmfangSchema.parse(await (await u.anfrage(`/api/sessions/${sessionId}/umfang`, { cookie })).json());
    expect(umfang.fehler).toBe(1);

    expect((await u.anfrage(`/api/sessions/${sessionId}`, { cookie, methode: "DELETE", body: {} })).status).toBe(204);

    const liste = await fehlerListe(u, cookie);
    expect(liste.map((f) => [f.frage, f.thema, f.themaId, f.session, f.sessionId])).toEqual([[FRAGE, "Herzinsuffizienz", themaId, null, null]]);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000) });

    expect((await fehlerListe(u, cookie)).map((f) => f.frage)).toEqual([FRAGE]);
    expect(await (await u.anfrage("/api/papierkorb", { cookie })).json()).toEqual([]);
  });

  test("gewählt geht der Fehler mit der Session und kommt mit ihr zurück", async () => {
    const { umgebung, cookie, sessionId } = await falscheAbfrage(90);
    u = umgebung;

    await u.anfrage(`/api/sessions/${sessionId}`, { cookie, methode: "DELETE", body: { fehler: true } });

    expect(await fehlerListe(u, cookie)).toEqual([]);

    await u.anfrage(`/api/papierkorb/session/${sessionId}/wiederherstellen`, { cookie, body: {} });

    expect((await fehlerListe(u, cookie)).map((f) => f.sessionId)).toEqual([sessionId]);
  });
});
