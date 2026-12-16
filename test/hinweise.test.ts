import { describe, expect, test } from "vitest";
import { fehlvorstellungZuerst, weiterNachBewertung, type Glied } from "../src/server/hinweise";
import type { HinweisKategorie, Urteil } from "../src/shared/schemas";

// Hinweise und Free-Recall-Schleife, Ticket 17. Siehe 03-lernablauf.md, "Ablauf pro Schritt", Nr. 4, und "Hinweise".
// Eine Kette ist die Lernzielfrage mit ihren Schleifen, jedes Glied mit den Hinweisen, die die Person vor ihrer Antwort
// bekam, und den Urteilen pro Punkt.

/** Ein Glied mit den Punkten A und B. */
function glied(ergebnis: Glied["ergebnis"], a: Urteil, b: Urteil, hinweise: HinweisKategorie[] = []): Glied {
  return { ergebnis, punkte: [{ wortlaut: "A", urteil: a }, { wortlaut: "B", urteil: b }], hinweise };
}

describe("Was nach einer bewerteten Antwort kommt", () => {
  test("richtig beendet die Kette", () => {
    expect(weiterNachBewertung([glied("richtig", "vorhanden", "vorhanden")])).toEqual({ art: "fertig" });
  });

  test("eine falsche Aussage verlangt einen Widerspruch, er ist auch der Ersatz, wenn Turny keine Kategorie nennt", () => {
    expect(weiterNachBewertung([glied("falsch", "falsch", "fehlt")])).toEqual({
      art: "schleife",
      widerspruch: true,
      ersatz: "widerspruch",
    });
  });

  test("eine Lücke ohne falsche Aussage verlangt keinen Widerspruch, gespiegelt wird nur, wenn schon etwas richtig war", () => {
    expect(weiterNachBewertung([glied("teilweise", "vorhanden", "fehlt")])).toEqual({
      art: "schleife",
      widerspruch: false,
      ersatz: "spiegeln",
    });
    expect(weiterNachBewertung([glied("falsch", "fehlt", "fehlt")])).toMatchObject({ ersatz: "eingrenzen" });
  });

  test("der Ersatz nimmt zuerst eine Kategorie, die in der Kette noch nicht kam", () => {
    expect(
      weiterNachBewertung([glied("falsch", "fehlt", "fehlt"), glied("falsch", "fehlt", "fehlt", ["eingrenzen"])]),
    ).toMatchObject({ art: "schleife", ersatz: "anker" });
  });

  test("S2: zwei Turns mit je einem Hinweis hintereinander ohne Fortschritt führen zum zweiten Ausgang", () => {
    const kette = [glied("falsch", "falsch", "fehlt"), glied("falsch", "falsch", "fehlt", ["widerspruch"])];
    expect(weiterNachBewertung(kette)).toMatchObject({ art: "schleife" });
    expect(weiterNachBewertung([...kette, glied("falsch", "fehlt", "fehlt", ["eingrenzen"])])).toEqual({
      art: "zweiter_ausgang",
    });
  });

  // Ticket 121, 03-lernablauf.md, "Weiterleitung": Nur ein eigener Versuch zählt als Turn ohne Fortschritt. "Weiss
  // nicht" und die Bitte um die Lösung ohne Versuch zählen nicht.
  test("ein Turn ohne eigenen Versuch zählt nicht zu den Turns ohne Fortschritt", () => {
    const ohneVersuch = { ...glied("falsch", "fehlt", "fehlt", ["eingrenzen"]), eigenerVersuch: false };
    const mitVersuch = glied("falsch", "fehlt", "fehlt", ["anker"]);
    expect(weiterNachBewertung([glied("falsch", "fehlt", "fehlt"), ohneVersuch, ohneVersuch, ohneVersuch])).toMatchObject({ art: "schleife" });
    expect(weiterNachBewertung([glied("falsch", "fehlt", "fehlt"), mitVersuch, ohneVersuch, mitVersuch])).toEqual({ art: "zweiter_ausgang" });
  });

  test("Fortschritt: ein Punkt, der vorher fehlte oder falsch war, ist jetzt vorhanden, und setzt die Zählung zurück", () => {
    expect(
      weiterNachBewertung([
        glied("falsch", "fehlt", "fehlt"),
        glied("falsch", "fehlt", "fehlt", ["eingrenzen"]),
        glied("teilweise", "vorhanden", "fehlt", ["vergleich"]),
        glied("teilweise", "vorhanden", "fehlt", ["spiegeln"]),
      ]),
    ).toMatchObject({ art: "schleife" });
  });

  test("ein Punkt, der schon vorher vorhanden war, ist kein Fortschritt", () => {
    expect(
      weiterNachBewertung([
        glied("teilweise", "vorhanden", "fehlt"),
        glied("teilweise", "vorhanden", "fehlt", ["spiegeln"]),
        glied("teilweise", "vorhanden", "falsch", ["anker"]),
      ]),
    ).toEqual({ art: "zweiter_ausgang" });
  });

  test("Ticket 89: war die Frage zu eng, wird sie neu gestellt, auch wenn alles Gefragte richtig war", () => {
    expect(weiterNachBewertung([{ ...glied("richtig", "vorhanden", "fehlt"), zuEng: true }])).toEqual({ art: "zu_eng" });
  });

  test("Ticket 20: urteilt Jev über den Fortschritt, gilt sein Urteil statt der Urteile pro Punkt", () => {
    const ohneNeuenPunkt = [glied("falsch", "fehlt", "fehlt"), glied("falsch", "fehlt", "fehlt", ["eingrenzen"])];
    // Jev sieht Fortschritt, wo die Punkte keinen zeigen: kein zweiter Ausgang.
    expect(
      weiterNachBewertung([...ohneNeuenPunkt, { ...glied("falsch", "fehlt", "fehlt", ["anker"]), fortschritt: true }]),
    ).toMatchObject({ art: "schleife" });
    // Jev sieht keinen Fortschritt, wo ein Punkt neu vorhanden ist: zweiter Ausgang.
    expect(
      weiterNachBewertung([
        glied("falsch", "fehlt", "fehlt"),
        { ...glied("teilweise", "vorhanden", "fehlt", ["eingrenzen"]), fortschritt: false },
        { ...glied("teilweise", "vorhanden", "fehlt", ["spiegeln"]), fortschritt: false },
      ]),
    ).toEqual({ art: "zweiter_ausgang" });
  });

  test("ein Turn ohne Hinweis zählt nicht mit", () => {
    expect(
      weiterNachBewertung([glied("falsch", "fehlt", "fehlt"), glied("falsch", "fehlt", "fehlt", ["eingrenzen"])]),
    ).toMatchObject({ art: "schleife" });
  });
});

