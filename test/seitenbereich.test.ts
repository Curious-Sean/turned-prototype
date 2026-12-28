import { describe, expect, test } from "vitest";
import { dateiseite, lageAus, originalseite, seitenAlsText, seitenAngabe, seitenLesen } from "../src/shared/seitenbereich";

// Tickets 66 und 629: einzelne Seiten eines PDFs wählen. Siehe 02-datenmodell.md, "Dokumente in einer Session".

describe("Feld Seiten lesen", () => {
  test.each([
    ["", []],
    ["1-3, 7, 12", [1, 2, 3, 7, 12]],
    ["7; 2–3, 3, ", [2, 3, 7]],
    ["38-", [38, 39, 40]],
    ["-2", [1, 2]],
  ])("%j", (text, seiten) => {
    expect(seitenLesen(text, 40)).toEqual(seiten);
  });

  test.each(["0", "41", "39-41", "5-3", "2.5", "a", "-", "1 2"])("%j ist abgelehnt", (text) => {
    expect(seitenLesen(text, 40)).toBeNull();
  });

  test("die Vorschau schreibt die Auswahl so, wie das Feld sie liest", () => {
    expect(seitenAlsText([1, 2, 3, 7, 12, 13])).toBe("1-3, 7, 12-13");
  });
});

describe("Seiten zwischen Original und Datei umrechnen", () => {
  test("ohne Lücke genügt die erste Seite", () => {
    expect(lageAus([22, 23, 24])).toEqual({ ersteSeite: 22, originalseiten: null });
    const d = { ersteSeite: 22, seitenzahl: 3 };
    expect(originalseite(d, 2)).toBe(23);
    expect([21, 22, 24, 25].map((s) => dateiseite(d, s))).toEqual([null, 1, 3, null]);
  });

  test("mit Lücken zählt die Liste", () => {
    const d = { ...lageAus([3, 7, 8]), seitenzahl: 3 };
    expect([1, 2, 3].map((s) => originalseite(d, s))).toEqual([3, 7, 8]);
    expect([3, 4, 7, 8, 9].map((s) => dateiseite(d, s))).toEqual([1, null, 2, 3, null]);
  });
});

describe("Seitenangabe für Turny", () => {
  test("ein ganzes Dokument nennt nur die Seitenzahl, ein Ausschnitt dazu die Seiten im Original", () => {
    expect(seitenAngabe({ seitenzahl: 16, ersteSeite: 1 })).toBe("16 Seiten");
    expect(seitenAngabe({ seitenzahl: 16, ersteSeite: 22 })).toBe("16 Seiten, S. 22 bis 37");
    expect(seitenAngabe({ seitenzahl: 4, ersteSeite: 1, originalseiten: [1, 2, 3, 7] })).toBe("4 Seiten, S. 1 bis 3, 7");
  });
});
