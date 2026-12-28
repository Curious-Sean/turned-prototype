import pg from "pg";
import { afterEach, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { neueKarte } from "../src/server/fsrs";
import { lernstandSaetze, type Kandidat } from "../src/server/lernsuche";
import { lernsucheSchema, lernzielListeSchema, sessionSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 258: Die Person schreibt auf der Übersicht, was sie als Nächstes lernen will. Jev ordnet ihre Sessions und
// Kartendecks. Jev ist eine Attrappe: Sie hält jede Anfrage fest und antwortet mit den Wahrscheinlichkeiten aus `werte`,
// nach dem Namen der Session in der Aussage.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

interface Anfrage {
  schluessel: string;
  body: { state: string; questions: Record<string, { type: string; instructions: string }> };
}

function jevAttrappe(werte: Record<string, number>, status = 200) {
  const anfragen: Anfrage[] = [];
  const fetch = (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as Anfrage["body"];
    anfragen.push({ schluessel: (new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, ""), body });
    if (status !== 200) return Promise.resolve(new Response("{}", { status }));
    const answers = Object.fromEntries(
      Object.entries(body.questions).map(([id, f]) => {
        const name = Object.keys(werte).find((n) => f.instructions.includes(`Lerneinheit: ${n}`));
        return [id, { noul: name ? (werte[name] ?? 0) : 0 }];
      }),
    );
    return Promise.resolve(new Response(JSON.stringify({ model: "jev-1.14.0", answers, usage: { input_tokens: 1_000_000, output_tokens: 0 } })));
  };
  return { anfragen, fetch };
}

async function sql<T extends pg.QueryResultRow>(umgebung: Umgebung, text: string, werte: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: umgebung.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<T>(text, werte)).rows;
  } finally {
    await c.end();
  }
}

