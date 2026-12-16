import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { SkizzeSzene } from "../shared/schemas";

/**
 * Längste Kante des Seitenbilds in Pixeln. Doppelt so gross wie das PNG, das an Turny geht (LAENGSTE_KANTE), damit
 * Schrift beim Hineinzoomen in der Zeichenfläche lesbar bleibt. Startwert ohne Evidenz.
 */
const SEITE_LAENGSTE_KANTE = 3136;

/** JPEG-Qualität des Seitenbilds. Hält die Szene klein, die Seite und alle Zeichnung liegen in einer Zeile. Startwert ohne Evidenz. */
const JPEG_QUALITAET = 0.85;

/**
 * Ticket 105: rendert eine Seite des PDFs im Browser mit pdf.js zu einem Bild. Weisser Grund, damit eine Seite ohne
 * eigene Hintergrundfarbe im Bild nicht durchsichtig ist. Kein Bildschirmfoto: Die Grösse hängt nicht vom Zoom ab.
 */
export async function seiteAlsBild(seite: PDFPageProxy): Promise<{ dataURL: string; breite: number; hoehe: number }> {
  const natuerlich = seite.getViewport({ scale: 1 });
  const massstab = SEITE_LAENGSTE_KANTE / Math.max(natuerlich.width, natuerlich.height);
  const viewport = seite.getViewport({ scale: massstab });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await seite.render({ canvas, viewport, background: "#ffffff" }).promise;
  return { dataURL: canvas.toDataURL("image/jpeg", JPEG_QUALITAET), breite: canvas.width, hoehe: canvas.height };
}

/**
 * Ticket 105: eine Szene für Excalidraw mit der Seite als Bild. Das Bild ist gesperrt (`locked`), damit Zeichnen darauf
 * es nicht verschiebt oder markiert. Die Seite liegt in halber Pixelgrösse, so passt sie beim Öffnen in die Fläche.
 */
export function seitenSzene(bild: { dataURL: string; breite: number; hoehe: number }): SkizzeSzene {
  const fileId = crypto.randomUUID();
  const jetzt = Date.now();
  return {
    elements: [
      {
        id: crypto.randomUUID(),
        type: "image",
        x: 0,
        y: 0,
        width: bild.breite / 2,
        height: bild.hoehe / 2,
        angle: 0,
        strokeColor: "transparent",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        strokeStyle: "solid",
        roughness: 0,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: 1,
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        boundElements: null,
        updated: jetzt,
        link: null,
        locked: true,
        status: "saved",
        fileId,
        scale: [1, 1],
        crop: null,
      },
    ],
    files: { [fileId]: { id: fileId, mimeType: "image/jpeg", dataURL: bild.dataURL, created: jetzt } },
  };
}
