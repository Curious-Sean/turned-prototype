import { describe, expect, test } from "vitest";
import { bereichPruefen, seitenAngabe } from "../src/shared/seitenbereich";

// Ticket 66: Seitenbereich eines PDFs vor dem Upload prüfen. Siehe 02-datenmodell.md, "Dokumente in einer Session".

describe("Seitenbereich prüfen", () => {
  test("beide Felder leer heisst das ganze PDF", () => {
    expect(bereichPruefen({ von: "", bis: "" }, 40)).toEqual({ ok: true, bereich: null });
  });

  test("ein Bereich im PDF gilt, mit der ersten und letzten Seite im Original", () => {
    expect(bereichPruefen({ von: "22", bis: "37" }, 40)).toEqual({ ok: true, bereich: { von: 22, bis: 37 } });
  });

  test("ein leeres Feld heisst vom Anfang oder bis zum Ende", () => {
    expect(bereichPruefen({ von: "", bis: "5" }, 40)).toEqual({ ok: true, bereich: { von: 1, bis: 5 } });
    expect(bereichPruefen({ von: "38", bis: "" }, 40)).toEqual({ ok: true, bereich: { von: 38, bis: 40 } });
  });

  test("ein Bereich über die letzte Seite hinaus oder vor Seite 1 ist abgelehnt", () => {
    expect(bereichPruefen({ von: "22", bis: "41" }, 40)).toEqual({ ok: false, grund: "ausserhalb" });
    expect(bereichPruefen({ von: "0", bis: "3" }, 40)).toEqual({ ok: false, grund: "ausserhalb" });
    expect(bereichPruefen({ von: "2.5", bis: "3" }, 40)).toEqual({ ok: false, grund: "ausserhalb" });
  });

  test("von grösser als bis ist abgelehnt", () => {
    expect(bereichPruefen({ von: "30", bis: "22" }, 40)).toEqual({ ok: false, grund: "verkehrt" });
  });
});

describe("Seitenangabe für Turny", () => {
  test("ein ganzes Dokument nennt nur die Seitenzahl, ein Seitenbereich dazu erste und letzte Seite im Original", () => {
    expect(seitenAngabe({ seitenzahl: 16, ersteSeite: 1 })).toBe("16 Seiten");
    expect(seitenAngabe({ seitenzahl: 16, ersteSeite: 22 })).toBe("16 Seiten, S. 22 bis 37");
  });
});
