// Ticket 611: was der Dienst der Desktop-App für die Erinnerung hinterlegt und ob gerade eine Session offen ist.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { lernstandHinterlegen, planErreichtBis, zielErreichtBis } from "../desktop/dienst/lernstand";
import { testordnerAnlegen } from "../scripts/testablage";
import { freieSession, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
let daten: string;
let sessionId: string;
beforeAll(async () => {
  u = await umgebungErstellen();
  daten = testordnerAnlegen("turned-lernstand-");
  sessionId = await freieSession(u, await personAnmelden(u, "ada"));
});
afterAll(async () => {
  rmSync(daten, { recursive: true, force: true });
  await u.schliessen();
});
beforeEach(() => u.alsVerwaltung("DELETE FROM aktivitaet"));

/** Mittwoch, nach der Uhr dieses Computers. */
const JETZT = new Date(2026, 11, 30, 12, 0, 30);
/** Trägt `anzahl` Minuten ein, die letzte `vor` Minuten vor JETZT. */
const lernen = (vor: number, anzahl = 1, session: string | null = null) =>
  u.alsVerwaltung(`INSERT INTO aktivitaet (person_id, minute, lernen, session_id)
    SELECT id, date_trunc('minute', '${JETZT.toISOString()}'::timestamptz) - (${String(vor)} + n) * interval '1 minute', true, ${session ? `'${session}'` : "NULL"}
    FROM person, generate_series(0, ${String(anzahl - 1)}) AS n`);
const ziel = (art: string, minuten: number) => u.alsVerwaltung(`UPDATE person SET lernzeitziel_art = '${art}', lernzeitziel_minuten = ${String(minuten)}`);
async function stand() {
  const { sessionOffen } = await lernstandHinterlegen(u.verwaltungUrl, daten, JETZT);
  return { sessionOffen, ...(JSON.parse(readFileSync(join(daten, "lernstand.json"), "utf8")) as object) };
}

test("ein Ziel pro Tag ist erst mit der letzten Minute von heute erreicht", async () => {
  await ziel("tag", 20);
  await lernen(60, 19);
  await lernen(24 * 60, 30);
  expect(await stand()).toEqual({ sessionOffen: false, sprache: "de", zielErreichtBis: null });
  await lernen(90);
  expect(await stand()).toMatchObject({ zielErreichtBis: "2026-12-30" });
});

test("ein Ziel pro Woche gilt bis Sonntag, davor genügt eine Minute für heute", async () => {
  await ziel("woche", 30);
  await lernen(24 * 60, 29);
  expect(await stand()).toMatchObject({ zielErreichtBis: null });
  await ziel("woche", 31);
  await lernen(60);
  expect(await stand()).toMatchObject({ zielErreichtBis: "2026-12-30" });
  await ziel("woche", 30);
  expect(await stand()).toMatchObject({ zielErreichtBis: "2027-01-03" });
});

test("offen ist die Session auch in der Pause, danach oder nach dem Abschluss nicht mehr", async () => {
  await u.alsVerwaltung("UPDATE person SET pomodoro_pause = 5");
  await lernen(6, 1, sessionId);
  expect(await stand()).toMatchObject({ sessionOffen: true });
  await u.alsVerwaltung("UPDATE session SET status = 'abgeschlossen'");
  expect(await stand()).toMatchObject({ sessionOffen: false });
  await u.alsVerwaltung("UPDATE session SET status = 'laeuft'; DELETE FROM aktivitaet");
  await lernen(8, 1, sessionId);
  expect(await stand()).toMatchObject({ sessionOffen: false });
});

test("ein Ziel pro Woche gilt bis Sonntag, auch wenn die Woche im Vormonat begann (Ticket 632)", () => {
  const woche = { art: "woche" as const, minuten: 60 };
  expect(zielErreichtBis(woche, { heute: 0, woche: 60 }, new Date(2027, 0, 1, 12))).toBe("2027-01-03");
});

test("zählt nur der Plan, ist an Tagen ohne Lerntermin nichts offen", async () => {
  await u.alsVerwaltung("UPDATE person SET ziel_wahl = 'plan'");
  expect(await stand()).toMatchObject({ zielErreichtBis: "9999-12-31" });
  await u.alsVerwaltung("UPDATE person SET ziel_wahl = NULL");
  expect(planErreichtBis({ offen: true, naechster: null })).toBeNull();
  expect(planErreichtBis({ offen: false, naechster: "2027-01-01" })).toBe("2026-12-31");
});
