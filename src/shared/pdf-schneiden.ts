import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { BILDREGELN, bildBefehle, bilderDerSeite, eigeneBilder, type Bildregeln } from "./pdf-bilder";
import type { Seitenbereich } from "./seitenbereich";

// Ticket 66: Der Browser schneidet den gewählten Seitenbereich aus dem PDF, bevor er es hochlädt. Der Rest verlässt den
// Rechner nicht. PDF.js kopiert die Seiten mit `extractPages` in ein neues PDF, ohne zweite Bibliothek. Im Browser
// braucht PDF.js dafür seinen Worker, den die Oberfläche beim Laden einrichtet (Dokumentansicht.tsx).

/** Die Seitenzahl eines PDFs, null, wenn PDF.js die Datei nicht öffnen kann. */
export async function pdfSeitenzahl(daten: Uint8Array): Promise<number | null> {
  try {
    // PDF.js übernimmt den Puffer, darum eine Kopie.
    const pdf = await getDocument({ data: daten.slice(), verbosity: 0 }).promise;
    try {
      return pdf.numPages;
    } finally {
      await pdf.destroy();
    }
  } catch {
    return null;
  }
}

/**
 * Ein neues PDF mit den Seiten `bereich.von` bis `bereich.bis` aus `daten`, gezählt ab 1. Wirft, wenn PDF.js die Datei
 * nicht öffnen kann.
 */
export async function pdfSchneiden(daten: Uint8Array, bereich: Seitenbereich): Promise<Uint8Array> {
  const pdf = await getDocument({ data: daten.slice(), verbosity: 0 }).promise;
  try {
    return await pdf.extractPages([{ document: daten.slice(), includePages: [[bereich.von - 1, bereich.bis - 1]] }]);
  } finally {
    await pdf.destroy();
  }
}

/**
 * Die Seiten im Bereich, die ein eigenes Bild haben, gezählt im Original. Bestimmt nach denselben Regeln wie beim
 * Einlesen (`eigeneBilder`), aber am ganzen PDF: Ob ein Logo wiederkehrt, zeigen auch Seiten ausserhalb des Bereichs.
 * Dem Server geht nur diese Liste zu, nichts von den übrigen Seiten.
 */
export async function eigeneBildseiten(daten: Uint8Array, bereich: Seitenbereich, regeln: Bildregeln = BILDREGELN): Promise<number[]> {
  const bild = bildBefehle(OPS);
  // Ohne OffscreenCanvas legt PDF.js im Browser die Bildpunkte ab wie in Node, statt als ImageBitmap ohne Bildpunkte.
  const pdf = await getDocument({ data: daten.slice(), verbosity: 0, isOffscreenCanvasSupported: false }).promise;
  try {
    const bilderJeSeite = [];
    for (let nr = 1; nr <= pdf.numPages; nr++) {
      const seite = await pdf.getPage(nr);
      bilderJeSeite.push(await bilderDerSeite(nr, seite, await seite.getOperatorList(), bild));
      seite.cleanup();
    }
    return eigeneBilder(bilderJeSeite, regeln).flatMap((eigen, i) =>
      eigen && i + 1 >= bereich.von && i + 1 <= bereich.bis ? [i + 1] : [],
    );
  } finally {
    await pdf.destroy();
  }
}
