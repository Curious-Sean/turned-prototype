import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentSchema, ordnerSchema, type Ich } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personMitPasswort, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 623: "Turned zurücksetzen" (02-datenmodell.md, "Zurücksetzen"). Die Inhalte gehen immer, die Einstellungen nur
// mit dem Häkchen, das Konto bleibt.
//
// Bricht ein Test hier wegen einer neuen Tabelle oder Spalte: Ordne sie unten ein. Eine Tabelle mit Inhalten und eine
// Spalte mit einer Einstellung brauchen sonst nichts. Alles andere gehört zusätzlich in eine neue Fassung der Funktion
// person_zuruecksetzen, per Migration.

const INHALTE = [
  "abschnitt", "aenderung", "aktivitaet", "attrappe_klick", "befinden", "bewertungspunkt", "bildbeschreibung",
  "challenge_teilnahme", "diagramm", "dokument", "e_learning", "e_learning_kopie", "externer_kalender", "externer_termin",
  "gluecksrad_dreh", "hinweis", "karteikarte", "konzept", "leistenplatz", "lernhandlung", "lernziel", "lernzielplan",
  "leserwahl", "link", "markierung", "mitschrift", "mitschrift_block", "nacherzaehlung", "nachricht", "nebenfrage", "notiz",
  "notiz_bild", "ordner", "plan_erledigt", "planaenderung", "planung", "planung_thema", "reibung", "schachpartie", "schritt", "schritt_lernziel", "seite",
  "session", "session_dokument", "session_lernziel", "session_mitschrift", "session_notiz", "skizze", "socke", "tagebuch",
  "termin", "thema", "todo", "ueberspringen", "versuch", "vorbild",
];
const EINSTELLUNGEN = ["anweisung", "uebersicht_vorlage", "eigener_schluessel", "dienstschluessel", "claude_code_zugang", "chatgpt_zugang", "lokaler_zugang"];
const KONTO = ["sitzung", "zugang", "einwilligung", "tokenverbrauch"];
/** Gehören auch anderen Personen, siehe die eigenen Tests. */
const GETEILT = ["freundschaft", "challenge"];
/** Ohne person_id: für alle Konten, anonym oder nur zum Anmelden. */
const OHNE_PERSON = ["person", "verifikation", "modellkatalog", "modellwahl", "anbieterschluessel", "challenge_lernziel", "meldung", "meldung_anhang"];

const SPALTEN_KONTO = [
  "id", "username", "name", "email", "email_verified", "image", "muss_passwort_wechseln", "kostenlimit_dollar", "administrator",
  "gesperrt", "passwort_zurueckgesetzt_am", "created_at", "updated_at",
];
const SPALTEN_INHALTE = ["strickstuecke"];
const SPALTEN_EINSTELLUNGEN = [
  "sprache", "hintergrund", "ablenkungs_hinweis", "pomodoro_pause", "pausenton", "countdown", "countdown_sekunden",
  "mitschrift_automatisch", "zwischenfrage", "zwischenfrage_sekunden", "zusammenfassen_ab", "karteikarten_alle_themen", "zahlen_im_zusammenhang",
  "xp_anzeigen", "streak_anzeigen", "kontext_getrennt", "nachfrage_bei_stille", "stricken", "socken_anzeigen", "turny_begeistert",
  "turny_ermutigend", "turny_eigener_text", "uebersicht_ausgeblendet", "leitlinien_websites", "bildkriterium", "mistral_ocr", "mikrofon_weg", "mikrofon_sprache", "mikrofon_modell",
  "tag_endet_um", "zeitfaktor", "ressourcen", "feiern", "begruessung_gesehen", "verwaltung_anzeigen", "lernzeitziel_art", "lernzeitziel_minuten", "ziel_wahl",
];

/** Werte, die eine Bedingung der Tabelle verlangt. Alles andere füllt `ueberallEineZeile` nach dem Typ der Spalte. */
const VERLANGT: Record<string, Record<string, unknown>> = {
  lernziel: { thema_id: randomUUID() },
  konzept: { thema_id: randomUUID() },
  bildbeschreibung: { art: "nichts_noetig" },
  tagebuch: { stufe: 1, art: "tag" },
  termin: { art: "pruefung" },
  sitzung: { expires_at: "2099-01-01" },
  tokenverbrauch: { modus: "turned", kosten_dollar: 1 },
};

