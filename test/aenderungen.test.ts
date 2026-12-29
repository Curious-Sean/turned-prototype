import { describe, expect, test, vi } from "vitest";
import { abhaengigkeiten, meldestelleErstellen, type Gegenstand } from "../src/web/aenderungen";

// Ticket 667: Wer etwas ändert, meldet es. Neu liest nur, wer davon abhängt.

describe("Meldestelle", () => {
  test("der Stand steigt nur für Abhängige, je Meldung einmal", () => {
    const m = meldestelleErstellen();
    m.melden("sessions", "themen");
    expect(m.stand(["sessions", "themen"])).toBe(1);
    expect(m.stand(["themen"])).toBe(1);
    expect(m.stand(["quellen"])).toBe(0);
  });

  test("ohne Angabe zählt jede Meldung, wie im Papierkorb", () => {
    const m = meldestelleErstellen();
    m.melden("quellen");
    m.melden("notizen");
    expect(m.stand([])).toBe(2);
  });

  test("wer abbestellt, hört nichts mehr", () => {
    const m = meldestelleErstellen();
    const hoerer = vi.fn();
    const abbestellen = m.abonnieren(hoerer);
    m.melden("karten");
    abbestellen();
    m.melden("karten");
    expect(hoerer).toHaveBeenCalledTimes(1);
  });
});

test.each<[Parameters<typeof abhaengigkeiten>[0], Gegenstand, boolean]>([
  ["sessions", "sessions", true],
  ["quellen", "quellen", true],
  ["quellen", "themen", true],
  ["lernziele", "karten", true],
  ["skizzen", "quellen", true],
  ["todos", "karten", false],
  ["karten", "tagebuch", false],
])("Inhalte, %s: liest bei einer Meldung zu %s neu: %s", (art, gemeldet, neu) => {
  const m = meldestelleErstellen();
  m.melden(gemeldet);
  expect(m.stand(abhaengigkeiten(art)) > 0).toBe(neu);
});
