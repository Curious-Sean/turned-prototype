import pg from "pg";
import { afterEach, describe, expect, test } from "vitest";
import { neueKarte } from "../src/server/fsrs";
import { inhaltEintragSchema, linkZieleSchema, lernzielListeSchema, sessionSchema, wiederholenAuswahlSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 292, ADR 0011: Ein Lernziel gehört einem Thema oder einer Session ohne Thema. Noch legt kein Weg der Oberfläche
// solche Lernziele an, darum zieht der Test sie in der Datenbank aus ihrem Thema heraus.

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

/** Lena mit der Session "Klappenfehler" ohne Thema, die L1 "Klappenfehler einteilen" und eine Karte dazu hat. */
async function sessionOhneThema(umgebung: Umgebung) {
  const lena = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, lena, "Herz");
  const [ziel] = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie: lena,
        body: { lernziele: [{ wortlaut: "Klappenfehler einteilen", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const lernzielId = ziel?.id ?? "";
  const antwort = await umgebung.anfrage("/api/sessions", {
    cookie: lena,
    body: { themaId, schwerpunkt: "Klappenfehler", dokumentIds: [], lernzielIds: [lernzielId] },
  });
  const sessionId = sessionSchema.parse(await antwort.json()).id;
  await sql(umgebung, "UPDATE session SET thema_id = NULL WHERE id = $1", [sessionId]);
  await sql(umgebung, "UPDATE lernziel SET thema_id = NULL, session_id = $2, stand = 'hinted' WHERE id = $1", [lernzielId, sessionId]);
  const { faellig, fsrs } = neueKarte(new Date(Date.now() - 60_000));
  const [karte] = await sql<{ id: string }>(
    umgebung,
    `INSERT INTO karteikarte (person_id, lernziel_id, session_id, frage, antwort, faellig, fsrs)
     SELECT person_id, id, $2, 'Welche Klappenfehler gibt es?', 'Stenose und Insuffizienz', $3, $4 FROM lernziel WHERE id = $1
     RETURNING id`,
    [lernzielId, sessionId, faellig, JSON.stringify(fsrs)],
  );
  return { lena, themaId, sessionId, lernzielId, karteId: karte?.id ?? "" };
}

async function inhalte(umgebung: Umgebung, cookie: string, art: string) {
  const antwort = await umgebung.anfrage(`/api/inhalte/${art}`, { cookie });
  expect(antwort.status).toBe(200);
  return inhaltEintragSchema.array().parse(await antwort.json());
}

describe("Lernziel einer Session ohne Thema", () => {
  test("die Datenbank verlangt genau eines von Thema und Session, die Kurznummer zählt pro Session", async () => {
    u = await umgebungErstellen();
    const { sessionId, lernzielId, themaId } = await sessionOhneThema(u);
    await expect(sql(u, "UPDATE lernziel SET thema_id = $2 WHERE id = $1", [lernzielId, themaId])).rejects.toThrow(/lernziel_thema_oder_session/);
    await expect(sql(u, "UPDATE lernziel SET session_id = NULL WHERE id = $1", [lernzielId])).rejects.toThrow(/lernziel_thema_oder_session/);
    await expect(
      sql(u, "INSERT INTO lernziel (person_id, session_id, nr, wortlaut, denkstufe) SELECT person_id, session_id, 1, 'doppelt', 'remember' FROM lernziel WHERE id = $1", [lernzielId]),
    ).rejects.toThrow(/lernziel_nr_in_session_eindeutig/);
    // Im Thema ist L1 wieder frei.
    await sql(u, "INSERT INTO lernziel (person_id, thema_id, nr, wortlaut, denkstufe) SELECT person_id, $2, 1, 'neu im Thema', 'remember' FROM lernziel WHERE id = $1", [lernzielId, themaId]);
    expect(sessionId).not.toBe("");
  });

  test("Inhalte zeigen Lernziel und Karte ohne Thema und öffnen die Session", async () => {
    u = await umgebungErstellen();
    const { lena, sessionId, lernzielId, karteId } = await sessionOhneThema(u);

    expect(await inhalte(u, lena, "lernziele")).toMatchObject([
      { id: lernzielId, titel: "Klappenfehler einteilen", ort: "", themaId: null, sessionId, lernziel: { kurznummer: "L1", stand: "hinted" } },
    ]);
    expect(await inhalte(u, lena, "karten")).toMatchObject([
      { id: karteId, ort: "", themaId: null, sessionId, karte: { themaId: null, thema: null, kurznummer: "L1" } },
    ]);
  });

  test("Wiederholen zeigt die Karte mit leerem Thema nur ohne Fokus, mit Detailtiefe nach ihrer Priorität", async () => {
    u = await umgebungErstellen();
    const { lena, karteId } = await sessionOhneThema(u);
    const auswahl = async (fokus: string | null, tiefe: string) => {
      const antwort = await (u as Umgebung).anfrage(`/api/wiederholen?${fokus ? `fokus=${fokus}&` : ""}tiefe=${tiefe}&folge=faellig&zeit=30`, { cookie: lena });
      expect(antwort.status).toBe(200);
      return wiederholenAuswahlSchema.parse(await antwort.json());
    };
    expect((await auswahl(null, "standard")).karten).toMatchObject([{ id: karteId, themaId: null, thema: null, kurznummer: "L1" }]);
    // Priorität normal: im Überblick nicht dabei.
    expect((await auswahl(null, "ueberblick")).karten).toEqual([]);
    for (const fokus of ["praxis", "pruefung"]) expect((await auswahl(fokus, "detail")).karten).toEqual([]);
  });

  test("ein Link auf das Lernziel kennt seine Session statt eines Themas", async () => {
    u = await umgebungErstellen();
    const { lena, sessionId, lernzielId } = await sessionOhneThema(u);
    const antwort = await u.anfrage("/api/links/ziele", { cookie: lena });
    expect(antwort.status).toBe(200);
    expect(linkZieleSchema.parse(await antwort.json()).lernziele).toEqual([
      { id: lernzielId, themaId: null, thema: null, sessionId, nr: 1, wortlaut: "Klappenfehler einteilen" },
    ]);
  });

  test("im Papierkorb verschwinden Lernziel und Karte mit der Session, endgültig gelöscht gehen sie mit ihr", async () => {
    u = await umgebungErstellen();
    const { lena, sessionId, lernzielId } = await sessionOhneThema(u);
    expect((await u.anfrage(`/api/sessions/${sessionId}`, { cookie: lena, methode: "DELETE", body: { mitschrift: true, fehler: true } })).status).toBeLessThan(300);

    expect(await inhalte(u, lena, "lernziele")).toEqual([]);
    expect(await inhalte(u, lena, "karten")).toEqual([]);

    await sql(u, "DELETE FROM session WHERE id = $1", [sessionId]);
    expect(await sql(u, "SELECT id FROM lernziel WHERE id = $1", [lernzielId])).toEqual([]);
    expect(await sql(u, "SELECT id FROM karteikarte WHERE lernziel_id = $1", [lernzielId])).toEqual([]);
  });
});
