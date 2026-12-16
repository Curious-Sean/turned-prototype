import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { fehlerSchema, lernzielListeSchema, sicherheitZahlenSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 35, Grafik "Sicherheit gegen Ergebnis" auf der Themenseite (03-lernablauf.md): pro Stufe der Sicherheit die
// bewerteten Antworten zu Lernzielen des Themas und wie viele davon "richtig" waren. "Weiss nicht" zählt nicht.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function themaMitLernziel(cookie: string, name: string): Promise<{ themaId: string; lernzielId: string }> {
  const themaId = await themaAnlegen(u, cookie, name);
  const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: { lernziele: [{ wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  const [l] = lernzielListeSchema.parse(await antwort.json());
  if (!l) throw new Error("Kein Lernziel");
  return { themaId, lernzielId: l.id };
}

/** Legt Versuche zum Lernziel an, je mit Sicherheit und Ergebnis. Session und Schritt nur als Halt. */
async function versucheAnlegen(lernzielId: string, versuche: [number | null, string | null][]) {
  const werte = versuche
    .map(([s, e]) => `(${s === null ? "NULL" : String(s)}, ${e === null ? "NULL" : `'${e}'`})`)
    .join(", ");
  await u.alsVerwaltung(`
    WITH l AS (SELECT id, person_id FROM lernziel WHERE id = '${lernzielId}'),
    s AS (
      INSERT INTO session (person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
      SELECT person_id, 'Probe', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}' FROM l RETURNING id, person_id
    ), sch AS (
      INSERT INTO schritt (person_id, session_id, nr, name) SELECT person_id, id, 1, 'Schritt' FROM s RETURNING id, person_id, session_id
    )
    INSERT INTO versuch (person_id, session_id, schritt_id, art, frage, lernziel_id, sicherheit, ergebnis, beantwortet_am)
    SELECT sch.person_id, sch.session_id, sch.id, 'lernzielfrage', 'Frage', '${lernzielId}', w.sicherheit, w.ergebnis, now()
    FROM sch, (VALUES ${werte}) AS w(sicherheit, ergebnis)`);
}

describe("Sicherheit gegen Ergebnis", () => {
  test("zählt pro Stufe die bewerteten Antworten des Themas und die richtigen", async () => {
    const cookie = await personAnmelden(u, "ida");
    const { themaId, lernzielId } = await themaMitLernziel(cookie, "Kardiologie");
    await versucheAnlegen(lernzielId, [
      [90, "richtig"],
      [90, "teilweise"],
      [90, "falsch"],
      [30, "richtig"],
      // "Weiss nicht" und noch nicht bewertete Antworten zählen nicht.
      [null, "falsch"],
      [70, null],
    ]);
    const anderes = await themaMitLernziel(cookie, "Pneumologie");
    await versucheAnlegen(anderes.lernzielId, [[90, "richtig"]]);

    const antwort = await u.anfrage(`/api/themen/${themaId}/sicherheit`, { cookie });
    expect(antwort.status).toBe(200);
    expect(sicherheitZahlenSchema.parse(await antwort.json())).toEqual([
      { sicherheit: 30, anzahl: 1, richtig: 1 },
      { sicherheit: 90, anzahl: 3, richtig: 1 },
    ]);
  });

  test("ein fremdes Thema gibt es nicht", async () => {
    const besitzer = await personAnmelden(u, "jan");
    const { themaId, lernzielId } = await themaMitLernziel(besitzer, "Nephrologie");
    await versucheAnlegen(lernzielId, [[50, "richtig"]]);
    const fremd = await personAnmelden(u, "kim");

    const antwort = await u.anfrage(`/api/themen/${themaId}/sicherheit`, { cookie: fremd });
    expect(antwort.status).toBe(404);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("nicht_gefunden");
  });
});
