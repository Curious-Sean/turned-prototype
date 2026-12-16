import { describe, expect, test } from "vitest";
import { auswerten, bewertungsaufrufe, urteileVergleichen } from "../src/server/entscheider-eval";

// Eval des Entscheiders, Ticket 20. Siehe 06-offene-punkte.md, "Einstellen des Entscheiders": eine Messung der
// Klasse M an gesammelten Eingaben. Der Code zählt pro Entscheidung, wie oft Jev, das Lehrmodell und beide zusammen
// hinter einer Schwelle die vermerkte Klasse treffen.

describe("Auswertung der Eval", () => {
  test("zählt Treffer von Jev und Lehrmodell und, je Schwelle, wie oft Jev entscheidet und wie gut beide zusammen sind", () => {
    const punkte = [
      { erwartet: "x", jev: { wahl: "x", wahrscheinlichkeit: 0.95 }, lehrmodell: "x" },
      { erwartet: "y", jev: { wahl: "x", wahrscheinlichkeit: 0.6 }, lehrmodell: "y" },
      { erwartet: "z", jev: { wahl: "z", wahrscheinlichkeit: 0.8 }, lehrmodell: "w" },
      // Jev fiel aus: Es entscheidet das Lehrmodell.
      { erwartet: "x", jev: null, lehrmodell: "x" },
    ];

    expect(auswerten(punkte, [0.7, 0.9])).toEqual({
      faelle: 4,
      jevRichtig: 2,
      lehrmodellRichtig: 3,
      schwellen: [
        { schwelle: 0.7, jevEntscheidet: 2, jevRichtigDarueber: 2, zusammenRichtig: 4 },
        { schwelle: 0.9, jevEntscheidet: 1, jevRichtigDarueber: 1, zusammenRichtig: 3 },
      ],
    });
  });

  test("ein Ausfall des Lehrmodells zählt als Fehler", () => {
    expect(auswerten([{ erwartet: "x", jev: { wahl: "x", wahrscheinlichkeit: 0.5 }, lehrmodell: null }], [0.9])).toMatchObject({
      lehrmodellRichtig: 0,
      schwellen: [{ zusammenRichtig: 0 }],
    });
  });
});

// Ticket 91: Urteile pro Bewertungspunkt. Neben den Treffern zählt die Eval, wer milder urteilt, denn die Milde des
// Lehrmodells ist der Grund für den Wechsel zu Jev (ADR 0002, Ergänzung vom 12.12.2026). Bei "Jev zuerst" (Ergänzung
// vom 15.12.2026) braucht jedes sichere "falsch" von Jev den kurzen Aufruf für Aussage und Ursache.
describe("Vergleich der Urteile pro Punkt", () => {
  test("zählt, wer milder urteilt, und wie oft über der Schwelle der kurze Aufruf nötig wäre", () => {
    const punkte = [
      // Lehrmodell milder: vorhanden gegen fehlt, fehlt gegen falsch.
      { erwartet: "fehlt", jev: { wahl: "fehlt", wahrscheinlichkeit: 0.95 }, lehrmodell: "vorhanden" },
      { erwartet: "falsch", jev: { wahl: "falsch", wahrscheinlichkeit: 0.92 }, lehrmodell: "fehlt" },
      // Jev milder.
      { erwartet: "falsch", jev: { wahl: "vorhanden", wahrscheinlichkeit: 0.8 }, lehrmodell: "falsch" },
      // Gleich, und "nicht gefragt" steht auf derselben Stufe wie "fehlt".
      { erwartet: "nicht_gefragt", jev: { wahl: "nicht_gefragt", wahrscheinlichkeit: 0.9 }, lehrmodell: "fehlt" },
      // Beide sagen sicher falsch: Jev schreibt keinen Text, also braucht es den kurzen Aufruf trotzdem.
      { erwartet: "falsch", jev: { wahl: "falsch", wahrscheinlichkeit: 0.9 }, lehrmodell: "falsch" },
      // Jev sagt falsch unter der Schwelle: kein kurzer Aufruf. Ausfälle zählen nicht.
      { erwartet: "falsch", jev: { wahl: "falsch", wahrscheinlichkeit: 0.5 }, lehrmodell: "vorhanden" },
      { erwartet: "fehlt", jev: null, lehrmodell: "fehlt" },
    ];

    expect(urteileVergleichen(punkte, 0.7)).toEqual({ lehrmodellMilder: 3, jevMilder: 1, kurzeAufrufe: 2 });
  });

  test("zählt die Antworten, zu denen das Lehrmodell den Aufruf Bewertung bekäme", () => {
    // Pro Antwort Jevs Wahrscheinlichkeit für jeden Punkt und die Begründung, null bei Ausfall.
    const antworten = [
      [0.95, 0.91, 0.97],
      [0.95, 0.6, 0.97],
      [0.95, 0.95, 0.8],
      [null, null, null],
    ];

    expect(bewertungsaufrufe(antworten, 0.9)).toBe(3);
    expect(bewertungsaufrufe(antworten, 0.5)).toBe(1);
  });
});
