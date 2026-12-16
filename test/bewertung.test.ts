import { describe, expect, test } from "vitest";
import { bewertungFolgen } from "../src/server/bewertung";
import type { VersuchArt } from "../src/shared/schemas";

// Bewertung pro Punkt, Stand und XP, Ticket 16. Siehe 03-lernablauf.md, "Bewertung" und "XP", und GLOSSARY.md, "Stand".
// Die erwarteten Werte stehen dort in den Tabellen.

/** Eine Abfrage: Ohne Hinweis richtig heisst ohne Hilfe später. */
const SPAETER = { frageArt: "abfrage", erklaert: false } as const;

describe("Ergebnis aus den Urteilen pro Punkt", () => {
  test("alle Punkte vorhanden ist richtig", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["vorhanden", "vorhanden"], begruendungFalsch: false, sicherheit: 90, hinweise: 0 }).ergebnis).toBe(
      "richtig",
    );
  });

  test("kein Punkt vorhanden ist falsch", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["fehlt", "falsch"], begruendungFalsch: false, sicherheit: 90, hinweise: 0 }).ergebnis).toBe("falsch");
  });

  test("ein Teil vorhanden ist teilweise", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["vorhanden", "fehlt"], begruendungFalsch: false, sicherheit: 90, hinweise: 0 }).ergebnis).toBe(
      "teilweise",
    );
  });

  test("ein richtiges Ergebnis mit ganz falscher Begründung zählt als falsch, weil es geraten sein kann", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["vorhanden", "falsch"], begruendungFalsch: true, sicherheit: 90, hinweise: 0 }).ergebnis).toBe("falsch");
  });
});

describe("Kein Fortschritt in der Schleife, Ticket 89", () => {
  // Die Schleife fragt nur die offenen Punkte. Trifft die Antwort keinen davon und sagt nichts Falsches, ist das kein
  // Fortschritt, nicht falsch (Probelauf vom 11.12.2026, Turn 15).
  test("nach einem richtigen Teil bleibt es teilweise mit Hinweis, ohne Fehlvorstellung", () => {
    expect(
      bewertungFolgen({ ...SPAETER, urteile: ["fehlt", "fehlt"], begruendungFalsch: false, sicherheit: 70, hinweise: 1, schleife: { vorherVorhanden: true } }),
    ).toMatchObject({ ergebnis: "teilweise", stand: "hinted", xp: 5, keinFortschritt: true, fehlvorstellung: false });
  });

  test("ohne richtigen Teil davor bleibt der Stand, den die Kette schon hatte", () => {
    expect(
      bewertungFolgen({ ...SPAETER, urteile: ["fehlt"], begruendungFalsch: false, sicherheit: 10, hinweise: 1, schleife: { vorherVorhanden: false } }),
    ).toMatchObject({ ergebnis: "falsch", stand: "wrong", keinFortschritt: true });
  });

  test("eine falsche Aussage in der Schleife ist weiter falsch, kein Fortschritt heisst das nicht", () => {
    expect(
      bewertungFolgen({ ...SPAETER, urteile: ["falsch", "fehlt"], begruendungFalsch: false, sicherheit: 70, hinweise: 1, schleife: { vorherVorhanden: true } }),
    ).toMatchObject({ ergebnis: "falsch", stand: "wrong", keinFortschritt: false, fehlvorstellung: true });
  });

  test("die Antwort auf die Lernzielfrage ohne einen Punkt bleibt falsch", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["fehlt", "fehlt"], begruendungFalsch: false, sicherheit: null, hinweise: 0 })).toMatchObject({
      ergebnis: "falsch",
      keinFortschritt: false,
    });
  });
});

describe("Stand und XP nach dem Versuch", () => {
  test("richtig ohne Hinweis bei einem späteren Abruf: ohne Hilfe später, 10 XP", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["vorhanden"], begruendungFalsch: false, sicherheit: 90, hinweise: 0 })).toMatchObject({
      stand: "unaided",
      xp: 10,
    });
  });

  test("richtig nach Hinweisen: mit Hinweis, 6 minus 1 pro Hinweis, mindestens 2", () => {
    const nach = (hinweise: number) =>
      bewertungFolgen({ ...SPAETER, urteile: ["vorhanden"], begruendungFalsch: false, sicherheit: 90, hinweise });
    expect(nach(1)).toMatchObject({ stand: "hinted", xp: 5 });
    expect(nach(3)).toMatchObject({ stand: "hinted", xp: 3 });
    expect(nach(6)).toMatchObject({ stand: "hinted", xp: 2 });
  });

  test("teilweise: mit Hinweis wie im Mockup", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["vorhanden", "fehlt"], begruendungFalsch: false, sicherheit: 50, hinweise: 0 })).toMatchObject({
      stand: "hinted",
      xp: 6,
    });
  });

  test("falsch: Stand falsch, 1 XP", () => {
    expect(bewertungFolgen({ ...SPAETER, urteile: ["falsch"], begruendungFalsch: false, sicherheit: 70, hinweise: 0 })).toMatchObject({
      stand: "wrong",
      xp: 1,
    });
  });
});

