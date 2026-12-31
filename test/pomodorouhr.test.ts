import { expect, test } from "vitest";
import { abbrechen, lernblockAus, lernzeitMoeglich, losgehen, sekundeWeiter, sekundenSeit, sessionVerlassen, standVon, UHR_START, umschalten, type Uhr } from "../src/web/pomodorouhr";

const plan = { lernzeit: 30, lernblock: 10, pause: 5 };

/** Lässt die Uhr `sekunden` laufen. */
function laufen(uhr: Uhr, sekunden: number, strickt = true): Uhr {
  let u = uhr;
  for (let i = 0; i < sekunden; i++) u = sekundeWeiter(u, plan, strickt);
  return u;
}
const los = losgehen(UHR_START, plan);

test("die Lernzeit wechselt zwischen Lernblock und Pause und hält am Ende an", () => {
  expect(standVon(los, plan)).toMatchObject({ phase: "lernen", rest: 600, um: false });
  expect(standVon(laufen(los, 600), plan)).toMatchObject({ phase: "pause", rest: 300 });
  expect(standVon(laufen(los, 900), plan)).toMatchObject({ phase: "lernen", rest: 600 });
  const ende = laufen(los, 1800);
  expect(standVon(ende, plan)).toMatchObject({ rest: 0, um: true });
  expect(ende.laeuft).toBe(false);
  expect(umschalten(ende, plan)).toMatchObject({ vergangen: 0, laeuft: true });
});

test("ausserhalb der Session läuft die Pause zu Ende, danach steht die Uhr (Ticket 547)", () => {
  expect(sessionVerlassen(laufen(los, 60), plan).laeuft).toBe(false);
  let u = sessionVerlassen(laufen(los, 600), plan);
  expect(u).toMatchObject({ laeuft: true, pausenVorbei: 0 });
  for (let i = 0; i < 300; i++) u = sekundeWeiter(u, plan, false, false);
  expect(u).toMatchObject({ laeuft: false, pausenVorbei: 1 });
  expect(standVon(u, plan)).toMatchObject({ phase: "lernen", rest: 600 });
});

test("das Strickstück ist mit dem Lernblock fertig, ohne Stricken zählt keines", () => {
  const fertig = laufen(los, 600);
  expect(fertig).toMatchObject({ stueck: null, fertige: 1 });
  expect(laufen(los, 600, false).fertige).toBe(0);
});

test("ein Abbruch kostet das Stück erst nach der Schonfrist, bei tiefer Batterie nur mit neuer Restzeit", () => {
  const inFrist = laufen(los, 9);
  expect(abbrechen(inFrist, plan, false)).toBe(inFrist);
  expect(abbrechen(inFrist, plan, true).stueck).toBeNull();
  const danach = laufen(los, 10);
  expect(abbrechen(danach, plan, false).stueck).toBeNull();
  const tief = { ...danach, energie: 20 };
  expect(abbrechen(tief, plan, false)).toBe(tief);
  expect(abbrechen(tief, plan, true).stueck).toBeNull();
});

test("Turny rät einmal zur Pause und erst nach dem Aufladen über 40 % wieder", () => {
  const tief = laufen({ ...los, energie: 25 }, 1);
  expect(tief.tief).toBe(true);
  expect(laufen({ ...tief, vergangen: 600, energie: 39 }, 1).tief).toBe(true);
  expect(laufen({ ...tief, vergangen: 600, energie: 39.99 }, 1).tief).toBe(false);
});

test("Eingaben ausserhalb der Grenzen gelten nicht", () => {
  expect(lernblockAus("25:00")).toBe(25);
  expect(lernblockAus("5")).toBe(5);
  expect(lernblockAus("4")).toBeNull();
  expect(lernblockAus("121")).toBeNull();
  expect(lernblockAus("zehn")).toBeNull();
  // Nach 20 Minuten lässt sich die Lernzeit nicht unter 30 Minuten stellen.
  expect(lernzeitMoeglich({ ...los, vergangen: 1200 }, 15)).toBe(30);
  expect(lernzeitMoeglich(los, 999)).toBe(240);
});

test("die Uhr holt einen gebremsten Tab nach, einen schlafenden Computer nicht (Ticket 470)", () => {
  expect(sekundenSeit(0, 1003)).toBe(1);
  expect(sekundenSeit(0, 996)).toBe(1);
  expect(sekundenSeit(0, 60_000)).toBe(60);
  expect(sekundenSeit(0, 3_600_000)).toBe(1);
});

test("endet der Plan mit einer Pause oder einem Teil davon, endet die Lernzeit mit dem letzten Lernblock (Ticket 730)", () => {
  // Beispiel des Nutzers: 1 h 30 mit 25 Minuten Lernen und 5 Minuten Pause ergibt 25, 5, 25, 5, 25 und Schluss nach 1 h 25.
  const neunzig = { lernzeit: 90, lernblock: 25, pause: 5 };
  const stand = standVon(los, neunzig);
  expect(stand.abschnitte.map((a) => a.laenge / 60)).toEqual([25, 5, 25, 5, 25]);
  expect(stand.ende).toBe(85 * 60);
  expect(standVon({ ...los, vergangen: 85 * 60 }, neunzig)).toMatchObject({ um: true, rest: 0 });
  // 60 Minuten mit 27 und 5 enden mit einer angefangenen Pause von 1 Minute, die wegfällt.
  expect(standVon(los, { lernzeit: 60, lernblock: 27, pause: 5 }).ende).toBe(59 * 60);
  // Ticket 731: Ein Rest unter 5 Minuten nach der letzten Pause fällt samt der Pause weg. 45 mit 40 und 4 ergibt 40 statt 40, 4, 1.
  const kurz = standVon(los, { lernzeit: 45, lernblock: 40, pause: 4 });
  expect(kurz.abschnitte.map((a) => a.laenge / 60)).toEqual([40]);
  expect(kurz.ende).toBe(40 * 60);
  // Ein Rest von genau 5 Minuten bleibt: 50 mit 40 und 5 ergibt 40, 5, 5.
  expect(standVon(los, { lernzeit: 50, lernblock: 40, pause: 5 }).abschnitte.map((a) => a.laenge / 60)).toEqual([40, 5, 5]);
});