let u: Umgebung;
let db: pg.Client;
beforeAll(async () => {
  u = await umgebungErstellen([]);
  db = new pg.Client({ connectionString: u.verwaltungUrl });
  await db.connect();
});
afterAll(async () => {
  await db.end();
  await u.schliessen();
});

interface Spalte {
  tabelle: string;
  name: string;
  typ: string;
  pflicht: boolean;
}

async function spalten(): Promise<Spalte[]> {
  const { rows } = await db.query<Spalte>(
    `SELECT c.table_name AS tabelle, c.column_name AS name, c.udt_name AS typ,
            c.is_nullable = 'NO' AND c.column_default IS NULL AND c.is_generated = 'NEVER' AND c.is_identity = 'NO' AS pflicht
     FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' ORDER BY c.table_name, c.ordinal_position`,
  );
  return rows;
}

/** Fortlaufend, damit eindeutige Nummern nicht zusammenstossen. */
let zahl = 1000;

function wert(typ: string): unknown {
  if (typ === "uuid") return randomUUID();
  if (typ === "text") return `t-${randomUUID()}`;
  if (typ === "bool") return true;
  if (typ === "json" || typ === "jsonb") return "[]";
  if (typ === "date" || typ.startsWith("timestamp")) return "2026-12-28";
  if (typ === "time") return "07:30";
  if (typ === "bytea") return Buffer.from("x");
  if (typ.startsWith("_")) return "{}";
  if (/^(int|float|numeric)/.test(typ)) return ++zahl;
  throw new Error(`Kein Wert für den Typ ${typ}`);
}

/**
 * Schreibt für die Person in jede Tabelle mit person_id eine Zeile, auch in eine künftige. Ohne Fremdschlüssel und Trigger:
 * Es kommt nur darauf an, welche Tabellen danach leer sind.
 */
async function ueberallEineZeile(personId: string): Promise<void> {
  const alle = await spalten();
  const tabellen = alle.filter((s) => s.name === "person_id" && !GETEILT.includes(s.tabelle)).map((s) => s.tabelle);
  await db.query("SET session_replication_role = replica");
  try {
    for (const tabelle of tabellen) {
      const werte = new Map<string, unknown>(alle.filter((s) => s.tabelle === tabelle && s.pflicht).map((s) => [s.name, wert(s.typ)]));
      for (const [name, w] of Object.entries(VERLANGT[tabelle] ?? {})) werte.set(name, w);
      werte.set("person_id", personId);
      const namen = [...werte.keys()];
      await db.query(
        `INSERT INTO ${tabelle} (${namen.map((n) => `"${n}"`).join(", ")}) VALUES (${namen.map((_, i) => `$${String(i + 1)}`).join(", ")})`,
        [...werte.values()],
      );
    }
  } finally {
    await db.query("SET session_replication_role = origin");
  }
}

/** Stellt jede Einstellung und jeden Zähler in `person` auf einen anderen Wert als den Startwert. */
async function allesVerstellen(personId: string): Promise<void> {
  const setzen = (await spalten())
    .filter((s) => s.tabelle === "person" && !SPALTEN_KONTO.includes(s.name))
    .map(({ name, typ }) => {
      if (typ === "bool") return `"${name}" = NOT "${name}"`;
      if (typ === "text") return `"${name}" = CASE "${name}" WHEN 'de' THEN 'en' WHEN 'tag' THEN 'woche' ELSE 'anders' END`;
      if (typ === "_text") return `"${name}" = '{anders}'`;
      if (typ === "time") return `"${name}" = '03:00'`;
      return `"${name}" = "${name}" + 1`;
    });
  await db.query(`UPDATE person SET ${setzen.join(", ")} WHERE id = $1`, [personId]);
}

async function personId(benutzername: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>("SELECT id FROM person WHERE username = $1", [benutzername]);
  if (!rows[0]) throw new Error(`Keine Person ${benutzername}`);
  return rows[0].id;
}