describe("Fehlvorstellung und wackelig", () => {
  test("ein falscher Punkt bei Sicherheit über 50 % ist eine Fehlvorstellung", () => {
    const bei = (sicherheit: 50 | 70 | null) =>
      bewertungFolgen({ ...SPAETER, urteile: ["vorhanden", "falsch"], begruendungFalsch: false, sicherheit, hinweise: 0 }).fehlvorstellung;
    expect(bei(70)).toBe(true);
    expect(bei(50)).toBe(false);
    expect(bei(null)).toBe(false);
  });

  test("richtig bei Sicherheit 70 % oder weniger ist wackelig, bei 90 % oder Weiss nicht nicht", () => {
    const bei = (sicherheit: 70 | 90 | null) =>
      bewertungFolgen({ ...SPAETER, urteile: ["vorhanden"], begruendungFalsch: false, sicherheit, hinweise: 0 }).wackelig;
    expect(bei(70)).toBe(true);
    expect(bei(90)).toBe(false);
    expect(bei(null)).toBe(false);
  });
});

// Ticket 23: Multiple Choice. Die Option prüft der Code, den Denkweg beurteilt Turny pro Punkt (03-lernablauf.md,
// "Bewertung"). Die Punkte einer Multiple-Choice-Frage gelten dem Denkweg.
describe("Multiple Choice", () => {
  const mc = (optionRichtig: boolean, urteile: ("vorhanden" | "fehlt" | "falsch")[], sicherheit: 50 | 70 | 90 = 90) =>
    bewertungFolgen({ ...SPAETER, urteile, begruendungFalsch: false, sicherheit, hinweise: 0, optionRichtig });

  test("richtige Option mit richtigem Denkweg ist richtig", () => {
    expect(mc(true, ["vorhanden", "vorhanden"])).toMatchObject({ ergebnis: "richtig", stand: "unaided" });
  });

  test("richtige Option mit ganz falscher Begründung ist falsch", () => {
    expect(mc(true, ["falsch", "fehlt"]).ergebnis).toBe("falsch");
  });

  test("richtige Option mit teilweise richtiger Begründung ist teilweise", () => {
    expect(mc(true, ["vorhanden", "fehlt"]).ergebnis).toBe("teilweise");
  });

  test("eine falsche Option ist falsch, auch mit passendem Denkweg", () => {
    expect(mc(false, ["vorhanden", "vorhanden"])).toMatchObject({ ergebnis: "falsch", stand: "wrong", wackelig: false });
  });

  test("eine falsche Option bei Sicherheit über 50 % ist eine Fehlvorstellung im Ergebnis", () => {
    expect(mc(false, ["vorhanden"], 70).fehlvorstellung).toBe(true);
    expect(mc(false, ["vorhanden"], 50).fehlvorstellung).toBe(false);
  });
});

// Ticket 84: Die Art der Frage entscheidet, nicht die Zeit (03-lernablauf.md, "Ohne Hilfe sofort oder später").
describe("Ohne Hilfe sofort oder später", () => {
  const richtig = (frageArt: VersuchArt, erklaert: boolean, hinweise = 0) =>
    bewertungFolgen({ urteile: ["vorhanden"], begruendungFalsch: false, sicherheit: 90, hinweise, frageArt, erklaert });

  test("die Lernzielfrage nach Turnys Erklärung im Schritt ergibt ohne Hilfe sofort, 6 XP", () => {
    expect(richtig("lernzielfrage", true)).toMatchObject({ stand: "unaided_now", xp: 6 });
  });

  test("die Lernzielfrage ohne vorherige Erklärung ergibt ohne Hilfe später, 10 XP", () => {
    expect(richtig("lernzielfrage", false)).toMatchObject({ stand: "unaided", xp: 10 });
  });

  test("Probe, Abfrage, Zwischenfrage und Karteikarte ergeben ohne Hilfe später, auch nach einer Erklärung", () => {
    for (const art of ["probe", "abfrage", "zwischenfrage", "karteikarte"] as const) {
      expect(richtig(art, true)).toMatchObject({ stand: "unaided", xp: 10 });
    }
  });

  test("mit Hinweis bleibt es mit Hinweis, auch nach einer Erklärung", () => {
    expect(richtig("lernzielfrage", true, 1)).toMatchObject({ stand: "hinted", xp: 5 });
  });
});
