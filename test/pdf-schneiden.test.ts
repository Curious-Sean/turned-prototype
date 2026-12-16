import { describe, expect, test } from "vitest";
import { eigeneBildseiten, pdfSchneiden, pdfSeitenzahl } from "../src/shared/pdf-schneiden";
import { BILDREGELN, einlesen, PDF } from "../src/server/dokumente/material";
import { pdfBauen } from "./pdf";

// Ticket 66: Der Browser schneidet den gewählten Seitenbereich aus dem PDF. Siehe 02-datenmodell.md, "Dokumente in
// einer Session". Läuft hier in Node, PDF.js ist dasselbe wie im Browser.

const ZEHN_SEITEN = pdfBauen(Array.from({ length: 10 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}`, "Text der Seite"] })));

describe("Seitenbereich aus dem PDF schneiden", () => {
  test("das neue PDF hat nur die gewählten Seiten, in ihrer Reihenfolge", async () => {
    const geschnitten = await pdfSchneiden(ZEHN_SEITEN, { von: 3, bis: 5 });
    expect(await pdfSeitenzahl(geschnitten)).toBe(3);
    const { seiten } = await einlesen("skript.pdf", geschnitten, PDF);
    expect(seiten.map((s) => s.text.split("\n")[0])).toEqual(["Kapitel 3", "Kapitel 4", "Kapitel 5"]);
  });

  test("eine einzelne Seite und die letzte Seite lassen sich schneiden", async () => {
    const geschnitten = await pdfSchneiden(ZEHN_SEITEN, { von: 10, bis: 10 });
    expect(await pdfSeitenzahl(geschnitten)).toBe(1);
  });

  test("Text und Bildlastigkeit der Seiten stimmen mit denen im ganzen PDF überein, mit den Seitenzahlen des Originals", async () => {
    // Ein Logo auf jeder Seite zählt nicht, ein eigenes Bild auf Seite 4 schon. Im geschnittenen PDF kehrt das Logo nur
    // auf 3 Seiten wieder, darum bestimmt der Browser die Seiten mit eigenem Bild am ganzen PDF.
    const ganz = pdfBauen(
      Array.from({ length: 8 }, (_, i) => ({ zeilen: [`Folie ${String(i + 1)}`, "Ärzte und Hüftgelenk"], bild: i === 3 ? true : ("gemeinsam" as const) })),
    );
    const bereich = { von: 3, bis: 5 };
    const geschnitten = await pdfSchneiden(ganz, bereich);
    const bildseiten = await eigeneBildseiten(ganz, bereich);
    expect(bildseiten).toEqual([4]);

    const imGanzen = (await einlesen("skript.pdf", ganz, PDF)).seiten.slice(2, 5);
    const imBereich = (await einlesen("skript.pdf", geschnitten, PDF, BILDREGELN, { ersteSeite: 3, bildseiten })).seiten;
    expect(imBereich).toEqual(imGanzen);
    expect(imBereich.map((s) => [s.nr, s.bildlastig])).toEqual([
      [3, false],
      [4, true],
      [5, false],
    ]);
  });

  test("das Inhaltsverzeichnis nennt die Seiten des Originals", async () => {
    const geschnitten = await pdfSchneiden(ZEHN_SEITEN, { von: 3, bis: 4 });
    const { inhaltsverzeichnis } = await einlesen("skript.pdf", geschnitten, PDF, BILDREGELN, { ersteSeite: 3, bildseiten: [] });
    expect(inhaltsverzeichnis.map((e) => [e.titel, e.seite])).toEqual([
      ["Kapitel 3", 3],
      ["Kapitel 4", 4],
    ]);
  });
});
