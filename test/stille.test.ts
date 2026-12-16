import { describe, expect, test } from "vitest";
import { naechsterStillschritt } from "../src/web/stille";

// Ticket 172: Nachfrage bei Stille (04-oberflaeche.md, "Heatmap"). Schreibt die Person 4 Minuten nichts, fragt Turny nach.
// Nach 3 Nachfragen ohne Reaktion pausiert die Session, 4 Minuten nach der dritten. Ist die Nachfrage aus, pausiert sie
// still nach 12 Minuten. `seit`: der letzte Anstoss, etwa die letzte Nachricht, in Millisekunden.

const MINUTE = 60_000;

describe("Nachfrage bei Stille", () => {
  test("4 Minuten nach dem letzten Anstoss fragt Turny nach, bis zur dritten Nachfrage", () => {
    expect(naechsterStillschritt({ seit: 0, nachfragen: 0, nachfrageAn: true })).toEqual({ art: "nachfrage", um: 4 * MINUTE });
    expect(naechsterStillschritt({ seit: 8 * MINUTE, nachfragen: 2, nachfrageAn: true })).toEqual({ art: "nachfrage", um: 12 * MINUTE });
  });

  test("4 Minuten nach der dritten Nachfrage ohne Reaktion pausiert die Session", () => {
    expect(naechsterStillschritt({ seit: 12 * MINUTE, nachfragen: 3, nachfrageAn: true })).toEqual({ art: "pause", um: 16 * MINUTE });
  });

  test("ist die Nachfrage aus, pausiert die Session still nach 12 Minuten", () => {
    expect(naechsterStillschritt({ seit: MINUTE, nachfragen: 0, nachfrageAn: false })).toEqual({ art: "pause", um: 13 * MINUTE });
  });
});
