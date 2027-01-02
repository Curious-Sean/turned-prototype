import pg from "pg";
import { afterEach, expect, test } from "vitest";
import { neueKarte } from "../src/server/fsrs";
import { dokumentSchema, lernsucheSchema, lernzielListeSchema, sessionSchema } from "../src/shared/schemas";
import type { Aufnahme } from "../scripts/aufnahme";
import { cohereAttrappe } from "./cohere-attrappe";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 258: Die Person schreibt auf der Übersicht, was sie als Nächstes lernen will. Seit Ticket 693 ordnet die
// Stichwortsuche ihre Sessions und Kartendecks.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

async function sql<T extends pg.QueryResultRow>(umgebung: Umgebung, text: string, werte: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: umgebung.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<T>(text, werte)).rows;
  } finally {
    await c.end();
  }
}

async function sessionAnlegen(umgebung: Umgebung, cookie: string, name: string, themaId: string | null = null, lernzielIds: string[] = [], dokumentIds: string[] = []) {
  const antwort = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, schwerpunkt: name, dokumentIds, lernzielIds } });
  return sessionSchema.parse(await antwort.json()).id;
}

async function lernzielAnlegen(umgebung: Umgebung, cookie: string, themaId: string, wortlaut: string): Promise<string> {
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: { lernziele: [{ wortlaut, denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
  });
  return lernzielListeSchema.parse(await antwort.json())[0]?.id ?? "";
}

async function suchen(umgebung: Umgebung, cookie: string, q: string, themaId?: string) {
  const antwort = await umgebung.anfrage(`/api/lernsuche?q=${encodeURIComponent(q)}${themaId ? `&thema=${themaId}` : ""}`, { cookie });
  expect(antwort.status).toBe(200);
  return lernsucheSchema.parse(await antwort.json());
}

/** Lena mit drei Sessions: "Herzinsuffizienz" im Thema Kardiologie mit einem Lernziel und einer Karte, "EKG", "Niere". */
async function lenaMitSessions(umgebung: Umgebung) {
  const lena = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, lena, "Kardiologie");
  const lernzielId = await lernzielAnlegen(umgebung, lena, themaId, "erklären, wie ACE-Hemmer wirken");
  const herz = await sessionAnlegen(umgebung, lena, "Herzinsuffizienz", themaId, [lernzielId]);
  const ekg = await sessionAnlegen(umgebung, lena, "EKG");
  const niere = await sessionAnlegen(umgebung, lena, "Niere");
  const { faellig, fsrs } = neueKarte(new Date());
  await sql(
    umgebung,
    `INSERT INTO karteikarte (person_id, lernziel_id, session_id, frage, antwort, faellig, fsrs)
     SELECT person_id, id, $2, 'Frage', 'Antwort', $3, $4 FROM lernziel WHERE id = $1`,
    [lernzielId, herz, faellig, JSON.stringify(fsrs)],
  );
  await sql(umgebung, "UPDATE lernziel SET stand = 'hinted' WHERE id = $1", [lernzielId]);
  return { lena, herz, ekg, niere, themaId };
}

test("was am besten passt, steht zuoberst, was nicht passt, fehlt", async () => {
  u = await umgebungErstellen();
  const { lena, herz, ekg } = await lenaMitSessions(u);

  // "ACE-Hemmer" steht im Lernziel der Session Herzinsuffizienz, "EKG" im Namen der zweiten. Zwei Wörter schlagen eines.
  expect(await suchen(u, lena, "Hemmer ACE EKG")).toEqual({
    treffer: [
      { art: "session", id: herz, name: "Herzinsuffizienz", thema: "Kardiologie", status: "laeuft", karten: 1 },
      { art: "deck", id: herz, name: "Herzinsuffizienz", thema: "Kardiologie", status: "laeuft", karten: 1 },
      { art: "session", id: ekg, name: "EKG", thema: null, status: "laeuft", karten: 0 },
    ],
  });
  expect(await suchen(u, lena, "Herzschwäche")).toEqual({ treffer: [] });
});

