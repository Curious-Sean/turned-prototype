import pg from "pg";
import { afterEach, describe, expect, test } from "vitest";
import { neueKarte } from "../src/server/fsrs";
import { versucheLesen } from "../src/server/versuch";
import { lernzielListeSchema, sessionSchema, type SchrittEingabe } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 293, ADR 0011: Eine Session ohne Thema, die eigene Lernziele hat, lernt mit ihnen wie eine Session mit Thema.
// Noch legt kein Weg der Oberfläche solche Lernziele an, darum zieht der Test Session und Lernziele in der Datenbank aus
// ihrem Thema heraus, wie test/lernziel-ohne-thema.test.ts.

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

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/**
 * Lena mit der Session "Herzinsuffizienz" ohne Thema und ihren Lernzielen L1 "den Kreislauf beschreiben" und L2 "erklären,
 * wie ACE-Hemmer wirken" und zwei Dokumenten wie in test/schritt.test.ts. Turny plant sie mit plan.sse.
 */
async function sessionOhneThemaMitPlan(umgebung: Umgebung) {
  const cookie = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) dokumentIds.push(((await (await hochladen(umgebung, cookie, themaId, datei)).json()) as { id: string }).id);
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
          ],
        },
      })
    ).json(),
  );
  const ids = lernziele.map((l) => l.id);
  const { id } = sessionSchema.parse(
    await (await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds, lernzielIds: ids } })).json(),
  );
  await sql(umgebung, "UPDATE session SET thema_id = NULL WHERE id = $1", [id]);
  await sql(umgebung, "UPDATE lernziel SET thema_id = NULL, session_id = $2 WHERE id = ANY($1)", [ids, id]);
  const plan = await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  expect(plan.status).toBe(201);
  return { cookie, id, themaId, lernzielIds: ids, session: sessionSchema.parse(await plan.json()) };
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

describe("Session ohne Thema lernt mit eigenen Lernzielen", () => {
  test("der Plan nennt ihre Lernziele, eine neue Grundlage gehört der Session", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const { id, themaId, session } = await sessionOhneThemaMitPlan(u);

    const auftrag = JSON.stringify(u.api.anfragen[0]);
    expect(auftrag).toContain("L1 (remember, Stand open): den Kreislauf beschreiben");
    expect(auftrag).toContain("L2 (understand, Stand open): erklären, wie ACE-Hemmer wirken");
    // G1 aus plan.sse wird L3 der Session, das alte Thema bekommt nichts.
    expect(session.plan?.map((s) => s.lernziele.map((l) => [l.kurznummer, l.grundlage]))).toEqual([[["L1", false]], [["L3", true]], [["L2", false]]]);
    expect(await sql(u, "SELECT nr, wortlaut FROM lernziel WHERE session_id = $1 ORDER BY nr", [id])).toEqual([
      { nr: 1, wortlaut: "den Kreislauf beschreiben" },
      { nr: 2, wortlaut: "erklären, wie ACE-Hemmer wirken" },
      { nr: 3, wortlaut: "Vorlast und Nachlast unterscheiden" },
    ]);
    expect(await sql(u, "SELECT id FROM lernziel WHERE thema_id = $1", [themaId])).toEqual([]);
  });

  test("die Lernzielfrage setzt den Stand am Lernziel der Session", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    const { cookie, id, lernzielIds } = await sessionOhneThemaMitPlan(u);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
    await antworten(u, cookie, id, { text: "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.", sicherheit: 90 });

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ ergebnis: "richtig", stand: "unaided_now" });
    expect(await sql(u, "SELECT stand FROM lernziel WHERE id = $1", [lernzielIds[0]])).toEqual([{ stand: "unaided_now" }]);
  });

  test("die Zwischenfrage bietet die fällige Karte eines Lernziels der Session an", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const { cookie, id, lernzielIds } = await sessionOhneThemaMitPlan(u);
    const { faellig, fsrs } = neueKarte(new Date(Date.now() - 60_000));
    const [karte] = await sql<{ id: string }>(
      u,
      `INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
       SELECT person_id, id, 'Was macht das Herz?', 'Es pumpt.', $2, $3 FROM lernziel WHERE id = $1 RETURNING id`,
      [lernzielIds[0], faellig, JSON.stringify(fsrs)],
    );
    expect((await u.anfrage(`/api/sessions/${id}/befinden`, { cookie, body: { energie: 3 } })).status).toBe(204);
    expect(await (await u.anfrage(`/api/sessions/${id}/zwischenfrage`, { cookie })).json()).toMatchObject({ art: "karteikarte", karteId: karte?.id });
  });
});