// 03-lernablauf.md, "Ablauf einer Session", Nr. 1: Schritte mit Lernzielen, die als Fehlvorstellung markiert sind,
// kommen zuerst. Ihre Voraussetzungen gehen mit nach vorn, damit jeder Schritt nur auf frühere aufbaut.
describe("Plan: Fehlvorstellungen zuerst", () => {
  const plan = [
    { name: "A", lernziele: ["L1"], voraussetzungen: [] },
    { name: "B", lernziele: ["L2"], voraussetzungen: [] },
    { name: "C", lernziele: ["L3"], voraussetzungen: [2] },
    { name: "D", lernziele: ["L4"], voraussetzungen: [1, 3] },
  ];

  test("ohne Fehlvorstellung bleibt der Plan, wie Turny ihn ordnete", () => {
    expect(fehlvorstellungZuerst(plan, new Set())).toEqual(plan);
  });

  test("der Schritt mit Fehlvorstellung rückt nach vorn, seine Voraussetzung direkt davor, die Nummern folgen", () => {
    expect(fehlvorstellungZuerst(plan, new Set(["L3"]))).toEqual([
      { name: "B", lernziele: ["L2"], voraussetzungen: [] },
      { name: "C", lernziele: ["L3"], voraussetzungen: [1] },
      { name: "A", lernziele: ["L1"], voraussetzungen: [] },
      { name: "D", lernziele: ["L4"], voraussetzungen: [2, 3] },
    ]);
  });

  test("mehrere markierte Schritte behalten ihre Reihenfolge untereinander", () => {
    expect(fehlvorstellungZuerst(plan, new Set(["L4", "L2"])).map((s) => s.name)).toEqual(["B", "A", "C", "D"]);
  });
});
