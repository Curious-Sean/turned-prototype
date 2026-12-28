import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import arbeiter from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

// Lector nutzt den Legacy-Build von PDF.js, darum auch hier sein Worker.
GlobalWorkerOptions.workerSrc = arbeiter;

/**
 * Schriften, Zeichentabellen, Decoder und Farbprofile von PDF.js kommen von turned selbst (vite.config.ts),
 * nicht wie in Lectors Voreinstellung von jsDelivr. So erfährt kein fremder Server, wer welches PDF öffnet.
 */
export const PDFJS_DATEIEN = {
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
  wasmUrl: "/pdfjs/wasm/",
  iccUrl: "/pdfjs/iccs/",
};

/** Geöffnete PDFs nach Adresse: Mehrere eingebettete Seiten desselben PDFs laden die Datei nur einmal. */
const offen = new Map<string, Promise<PDFDocumentProxy>>();

/**
 * Ticket 106: zeichnet eine Seite des PDFs unter `adresse` in die Zeichenfläche, `breite` Pixel breit auf dem Schirm und
 * scharf bei hoher Pixeldichte. `seite` zählt ab 1 in der Datei. Wirft, wenn das PDF oder die Seite fehlt.
 * Ticket 398: `abbruch` bricht das Zeichnen ab und gibt die Zeichenfläche frei. PDF.js zeichnet nicht zweimal zugleich in
 * dieselbe Fläche, sonst wirft es. Nach dem Abbruch endet das Versprechen ohne Fehler.
 */
export async function seiteZeichnen(
  zeichenflaeche: HTMLCanvasElement,
  adresse: string,
  seite: number,
  breite: number,
  abbruch?: AbortSignal,
): Promise<void> {
  let pdf = offen.get(adresse);
  if (!pdf) {
    pdf = getDocument({ url: adresse, ...PDFJS_DATEIEN }).promise;
    offen.set(adresse, pdf);
    pdf.catch(() => offen.delete(adresse));
  }
  await seiteVonPdfZeichnen(zeichenflaeche, await pdf, seite, breite, abbruch);
}

/** Öffnet eine Datei der Person im Browser, ohne sie hochzuladen (Ticket 629). Wer sie öffnet, ruft danach `destroy`. */
export async function pdfAusDatei(datei: File): Promise<PDFDocumentProxy> {
  return getDocument({ data: new Uint8Array(await datei.arrayBuffer()), verbosity: 0, ...PDFJS_DATEIEN }).promise;
}

/** Wie `seiteZeichnen`, für ein schon geöffnetes PDF. */
export async function seiteVonPdfZeichnen(
  zeichenflaeche: HTMLCanvasElement,
  pdf: PDFDocumentProxy,
  seite: number,
  breite: number,
  abbruch?: AbortSignal,
): Promise<void> {
  const s = await pdf.getPage(seite);
  if (abbruch?.aborted) return;
  const ohneMass = s.getViewport({ scale: 1 });
  const dichte = window.devicePixelRatio || 1;
  const ansicht = s.getViewport({ scale: (breite / ohneMass.width) * dichte });
  zeichenflaeche.width = Math.floor(ansicht.width);
  zeichenflaeche.height = Math.floor(ansicht.height);
  zeichenflaeche.style.width = `${String(Math.floor(ansicht.width / dichte))}px`;
  zeichenflaeche.style.aspectRatio = `${String(ansicht.width)} / ${String(ansicht.height)}`;
  const auftrag = s.render({ canvas: zeichenflaeche, viewport: ansicht });
  const abbrechen = () => {
    auftrag.cancel();
  };
  abbruch?.addEventListener("abort", abbrechen);
  try {
    await auftrag.promise;
  } catch (fehler) {
    if (!abbruch?.aborted) throw fehler;
  } finally {
    abbruch?.removeEventListener("abort", abbrechen);
  }
}
