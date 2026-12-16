import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { einlesen, PDF, type Bildregeln } from "../src/server/dokumente/material";
import { pdfBauen } from "./pdf";

// Ticket 69: Das Skript markiert beim Einlesen jede Seite mit eigenem Bild, unabhängig von der Textmenge. Bilder, die
// auf mindestens 5 Seiten wiederkehren oder kleiner als 280 × 280 Pixel sind, zählen nicht als eigenes Bild.

/** Welche Seiten als Seite mit eigenem Bild markiert sind, als Nummern. */
async function markiert(daten: Uint8Array, regeln?: Bildregeln): Promise<number[]> {
  const { seiten } = await einlesen("folien.pdf", daten, PDF, regeln);
  return seiten.filter((s) => s.bildlastig).map((s) => s.nr);
}

const VIEL = Array.from({ length: 20 }, (_, i) => `Zeile ${String(i)} mit ausreichend viel erklärendem Text`);

describe("Seite mit eigenem Bild", () => {
  test("auch mit viel Text geht eine Seite mit eigenem Bild ans Modell", async () => {
    expect(await markiert(pdfBauen([{ zeilen: VIEL, bild: true }, { zeilen: VIEL }]))).toEqual([1]);
  });

  test("ein Bild unter 280 × 280 Pixeln zählt nicht", async () => {
    expect(await markiert(pdfBauen([{ zeilen: ["Symbol"], bild: "klein" }, { zeilen: ["Foto"], bild: true }]))).toEqual([2]);
  });

  test("ein Bild auf 5 Seiten zählt nicht, auf 4 Seiten schon", async () => {
    const logo = (n: number) => Array.from({ length: n }, () => ({ zeilen: ["Folie"], bild: "gemeinsam" as const }));

    expect(await markiert(pdfBauen(logo(5)))).toEqual([]);
    expect(await markiert(pdfBauen(logo(4)))).toEqual([1, 2, 3, 4]);
  });

  test("Seitenzahl und Pixelgrenze lassen sich einstellen", async () => {
    const daten = pdfBauen([
      { zeilen: ["a"], bild: "gemeinsam" },
      { zeilen: ["b"], bild: "gemeinsam" },
      { zeilen: ["c"], bild: "klein" },
    ]);

    expect(await markiert(daten, { wiederkehrendAbSeiten: 2, mindestPixel: 50 })).toEqual([3]);
  });
});

/** Echte Folien aus dem Testsatz von Ticket 69. Sie gehören nicht ins Repo, darum läuft der Test nur, wo sie liegen. */
const ORL06 = "/workspace/turned/prototyp/turned-v1/work/ORL06, Rhinologische Notfälle.pdf";

describe.skipIf(!existsSync(ORL06))("ORL06", () => {
  test("Kopf- und Fussbanner zählen nicht als eigenes Bild", async () => {
    const seiten = await markiert(new Uint8Array(readFileSync(ORL06)));

    // S. 3 bis 5 haben nur die Banner, S. 33 dazu ein Foto (testsatz-bildseiten.md, P2).
    expect(seiten).not.toContain(3);
    expect(seiten).not.toContain(4);
    expect(seiten).not.toContain(5);
    expect(seiten).toContain(33);
  });
});