async function personZeile(id: string, auswahl: string[]): Promise<Record<string, unknown>> {
  const { rows } = await db.query<{ zeile: Record<string, unknown> }>("SELECT to_jsonb(p) AS zeile FROM person p WHERE id = $1", [id]);
  return Object.fromEntries(auswahl.map((s) => [s, rows[0]?.zeile[s]]));
}

/** Jede Zeile der Person in jeder Tabelle, als Text. Nur Tabellen mit Zeilen. */
async function zeilen(id: string): Promise<Record<string, string[]>> {
  const ergebnis: Record<string, string[]> = {};
  for (const { tabelle } of (await spalten()).filter((s) => s.name === "person_id" || (s.tabelle === "person" && s.name === "id"))) {
    const spalte = tabelle === "person" ? "id" : "person_id";
    const { rows } = await db.query<{ zeile: string }>(`SELECT t::text AS zeile FROM ${tabelle} t WHERE ${spalte} = $1 ORDER BY 1`, [id]);
    if (rows.length > 0) ergebnis[tabelle] = rows.map((r) => r.zeile);
  }
  return ergebnis;
}

function zuruecksetzen(cookie: string, body?: unknown) {
  return u.anfrage("/api/konto/zuruecksetzen", { cookie, methode: "POST", body });
}

const pdf = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz, Text der Seite"] }]) };

test("jede Tabelle und jede Spalte von person ist eingeordnet", async () => {
  const alle = await spalten();
  const mitPerson = new Set(alle.filter((s) => s.name === "person_id").map((s) => s.tabelle));
  expect([...mitPerson].sort()).toEqual([...INHALTE, ...EINSTELLUNGEN, ...KONTO, ...GETEILT].sort());
  expect([...new Set(alle.map((s) => s.tabelle))].filter((t) => !mitPerson.has(t)).sort()).toEqual([...OHNE_PERSON].sort());
  expect(alle.filter((s) => s.tabelle === "person").map((s) => s.name).sort()).toEqual(
    [...SPALTEN_KONTO, ...SPALTEN_INHALTE, ...SPALTEN_EINSTELLUNGEN].sort(),
  );
});

