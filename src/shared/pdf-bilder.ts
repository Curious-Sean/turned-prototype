import { z } from "zod";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

// Welche Seiten eines PDFs ein eigenes Bild haben (Ticket 69). Server und Browser nutzen dieselben Regeln: Der Server
// beim Einlesen, der Browser vor dem Upload eines Seitenbereichs (Ticket 66). Nur der Browser sieht dann das ganze PDF
// und damit, ob ein Bild auch auf Seiten ausserhalb des Bereichs wiederkehrt.

/**
 * Wann ein Bild als eigenes Bild einer Seite zählt (Ticket 69). Nur Seiten mit eigenem Bild gehen ans günstige Modell,
 * unabhängig von der Textmenge. Nicht zählen Bilder, die auf `wiederkehrendAbSeiten` oder mehr Seiten wiederkehren,
 * etwa Kopf- und Fussbanner oder ein Logo, und Bilder, deren Breite oder Höhe unter `mindestPixel` liegt. Gleich sind
 * zwei Bilder mit denselben Bildpunkten, auch wenn das PDF sie zweimal ablegt.
 */
export interface Bildregeln {
  wiederkehrendAbSeiten: number;
  mindestPixel: number;
}

/**
 * Startwerte vom Gründer, 11.12.2026. Gemessen an vier Foliensätzen: 308 von 565 Bildern waren wiederholte Banner,
 * danach hatten 142 von 224 Seiten ein eigenes Bild ab 280 × 280 Pixeln.
 */
export const BILDREGELN: Bildregeln = { wiederkehrendAbSeiten: 5, mindestPixel: 280 };

type Ops = typeof import("pdfjs-dist/legacy/build/pdf.mjs").OPS;
type PdfSeite = Awaited<ReturnType<PDFDocumentProxy["getPage"]>>;

/** Befehle im Ablauf einer Seite, die ein Bild zeichnen. Bildmasken zählen mit, gescannte Seiten sind oft welche. */
export function bildBefehle(OPS: Ops): Set<number> {
  return new Set([
    OPS.paintImageXObject,
    OPS.paintImageXObjectRepeat,
    OPS.paintInlineImageXObject,
    OPS.paintInlineImageXObjectGroup,
    OPS.paintImageMaskXObject,
    OPS.paintImageMaskXObjectGroup,
    OPS.paintImageMaskXObjectRepeat,
  ]);
}

/** Ein Bild, das eine Seite zeichnet: Prüfsumme der Bildpunkte und Grösse in Pixeln. */
export interface BildAufSeite {
  kennung: string;
  breite: number;
  hoehe: number;
}

/** Was PDF.js zu einem Bild ablegt. Nur die Felder, die turned braucht. */
const bilddatenSchema = z.object({
  width: z.number(),
  height: z.number(),
  data: z.instanceof(Uint8Array).or(z.instanceof(Uint8ClampedArray)).optional(),
});

/** Ablage von PDF.js für Objekte einer Seite, hier Bilder. `get` mit Rückruf wartet, bis das Objekt da ist. */
interface Objektablage {
  get: (id: string, rueckruf: (wert: unknown) => void) => unknown;
}

/** SHA-1 der Bildpunkte, in Node und im Browser über Web Crypto. */
async function pruefsumme(daten: Uint8Array | Uint8ClampedArray): Promise<string> {
  const summe = new Uint8Array(await crypto.subtle.digest("SHA-1", new Uint8Array(daten)));
  return Array.from(summe, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Die Bilder, die der Ablauf einer Seite zeichnet. Bilder mit Namen holt sie aus der Ablage der Seite, solche, die
 * PDF.js für mehrere Seiten behält ("g_" vorne), aus der gemeinsamen. Eingebettete Bilder stehen im Ablauf selbst.
 */
export async function bilderDerSeite(
  nr: number,
  seite: Pick<PdfSeite, "objs" | "commonObjs">,
  ablauf: { fnArray: number[]; argsArray: unknown[] },
  bild: Set<number>,
): Promise<BildAufSeite[]> {
  const bilder: BildAufSeite[] = [];
  for (const [i, befehl] of ablauf.fnArray.entries()) {
    if (!bild.has(befehl)) continue;
    const argumente = ablauf.argsArray[i];
    const erstes: unknown = Array.isArray(argumente) ? argumente[0] : null;
    let roh: unknown = erstes;
    if (typeof erstes === "string") {
      const ablage = (erstes.startsWith("g_") ? seite.commonObjs : seite.objs) as unknown as Objektablage;
      roh = await new Promise((fertig) => ablage.get(erstes, fertig));
    }
    const daten = bilddatenSchema.safeParse(roh);
    if (!daten.success) continue;
    const { width, height, data } = daten.data;
    // Ohne Bildpunkte, etwa als ImageBitmap, gilt das Bild als einmalig.
    const kennung = data ? await pruefsumme(data) : `ohne-bildpunkte-${String(nr)}-${String(i)}`;
    bilder.push({ kennung, breite: width, hoehe: height });
  }
  return bilder;
}

/** Pro Seite, ob sie ein eigenes Bild hat, nach `regeln`. `bilderJeSeite` hat die Bilder aller Seiten des PDFs. */
export function eigeneBilder(bilderJeSeite: BildAufSeite[][], regeln: Bildregeln): boolean[] {
  const seitenJeBild = new Map<string, number>();
  for (const bilder of bilderJeSeite) {
    for (const kennung of new Set(bilder.map((b) => b.kennung))) {
      seitenJeBild.set(kennung, (seitenJeBild.get(kennung) ?? 0) + 1);
    }
  }
  return bilderJeSeite.map((bilder) =>
    bilder.some(
      (b) =>
        (seitenJeBild.get(b.kennung) ?? 0) < regeln.wiederkehrendAbSeiten &&
        b.breite >= regeln.mindestPixel &&
        b.hoehe >= regeln.mindestPixel,
    ),
  );
}
