import { describe, expect, test } from "vitest";
import { minutenBisAllesSitzt, minutenText, sicherheitSaeulen } from "../src/web/themenstand";
import type { Stand } from "../src/shared/schemas";

// Themenseite, Ticket 35: geschätzte Minuten bis alles sitzt. Werte wie im Mockup (Übersicht, Themenkarte): offen 15,
// falsch 12, gesagt 10, mit Hinweis 6 Minuten pro Lernziel, ohne Hilfe und selbst abgehakt 0.

const mit = (...staende: Stand[]) => staende.map((stand) => ({ stand }));

describe("Minuten bis alles sitzt", () => {
  test("zählt pro Lernziel nach seinem Stand", () => {
    expect(minutenBisAllesSitzt(mit("open", "wrong", "told", "hinted", "unaided", "selbst"))).toBe(43);
    expect(minutenBisAllesSitzt([])).toBe(0);
  });

  test("Text wie im Mockup: Minuten, ab einer Stunde Stunden und Minuten, nichts mehr offen als Haken", () => {
    expect(minutenText(45)).toBe("45 min");
    expect(minutenText(60)).toBe("1 h");
    expect(minutenText(93)).toBe("1 h 33 min");
    expect(minutenText(0)).toBe("✓");
  });
});

// Grafik "Sicherheit gegen Ergebnis" (03-lernablauf.md, entschieden vom Nutzer am 14.12.2026): sieben Säulen, eine pro
// Stufe der Sicherheit. Weniger als 5 Antworten: blass. Wie im Mockup gilt eine Abweichung ab 10 Prozentpunkten als
// über- oder unterschätzt.
describe("Sicherheit gegen Ergebnis", () => {
  test("sieben Säulen, auch für Stufen ohne Antworten", () => {
    const saeulen = sicherheitSaeulen([]);
    expect(saeulen.map((s) => s.sicherheit)).toEqual([0, 10, 30, 50, 70, 90, 100]);
    expect(saeulen.every((s) => s.anzahl === 0 && s.richtig === null && s.blass && s.urteil === null)).toBe(true);
  });

  test("Anteil richtig je Stufe, ab 10 Punkten unter der Sicherheit überschätzt, darüber unterschätzt", () => {
    const saeulen = sicherheitSaeulen([
      { sicherheit: 90, anzahl: 10, richtig: 7 },
      { sicherheit: 30, anzahl: 5, richtig: 3 },
      { sicherheit: 50, anzahl: 4, richtig: 2 },
      { sicherheit: 70, anzahl: 8, richtig: 5 },
    ]);
    const bei = (p: number) => saeulen.find((s) => s.sicherheit === p);
    expect(bei(90)).toMatchObject({ anzahl: 10, richtig: 70, blass: false, urteil: "ueberschaetzt" });
    expect(bei(30)).toMatchObject({ anzahl: 5, richtig: 60, blass: false, urteil: "unterschaetzt" });
    expect(bei(50)).toMatchObject({ anzahl: 4, richtig: 50, blass: true, urteil: "passt" });
    expect(bei(70)).toMatchObject({ richtig: 63, urteil: "passt" });
  });
});
