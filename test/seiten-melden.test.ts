import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { einlesen, PDF } from "../src/server/dokumente/material";
import { pdfBauen } from "./pdf";

// Ticket 342, Schritt 1 der Pipeline zum Einlesen (01-architektur.md): Eine Seite ist gemeldet, wenn LiteParse sie als
// komplex einstuft oder das Skript ein eigenes Bild findet. "embedded-images" und "sparse-text" zählen nicht.

const ausfall = vi.hoisted(() => ({ an: false }));
vi.mock("@llamaindex/liteparse", async (original) => {
  const echt = await original<typeof import("@llamaindex/liteparse")>();
  class LiteParse extends echt.LiteParse {
    override isComplex(eingabe: Parameters<import("@llamaindex/liteparse").LiteParse["isComplex"]>[0]) {
      return ausfall.an ? Promise.reject(new Error("LiteParse kaputt")) : super.isComplex(eingabe);
    }
  }
  return { ...echt, LiteParse };
});
afterEach(() => {
  ausfall.an = false;
});

/** Die Meldegründe jeder Seite, nach Seitennummer. */
async function gruende(daten: Uint8Array): Promise<Record<number, string[]>> {
  const { seiten } = await einlesen("folien.pdf", daten, PDF);
  return Object.fromEntries(seiten.map((s) => [s.nr, s.meldegruende]));
}

const VIEL = Array.from({ length: 20 }, (_, i) => `Zeile ${String(i)} mit ausreichend viel erklärendem Text`);

describe("Seiten melden", () => {
  test("LiteParse und Skript melden je ihre Seiten, embedded-images zählt nicht", async () => {
    const daten = pdfBauen([{ zeilen: VIEL }, { zeilen: [] }, { zeilen: VIEL, bild: true }]);

    expect(await gruende(daten)).toEqual({ 1: [], 2: ["no-text"], 3: ["eigenes-bild"] });
  });

  test("scheitert LiteParse, gilt nur das Skript", async () => {
    ausfall.an = true;
    const daten = pdfBauen([{ zeilen: [] }, { zeilen: VIEL, bild: true }]);

    expect(await gruende(daten)).toEqual({ 1: [], 2: ["eigenes-bild"] });
  });
});

/** Testsatz der Leser aus Ticket 259, 11 Seiten mit Text im Bild. Gehört nicht ins Repo, darum nur, wo er liegt. */
const TESTSATZ = "/workspace/turned/prototyp/turned-v1/work/testsatz-leser.pdf";

describe.skipIf(!existsSync(TESTSATZ))("Testsatz der Leser", () => {
  test("alle 11 Seiten gemeldet, S. 1 bis 3 und 10 auch von LiteParse", async () => {
    const g = await gruende(new Uint8Array(readFileSync(TESTSATZ)));

    expect(Object.keys(g)).toHaveLength(11);
    expect(Object.values(g).every((x) => x.length > 0)).toBe(true);
    expect(g[1]).toContain("scanned");
    expect(g[10]).toContain("no-text");
  });
});
