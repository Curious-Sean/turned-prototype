import { describe, expect, test } from "vitest";
import { angepassteMinuten, lernzeitFaktor, minutenBisAllesSitzt, minutenText, sicherheitSaeulen } from "../src/web/themenstand";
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

// Ticket 341: Die Person passt die Zeit an. Sie sinkt danach im selben Verhältnis wie die Schätzung.
describe("Angepasste Zeit bis alles sitzt", () => {
  test("sinkt im Verhältnis der angepassten zur geschätzten Zeit, bis alles sitzt", () => {
    const faktor = lernzeitFaktor(90, 45);
    expect(angepassteMinuten(45, faktor)).toBe(90);
    expect(angepassteMinuten(15, faktor)).toBe(30);
    expect(angepassteMinuten(0, faktor)).toBe(0);
  });

  test("bleibt bei mindestens einer Minute, solange etwas offen ist", () => {
    expect(angepassteMinuten(6, lernzeitFaktor(1, 60))).toBe(1);
  });
});

// Ticket 431: der Faktor des Kontos wirkt auf jede geschätzte Zeit und zusammen mit der Anpassung je Thema.
describe("Zeitfaktor des Kontos", () => {
  test("ohne Anpassung des Themas ist die Zeit das Vielfache der Schätzung, mit Faktor 1 unverändert", () => {
    expect(angepassteMinuten(30, null, 1.5)).toBe(45);
    expect(angepassteMinuten(30, null, 0.5)).toBe(15);
    expect(angepassteMinuten(43, null, 1)).toBe(43);
    expect(angepassteMinuten(43, null)).toBe(43);
    expect(angepassteMinuten(0, null, 2)).toBe(0);
  });

  test("mit Anpassung des Themas wirken beide zusammen: die eingetragene Zahl wächst und sinkt mit dem Konto-Faktor", () => {
    // Die Person trägt bei Konto-Faktor 1 für 30 geschätzte Minuten 60 ein, der Themen-Faktor ist 2.
    const thema = lernzeitFaktor(60, 30);
    expect(angepassteMinuten(30, thema)).toBe(60);
    expect(angepassteMinuten(30, thema, 1.5)).toBe(90);
    expect(angepassteMinuten(30, thema, 0.5)).toBe(30);
  });

  test("trägt die Person bei Konto-Faktor 1,5 genau die Schätzung ein, braucht das Thema keine Anpassung", () => {
    expect(lernzeitFaktor(45, 30, 1.5)).toBeNull();
    const thema = lernzeitFaktor(90, 30, 1.5);
    expect(thema).toBe(2);
    expect(angepassteMinuten(30, thema, 1.5)).toBe(90);
  });

  test("bleibt bei mindestens einer Minute, solange etwas offen ist", () => {
    expect(angepassteMinuten(1, null, 0.5)).toBe(1);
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
