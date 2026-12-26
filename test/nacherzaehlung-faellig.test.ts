import { describe, expect, test } from "vitest";
import { nacherzaehlungWiederholt, stufeDerNacherzaehlung } from "../src/server/fsrs";

// Ticket 482, Entscheid 6 des Gründers: Eine Nacherzählung hat ein Fälligkeitsdatum nach FSRS. Lernzielgruppen richtig:
// alle ergibt Gut, mehr als die Hälfte Schwer, genau die Hälfte oder weniger Nochmal. Kleinster Abstand ein Tag.

const TAG = 24 * 60 * 60 * 1000;
const JETZT = new Date("2026-12-25T18:00:00Z");

describe("Stufe aus den Lernzielgruppen", () => {
  const gruppen = [["L1", "L2"], ["L3"], ["L4"], ["L5"]];

  test.each([
    ["alle", ["L1", "L2", "L3", "L4", "L5"], "gut"],
    ["mehr als die Hälfte", ["L1", "L2", "L3", "L4"], "schwer"],
    ["genau die Hälfte", ["L3", "L4"], "nochmal"],
    ["eine Gruppe mit nur einem richtigen von zwei Lernzielen zählt nicht", ["L1", "L3", "L4"], "nochmal"],
    ["keine", [], "nochmal"],
  ])("%s", (_name, richtig, stufe) => {
    expect(stufeDerNacherzaehlung(gruppen, richtig)).toBe(stufe);
  });

  test("eine Gruppe, deren Lernziele alle entfernt sind, zählt nicht mit", () => {
    expect(stufeDerNacherzaehlung([["L1"], []], ["L1"])).toBe("gut");
    expect(stufeDerNacherzaehlung([["L1"], []], [])).toBe("nochmal");
  });
});

describe("Nächstes Datum", () => {
  const abstand = (von: Date, bis: Date) => (bis.getTime() - von.getTime()) / TAG;

  test("auch nach Nochmal liegt mindestens ein Tag dazwischen, bei der ersten und bei jeder weiteren", () => {
    const erste = nacherzaehlungWiederholt(null, "nochmal", JETZT);
    const zweite = nacherzaehlungWiederholt(erste, "nochmal", new Date(JETZT.getTime() + TAG));

    expect(abstand(JETZT, erste.faellig)).toBe(1);
    expect(abstand(JETZT, zweite.faellig)).toBe(2);
  });

  test("Gut führt weiter als Schwer, und jedes Gut zum fälligen Zeitpunkt weiter als das vorige", () => {
    const schwer = nacherzaehlungWiederholt(null, "schwer", JETZT);
    const gut = nacherzaehlungWiederholt(null, "gut", JETZT);
    const nochmalsGut = nacherzaehlungWiederholt(gut, "gut", gut.faellig);

    expect(abstand(JETZT, schwer.faellig)).toBeGreaterThan(1);
    expect(abstand(JETZT, gut.faellig)).toBeGreaterThan(abstand(JETZT, schwer.faellig));
    expect(abstand(gut.faellig, nochmalsGut.faellig)).toBeGreaterThan(abstand(JETZT, gut.faellig));
  });
});
