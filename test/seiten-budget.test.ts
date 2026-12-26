import { describe, expect, test } from "vitest";
import { seitenImBudget } from "../src/server/material-werkzeuge";

// "Seiten lesen" liefert so viele Seiten, wie in 24 000 Zeichen passen, mindestens eine (Ticket 411).
// Eine einzelne Seite über dem Budget lässt sich nicht über ein hochgeladenes PDF bauen, denn das Einlesen
// kürzt eine Seite auf höchstens etwa 3 600 Zeichen. Darum prüft dieser Test die Wahl der Seiten selbst.
describe("Seiten im Zeichenbudget", () => {
  test("eine einzelne Seite über dem Budget kommt ganz zurück", () => {
    expect(seitenImBudget([30_000, 100])).toBe(1);
  });

  test("Seiten kommen, solange ihre Summe ins Budget passt", () => {
    expect(seitenImBudget([8_000, 8_000, 8_000, 1])).toBe(3);
    expect(seitenImBudget([8_000, 8_000, 8_000 + 1])).toBe(2);
  });

  test("ohne Seiten gibt es nichts zu lesen", () => {
    expect(seitenImBudget([])).toBe(0);
  });
});