async function sessionAnlegen(umgebung: Umgebung, cookie: string, name: string, themaId: string | null = null, lernzielIds: string[] = []) {
  const antwort = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, schwerpunkt: name, dokumentIds: [], lernzielIds } });
  return sessionSchema.parse(await antwort.json()).id;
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
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie: lena,
        body: { lernziele: [{ wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const lernzielId = lernziele[0]?.id ?? "";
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

test("Jevs Reihenfolge gilt: was besser passt, steht zuoberst, was nicht passt, fehlt; Jev sieht Namen und Lernstand", async () => {
  const jev = jevAttrappe({ Herzinsuffizienz: 0.93, EKG: 0.61, Niere: 0.04 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch });
  const { lena, herz, ekg } = await lenaMitSessions(u);

  // "Herzschwäche" steht in keinem Namen: Die Stichwortsuche fände nichts.
  const ergebnis = await suchen(u, lena, "Herzschwäche");

  expect(ergebnis).toEqual({
    geordnetVon: "jev",
    treffer: [
      { art: "session", id: herz, name: "Herzinsuffizienz", thema: "Kardiologie", status: "laeuft", karten: 1 },
      { art: "deck", id: herz, name: "Herzinsuffizienz", thema: "Kardiologie", status: "laeuft", karten: 1 },
      { art: "session", id: ekg, name: "EKG", thema: null, status: "laeuft", karten: 0 },
    ],
  });
  expect(jev.anfragen).toHaveLength(1);
  const [anfrage] = jev.anfragen;
  expect(anfrage?.schluessel).toBe("ts-turned");
  expect(anfrage?.body.state).toContain("Herzschwäche");
  expect(anfrage?.body.questions[herz]).toEqual({
    type: "noul",
    instructions: expect.stringMatching(
      /Lerneinheit: Herzinsuffizienz\nThema: Kardiologie\nLernziele: erklären, wie ACE-Hemmer wirken\nLernstand: Die Session ist angefangen und nicht fertig\. Die Person kann noch nichts davon gut\. Sie macht hier keine Fehler\. Bis alles sitzt, braucht sie noch etwa 6 Minuten, das ist kurz\. Die Session hat 1 Lernziel und 1 Karte zum Abfragen\.$/,
    ) as string,
  });
});

test("Jev bekommt die Minuten mit dem Zeitfaktor des Kontos", async () => {
  const jev = jevAttrappe({ Herzinsuffizienz: 0.9 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch });
  const { lena, herz } = await lenaMitSessions(u);
  await sql(u, "UPDATE person SET zeitfaktor = 3 WHERE username = 'lena'");
  await suchen(u, lena, "Herzschwäche");
  expect(jev.anfragen[0]?.body.questions[herz]).toEqual({ type: "noul", instructions: expect.stringContaining("etwa 18 Minuten, das ist kurz.") as string });
});

test("jeder Aufruf steht im Verbrauch der Person, ohne Session", async () => {
  u = await umgebungErstellen([], undefined, { jev: jevAttrappe({ EKG: 0.9 }).fetch });
  const { lena } = await lenaMitSessions(u);
  await suchen(u, lena, "Herzrhythmus");

  const personen = await sql<{ id: string }>(u, "SELECT id FROM person WHERE username = 'lena'");
  expect((await verbrauchLesen(u.db, personen[0]?.id ?? "")).map((z) => [z.anbieter, z.zweck, z.modus, z.sessionId, z.kostenDollar])).toEqual([
    ["typesafe", "entscheider", "turned", null, 0.042],
  ]);
});

test("fällt Jev aus, ordnet die Stichwortsuche", async () => {
  const jev = jevAttrappe({}, 500);
  u = await umgebungErstellen([], undefined, { jev: jev.fetch });
  const { lena, herz, ekg } = await lenaMitSessions(u);

  // "ACE-Hemmer" steht im Lernziel der Session Herzinsuffizienz, "EKG" im Namen der zweiten. Zwei Wörter schlagen eines.
  expect(await suchen(u, lena, "Hemmer ACE EKG")).toEqual({
    geordnetVon: "stichwort",
    treffer: [
      expect.objectContaining({ art: "session", id: herz }),
      expect.objectContaining({ art: "deck", id: herz }),
      expect.objectContaining({ art: "session", id: ekg }),
    ],
  });
  expect(jev.anfragen).toHaveLength(1);
  expect(await suchen(u, lena, "Herzschwäche")).toEqual({ geordnetVon: "stichwort", treffer: [] });
});

// Ticket 570: Auf der Themenseite sucht das Feld nur in diesem Thema.
test("mit Thema findet die Suche nur dessen Sessions, und nur sie gehen an Jev", async () => {
  const jev = jevAttrappe({ Herzinsuffizienz: 0.9, EKG: 0.9 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch });
  const { lena, herz, themaId } = await lenaMitSessions(u);

  expect((await suchen(u, lena, "Herz", themaId)).treffer.map((t) => t.id)).toEqual([herz, herz]);
  expect(Object.keys(jev.anfragen[0]?.body.questions ?? {})).toHaveLength(1);
});

test("ist das Kostenlimit erreicht, fragt die Suche Jev nicht und ordnet nach Stichwort", async () => {
  const jev = jevAttrappe({ EKG: 0.9 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch, startwert: 0 });
  const { lena, ekg } = await lenaMitSessions(u);

  expect(await suchen(u, lena, "ekg")).toEqual({ geordnetVon: "stichwort", treffer: [expect.objectContaining({ id: ekg })] });
  expect(jev.anfragen).toHaveLength(0);
});

test("mit eigenem Jev-Schlüssel läuft die Suche über ihn, auch bei erreichtem Kostenlimit", async () => {
  const jev = jevAttrappe({ EKG: 0.9 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch, startwert: 0 });
  const { lena, ekg } = await lenaMitSessions(u);
  const gespeichert = await u.anfrage("/api/dienstschluessel/typesafe", { cookie: lena, methode: "PUT", body: { schluessel: "ts-person-geheim-wxyz9876" } });
  expect(gespeichert.status).toBe(200);
  jev.anfragen.length = 0;

  expect(await suchen(u, lena, "Herzrhythmus")).toEqual({ geordnetVon: "jev", treffer: [expect.objectContaining({ id: ekg })] });
  expect(jev.anfragen.map((a) => a.schluessel)).toEqual(["ts-person-geheim-wxyz9876"]);
});

test("eine andere Person findet Lenas Sessions nicht", async () => {
  const jev = jevAttrappe({ EKG: 0.9 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch });
  await lenaMitSessions(u);
  const tom = await personAnmelden(u, "tom");

  expect(await suchen(u, tom, "EKG")).toEqual({ geordnetVon: "stichwort", treffer: [] });
  expect(jev.anfragen).toHaveLength(0);
});

test("ein Deck, dessen Lernziele noch nicht geprüft sind, steht nicht da: Seine Abfrage wäre leer", async () => {
  u = await umgebungErstellen([], undefined, { jev: jevAttrappe({ Herzinsuffizienz: 0.9 }).fetch });
  const { lena, herz } = await lenaMitSessions(u);
  await sql(u, "UPDATE lernziel SET stand = 'open'");

  expect((await suchen(u, lena, "Herzschwäche")).treffer).toEqual([expect.objectContaining({ art: "session", id: herz, karten: 0 })]);
});

// Ticket 267: Eine Anfrage an Jev fasst 64 000 Tokens. Namen mit je 60 000 Zeichen stehen hier für viele Sessions: Zwei
// passen hinein, die dritte nicht.
test("passen nicht alle Sessions in eine Anfrage, bewertet Jev die zuletzt gelernten, in einer einzigen Anfrage", async () => {
  const jev = jevAttrappe({ Herzinsuffizienz: 0.9, EKG: 0.8, Niere: 0.99 });
  u = await umgebungErstellen([], undefined, { jev: jev.fetch });
  const { lena, herz, ekg, niere } = await lenaMitSessions(u);
  await sql(u, "UPDATE session SET name = name || repeat(' x', 30000), angelegt_am = '2026-01-01'");
  // "Niere" ist am jüngsten angelegt, aber nie fortgesetzt. "EKG" lief danach weiter, von "Herzinsuffizienz" hat Lena eine Karte bewertet.
  await sql(u, "UPDATE session SET angelegt_am = '2026-02-01' WHERE id = $1", [niere]);
  await sql(u, "INSERT INTO aktivitaet (person_id, minute, lernen, session_id) SELECT person_id, '2026-03-01', true, id FROM session WHERE id = $1", [ekg]);
  await sql(u, `UPDATE karteikarte SET fsrs = jsonb_set(fsrs, '{last_review}', '"2026-04-01T08:00:00.000Z"') WHERE session_id = $1`, [herz]);

  const ergebnis = await suchen(u, lena, "Herzschwäche");

  expect(jev.anfragen.map((a) => Object.keys(a.body.questions).sort())).toEqual([[herz, ekg].sort()]);
  expect(ergebnis.treffer.map((x) => [x.art, x.id])).toEqual([["session", herz], ["deck", herz], ["session", ekg]]);
});

// Ticket 429, zweiter Versuch: Jev sieht je Session den Lernstand in ganzen Sätzen, gedeutet für die Person. Eine Angabe
// ohne Daten fehlt.
const TAG = 24 * 60 * 60 * 1000;
const JETZT = Date.parse("2026-12-23T10:00:00Z");
const leer: Kandidat = { id: "s", name: "EKG", thema: null, lernziele: [], status: "laeuft", karten: 0, zuletztGelernt: JETZT, staende: [], gruppen: { erledigt: 0, alle: 0 }, gelerntAm: null, faktor: null, kontoFaktor: 1 };

test("Lernstand einer neuen Session ohne Lernziele, Plan und Lernen: nur dass sie neu ist", () => {
  expect(lernstandSaetze(leer, JETZT)).toBe("Die Session ist neu, die Person hat noch nicht damit begonnen. Alles darin ist neu für sie.");
});

test("Lernstand einer halb gelernten Session: Teile, Können, Fehler, lange Restzeit wie auf der Themenseite, Umfang, zuletzt", () => {
  const halb: Kandidat = {
    ...leer,
    status: "unterbrochen",
    staende: ["unaided", "retained", "unaided_now", "selbst", "hinted", "told", "wrong", "open", "open", "open"],
    gruppen: { erledigt: 1, alle: 3 },
    karten: 7,
    gelerntAm: JETZT - 12 * TAG - 3600_000,
  };
  expect(lernstandSaetze(halb, JETZT)).toBe(
    "Die Session ist angefangen und nicht fertig, 1 von 3 Teilen ist erledigt. Die Person kann einiges davon gut, vieles aber noch nicht. " +
      "Sie macht hier noch Fehler. Bis alles sitzt, braucht sie noch etwa 79 Minuten, das ist lang. " +
      "Die Session hat 10 Lernziele und 7 Karten zum Abfragen. Die Person hat zuletzt vor 12 Tagen darin gelernt.",
  );
});

test("Lernstand einer abgeschlossenen Session: kurze Restzeit mit dem Lernzeit-Faktor des Themas, kürzlich gelernt", () => {
  const fertig: Kandidat = { ...leer, status: "abgeschlossen", staende: ["retained", "unaided", "hinted"], gruppen: { erledigt: 2, alle: 2 }, karten: 3, gelerntAm: JETZT - TAG / 2, faktor: 1.5 };
  expect(lernstandSaetze(fertig, JETZT)).toBe(
    "Die Session ist abgeschlossen. Die Person kann das meiste davon gut, aber nicht alles. Sie macht hier keine Fehler. " +
      "Bis alles sitzt, braucht sie noch etwa 9 Minuten, das ist kurz. Die Session hat 3 Lernziele und 3 Karten zum Abfragen. " +
      "Die Person hat kürzlich darin gelernt, zuletzt heute.",
  );
});

test("Lernstand mit Faktor 2 des Kontos: doppelte Minuten, 15 geschätzte Minuten heissen nicht mehr kurz", () => {
  const offen: Kandidat = { ...leer, staende: ["open"] };
  expect(lernstandSaetze(offen, JETZT)).toContain("etwa 15 Minuten, das ist kurz.");
  const langsam = lernstandSaetze({ ...offen, kontoFaktor: 2 }, JETZT);
  expect(langsam).toContain("etwa 30 Minuten.");
  expect(langsam).not.toContain("kurz");
});

test("Lernstand einer alten abgeschlossenen Session, die ganz sitzt: alles gut, keine Restzeit, lange nicht gelernt", () => {
  const alt: Kandidat = { ...leer, status: "abgeschlossen", staende: ["retained", "unaided"], gruppen: { erledigt: 1, alle: 1 }, karten: 2, gelerntAm: JETZT - 40 * TAG };
  expect(lernstandSaetze(alt, JETZT)).toBe(
    "Die Session ist abgeschlossen. Die Person kann alles davon gut. Sie macht hier keine Fehler. " +
      "Die Session hat 2 Lernziele und 2 Karten zum Abfragen. Die Person hat lange nicht darin gelernt, zuletzt vor 40 Tagen.",
  );
});
