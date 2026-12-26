import { LiteParse } from "@llamaindex/liteparse";

// Schritt 1 der Pipeline zum Einlesen (01-architektur.md, Ticket 259): LiteParse liest lokal die Textschicht und meldet
// Seiten mit gezeichnetem, verstümmeltem oder fehlendem Text. Kein Aufruf ins Netz.

/**
 * Gründe von LiteParse, die nicht zählen: Auf Folien trafen sie jede Seite, der Kopfbanner zählt als eingebettetes
 * Bild (Ticket 259). Eigene Bilder meldet das Skript `eigeneBilder`.
 */
const OHNE = new Set(["embedded-images", "sparse-text"]);

let parser: LiteParse | null = null;

/**
 * Die zählenden Gründe von LiteParse für jede Seite des PDFs, Index 0 ist Seite 1. Nur `reasons` aus `isComplex`, die
 * Gründe des Layouts (Spalten, Tabellen) zählen nicht. Scheitert LiteParse, gibt sie null zurück und wirft nicht: Dann
 * gilt nur das Skript, das Einlesen läuft weiter.
 */
export async function liteparseGruende(daten: Uint8Array): Promise<string[][] | null> {
  try {
    parser ??= new LiteParse({ quiet: true });
    // LiteParse übernimmt den Puffer womöglich, darum eine Kopie wie bei PDF.js.
    const seiten = await parser.isComplex(daten.slice());
    const gruende: string[][] = [];
    for (const s of seiten) gruende[s.pageNumber - 1] = s.reasons.filter((g) => !OHNE.has(g));
    return gruende;
  } catch (fehler) {
    console.error("LiteParse gescheitert, es gilt nur das Skript:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
}