describe.each([
  { einstellungen: true, bleibt: KONTO },
  { einstellungen: false, bleibt: [...KONTO, ...EINSTELLUNGEN] },
])("Turned zurücksetzen, Einstellungen auch: $einstellungen", ({ einstellungen, bleibt }) => {
  const namen = einstellungen ? { ich: "mara", andere: "ben", neu: "neu1" } : { ich: "lea", andere: "tom", neu: "neu2" };

  test("leert genau diese Tabellen und Dateien, das Konto bleibt angemeldet, eine zweite Person verliert nichts", async () => {
    const { cookie, passwort } = await personMitPasswort(u, namen.ich);
    const andere = await personMitPasswort(u, namen.andere);
    const neues = await personMitPasswort(u, namen.neu);
    // Die Testanmeldung schaltet die automatische Mitschrift aus, ein neues Konto hat sie an (Ticket 658).
    await u.anfrage("/api/ich", { cookie: neues.cookie, methode: "PATCH", body: { mitschriftAutomatisch: true } });
    const [ich, fremd, neu] = [await personId(namen.ich), await personId(namen.andere), await personId(namen.neu)];
    // Echte Inhalte mit Verweisen, auch ohne "on delete cascade": Dokument und Thema im Ordner, Ordner im Ordner.
    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "Jahr 5" } })).json());
    const themaId = await themaAnlegen(u, cookie, "Kardiologie");
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, pdf)).json());
    await db.query("INSERT INTO ordner (person_id, name, reihenfolge, oberordner_id) VALUES ($1, 'Innere', 5, $2)", [ich, ordner.id]);
    await db.query("UPDATE thema SET ordner_id = $2 WHERE id = $1", [themaId, ordner.id]);
    await db.query("INSERT INTO notiz (person_id, titel, ordner_id, geloescht_am) VALUES ($1, 'Im Papierkorb', $2, now())", [ich, ordner.id]);
    const fremdesDokument = dokumentSchema.parse(await (await hochladen(u, andere.cookie, await themaAnlegen(u, andere.cookie), pdf)).json());
    await ueberallEineZeile(ich);
    await ueberallEineZeile(fremd);
    await allesVerstellen(ich);
    await allesVerstellen(fremd);
    await db.query("UPDATE person SET administrator = true, kostenlimit_dollar = 3 WHERE id = $1", [ich]);
    const vorher = await zeilen(ich);
    expect(Object.keys(vorher).sort()).toEqual(["person", ...INHALTE, ...EINSTELLUNGEN, ...KONTO].sort());
    const fremdVorher = await zeilen(fremd);
    const personVorher = await personZeile(ich, [...SPALTEN_KONTO, ...SPALTEN_EINSTELLUNGEN]);

    expect((await zuruecksetzen(cookie, { passwort, einstellungen })).status).toBe(204);

    const nachher = await zeilen(ich);
    expect(Object.keys(nachher).sort()).toEqual(["person", ...bleibt].sort());
    // Die laufende Sitzung darf ihr Ablaufdatum verschieben, alles andere bleibt Zeile für Zeile.
    for (const t of bleibt.filter((t) => t !== "sitzung")) expect(nachher[t], t).toEqual(vorher[t]);
    expect(await zeilen(fremd)).toEqual(fremdVorher);

    const konto = SPALTEN_KONTO.filter((s) => s !== "updated_at");
    expect(await personZeile(ich, konto)).toEqual(Object.fromEntries(konto.map((s) => [s, personVorher[s]])));
    // Zurückgesetzt heisst: wie bei einem Konto nach dem ersten Login.
    expect(await personZeile(ich, SPALTEN_INHALTE)).toEqual(await personZeile(neu, SPALTEN_INHALTE));
    expect(await personZeile(ich, SPALTEN_EINSTELLUNGEN)).toEqual(
      einstellungen ? await personZeile(neu, SPALTEN_EINSTELLUNGEN) : Object.fromEntries(SPALTEN_EINSTELLUNGEN.map((s) => [s, personVorher[s]])),
    );

    await expect(u.ablage.lesen(ich, dokument.id)).rejects.toThrow("ENOENT");
    expect((await u.ablage.lesen(fremd, fremdesDokument.id)).length).toBeGreaterThan(0);
    const antwort = await u.anfrage("/api/ich", { cookie });
    expect(antwort.status).toBe(200);
    expect(((await antwort.json()) as Ich).benutzername).toBe(namen.ich);
    const login = await u.anfrage("/api/auth/sign-in/username", { body: { username: namen.ich, password: passwort } });
    expect(login.status).toBe(200);
    // Danach geht Turned weiter wie mit einem neuen Konto.
    await themaAnlegen(u, cookie, "Neuer Anfang");
  });

  test("Freunde und eigene Challenges gehen, eine Blockade der anderen Person bleibt", async () => {
    const wer = [`ida${namen.neu}`, `freund${namen.neu}`, `sperrt${namen.neu}`, `gesperrt${namen.neu}`];
    const { cookie, passwort } = await personMitPasswort(u, wer[0] ?? "");
    for (const w of wer.slice(1)) await personMitPasswort(u, w);
    const ids: string[] = [];
    for (const w of wer) ids.push(await personId(w));
    const [ich, freund, sperrt, gesperrt] = ids;
    const verbinden = (a: unknown, b: unknown, status: string, von: unknown = null) =>
      db.query("INSERT INTO freundschaft (person_id, freund_id, status, blockiert_von) VALUES ($1, $2, $3, $4)", [a, b, status, von]);
    await verbinden(freund, ich, "bestaetigt");
    await verbinden(ich, sperrt, "blockiert", sperrt);
    await verbinden(ich, gesperrt, "blockiert", ich);
    await verbinden(freund, sperrt, "bestaetigt");
    await db.query("INSERT INTO freundschaft (person_id, status, token_hash) VALUES ($1, 'eingeladen', $2)", [ich, randomUUID()]);
    const challenge = async (teilnehmende: unknown[]) => {
      const { rows } = await db.query<{ id: string }>(
        "INSERT INTO challenge (person_id, art, ziel_xp, beginn, ende) VALUES ($1, 'xp', 100, '2026-12-01', '2027-01-31') RETURNING id",
        [ich],
      );
      for (const t of teilnehmende) await db.query("INSERT INTO challenge_teilnahme (challenge_id, person_id, beigetreten) VALUES ($1, $2, true)", [rows[0]?.id, t]);
      return rows[0]?.id;
    };
    const gemeinsam = await challenge([ich, freund]);
    const allein = await challenge([ich]);

    expect((await zuruecksetzen(cookie, { passwort, einstellungen })).status).toBe(204);

    const { rows: rest } = await db.query<{ a: string; b: string; von: string | null }>(
      "SELECT person_id AS a, freund_id AS b, blockiert_von AS von FROM freundschaft WHERE person_id = ANY($1) ORDER BY angelegt_am",
      [[ich, freund, sperrt, gesperrt]],
    );
    expect(rest).toEqual([
      { a: ich, b: sperrt, von: sperrt },
      ...(einstellungen ? [] : [{ a: ich, b: gesperrt, von: ich }]),
      { a: freund, b: sperrt, von: null },
    ]);
    const { rows: challenges } = await db.query("SELECT c.id, c.person_id, t.person_id AS dabei FROM challenge c JOIN challenge_teilnahme t ON t.challenge_id = c.id WHERE c.id = ANY($1)", [[gemeinsam, allein]]);
    expect(challenges).toEqual([{ id: gemeinsam, person_id: null, dabei: freund }]);
    expect((await db.query("SELECT 1 FROM challenge WHERE id = $1", [allein])).rowCount).toBe(0);
  });
});