// Ticket 570: Auf der Themenseite sucht das Feld nur in diesem Thema.
test("mit Thema findet die Suche nur dessen Sessions", async () => {
  u = await umgebungErstellen();
  const { lena, herz, themaId } = await lenaMitSessions(u);

  expect((await suchen(u, lena, "Hemmer EKG", themaId)).treffer.map((t) => t.id)).toEqual([herz, herz]);
});

test("eine andere Person findet Lenas Sessions nicht", async () => {
  u = await umgebungErstellen();
  await lenaMitSessions(u);

  expect(await suchen(u, await personAnmelden(u, "tom"), "EKG")).toEqual({ treffer: [] });
});

test("ein Deck, dessen Lernziele noch nicht geprüft sind, steht nicht da: Seine Abfrage wäre leer", async () => {
  u = await umgebungErstellen();
  const { lena, herz } = await lenaMitSessions(u);
  await sql(u, "UPDATE lernziel SET stand = 'open'");

  expect((await suchen(u, lena, "Herzinsuffizienz")).treffer).toEqual([expect.objectContaining({ art: "session", id: herz, karten: 0 })]);
});

// Ticket 697: Mit Cohere findet die Suche auch Sessions, deren Dokumente nach Bedeutung passen.
test("mit Embedding findet die Bedeutung der Dokumente die Session, in Anführungszeichen zählt nur das Stichwort", async () => {
  const cohere = cohereAttrappe();
  u = await umgebungErstellen([], undefined, { cohere });
  const lena = await personAnmelden(u, "lena");
  const themaId = await themaAnlegen(u, lena, "Kardiologie");
  const antwort = await hochladen(u, lena, themaId, { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Die Herzinsuffizienz und ihre Stadien"] }]) });
  const dokumentId = dokumentSchema.parse(await antwort.json()).id;
  const pumpe = await sessionAnlegen(u, lena, "Pumpe", themaId, [await lernzielAnlegen(u, lena, themaId, "Stadien nennen")], [dokumentId]);
  const notfall = await sessionAnlegen(u, lena, "Herzschwäche im Notfall");
  cohere.anfragen.length = 0;

  // Das Stichwort im Namen steht vor dem Treffer über das Dokument.
  const mitStichwort = await suchen(u, lena, "Herzschwäche");
  expect(mitStichwort.treffer.map((t) => t.id)).toEqual([notfall, pumpe]);
  expect(mitStichwort.nurBedeutung).toBeUndefined();
  // Ticket 712: Ohne Stichworttreffer empfiehlt die Liste nichts.
  expect(await suchen(u, lena, "Herzschwäche", themaId)).toMatchObject({ treffer: [{ id: pumpe }], nurBedeutung: true });
  // An Cohere gehen die Eingabe und Seiten der Dokumente, nicht die Namen der Sessions.
  expect(cohere.anfragen.length).toBeGreaterThan(0);
  expect(JSON.stringify(cohere.anfragen)).not.toMatch(/Notfall|Pumpe|Kardiologie/);

  cohere.anfragen.length = 0;
  expect((await suchen(u, lena, '"Herzschwäche"')).treffer.map((t) => t.id)).toEqual([notfall]);
  expect(cohere.anfragen).toEqual([]);
});

// Ticket 786: Auf der Übersicht und der Themenseite wählt das Sprachmodell.
const sagt = (inhalt: object): Aufnahme => ({
  datei: "websuche-suchtext.sse",
  ersetzen: { von: '\\"digoxin heart failure mortality guideline\\"\\n', durch: JSON.stringify(JSON.stringify(inhalt)).slice(1, -1) },
});

async function turnySucht(umgebung: Umgebung, cookie: string, body: object) {
  const antwort = await umgebung.anfrage("/api/lernsuche", { cookie, body });
  expect(antwort.status).toBe(200);
  return lernsucheSchema.parse(await antwort.json());
}

test("das Modell sieht Lernziele und Lernstand, seine Reihenfolge gilt, unbekannte Nummern fallen weg", async () => {
  u = await umgebungErstellen([sagt({ treffer: [3, 9, 1, 3], rueckfragen: [] })]);
  const { lena, herz, niere } = await lenaMitSessions(u);

  // Zuletzt angelegt steht zuerst: 1 Niere, 2 EKG, 3 Herzinsuffizienz.
  expect((await turnySucht(u, lena, { eingabe: "Herzschwäche" })).treffer.map((t) => [t.art, t.id])).toEqual([["session", herz], ["deck", herz], ["session", niere]]);
  const anfrage = u.api.roh.at(-1) ?? "";
  expect(anfrage).toContain("Lernziele: erklären, wie ACE-Hemmer wirken");
  expect(anfrage).toContain("Die Session hat 1 Lernziel und 1 Karte zum Abfragen.");
  expect(anfrage).toContain("Die Session ist neu");
});

test("mit Thema sieht das Modell nur dessen Sessions, auch der Ersatz bleibt im Thema", async () => {
  u = await umgebungErstellen([sagt({ treffer: [1, 2], rueckfragen: [] }), sagt({ falsch: 1 }), sagt({ falsch: 1 })]);
  const { lena, herz, themaId } = await lenaMitSessions(u);

  expect((await turnySucht(u, lena, { eingabe: "etwas Kurzes", themaId })).treffer.map((t) => t.id)).toEqual([herz, herz]);
  expect(u.api.roh.at(-1)).not.toMatch(/EKG|Niere/);
  expect((await turnySucht(u, lena, { eingabe: "Hemmer EKG", themaId })).treffer.map((t) => t.id)).toEqual([herz, herz]);
});

test("ein aus dem Kontext entferntes Lernziel geht nicht ans Modell", async () => {
  u = await umgebungErstellen([sagt({ treffer: [], rueckfragen: [] })]);
  const { lena } = await lenaMitSessions(u);
  await sql(u, "UPDATE lernziel SET aus_kontext_entfernt = true");

  expect(await turnySucht(u, lena, { eingabe: "Herzschwäche" })).toEqual({ treffer: [] });
  expect(u.api.roh.at(-1)).not.toContain("ACE-Hemmer");
});

test("bei Rückfragen gibt es keine Treffer, nach den Antworten fragt Turny nicht mehr", async () => {
  const wahl = { treffer: [1], rueckfragen: [{ frage: "Welches Organ?", antworten: ["Herz", "Niere"] }, { frage: "Nur eine Antwort?", antworten: ["ja"] }] };
  u = await umgebungErstellen([sagt(wahl), sagt(wahl), sagt(wahl)]);
  const { lena, niere } = await lenaMitSessions(u);

  expect(await turnySucht(u, lena, { eingabe: "Insuffizienz" })).toEqual({ treffer: [], rueckfragen: [wahl.rueckfragen[0]] });
  expect((await turnySucht(u, lena, { eingabe: "Insuffizienz", antworten: [{ frage: "Welches Organ?", antwort: "Niere" }] })).treffer.map((t) => t.id)).toEqual([niere]);
  expect(u.api.roh.at(-1)).toContain("Welches Organ? Niere");
  expect((await turnySucht(u, lena, { eingabe: "Insuffizienz", antworten: [] })).rueckfragen).toBeUndefined();
});

test("antwortet das Modell nicht, sucht das Stichwort und die Antwort sagt es; Anführungszeichen gehen nie ans Modell", async () => {
  u = await umgebungErstellen([sagt({ falsch: 1 }), sagt({ falsch: 1 })]);
  const { lena, ekg } = await lenaMitSessions(u);

  expect(await turnySucht(u, lena, { eingabe: '"EKG"' })).toMatchObject({ treffer: [{ id: ekg }] });
  expect(u.api.roh).toHaveLength(0);
  const ersatz = await turnySucht(u, lena, { eingabe: "EKG" });
  expect(ersatz).toMatchObject({ treffer: [{ id: ekg }], turnyAusgefallen: true });
});