test("ohne Anmeldung, ohne richtiges Passwort und ohne Angabe zu den Einstellungen löscht die Anfrage nichts", async () => {
  const { cookie, passwort } = await personMitPasswort(u, "kim");
  await themaAnlegen(u, cookie, "Nephrologie");
  const kim = await personId("kim");
  const vorher = await zeilen(kim);

  expect((await zuruecksetzen("", { passwort, einstellungen: true })).status).toBe(401);
  expect((await zuruecksetzen(cookie)).status).toBe(400);
  expect((await zuruecksetzen(cookie, { passwort })).status).toBe(400);
  const falsch = await zuruecksetzen(cookie, { passwort: `${passwort}x`, einstellungen: true });

  expect(falsch.status).toBe(403);
  expect(await falsch.json()).toMatchObject({ code: "falsches_passwort" });
  expect(await zeilen(kim)).toEqual(vorher);
});

test("Zurücksetzen während eines Uploads wartet und löscht danach Dokument und Datei, das Konto bleibt (Ticket 636)", async () => {
  // Das Dokument ist gespeichert, die Datei noch nicht. Ohne Sperre wäre das Zurücksetzen nach einer halben Sekunde fertig
  // und die Datei käme danach ohne Dokument in die Ablage.
  let dazwischen: () => Promise<void> = () => Promise.resolve();
  let zuruecksetzen: Promise<Response> | null = null;
  const v = await umgebungErstellen([], undefined, {
    ablage: (echt) => ({
      ...echt,
      async speichern(id, dokumentId, daten) {
        await dazwischen();
        await echt.speichern(id, dokumentId, daten);
      },
    }),
  });
  try {
    const { cookie, passwort } = await personMitPasswort(v, "ida");
    const themaId = await themaAnlegen(v, cookie, "Pulmologie");
    dazwischen = async () => {
      dazwischen = () => Promise.resolve();
      zuruecksetzen = v.anfrage("/api/konto/zuruecksetzen", { cookie, body: { passwort, einstellungen: false } });
      await Promise.race([zuruecksetzen, new Promise((r) => setTimeout(r, 500))]);
    };
    const antwort = await hochladen(v, cookie, themaId, pdf);
    expect(antwort.status).toBe(201);
    const dokument = dokumentSchema.parse(await antwort.json());
    expect((await (zuruecksetzen as Promise<Response> | null))?.status).toBe(204);

    const ida = v.entfernt[0]?.personId ?? "";
    await expect(v.ablage.lesen(ida, dokument.id)).rejects.toThrow("ENOENT");
    expect((await v.anfrage("/api/ich", { cookie })).status).toBe(200);
  } finally {
    await v.schliessen();
  }
});
