import { eq } from "drizzle-orm";
import { z } from "zod";
import { abrechnungErstellen } from "../abrechnung";
import { alsPerson, type Datenbank } from "../db/client";
import { person } from "../db/schema";
import { KostenlimitErreicht, type Verbrauchsprotokoll } from "../gateway";
import type { Kostenlimit } from "../gateway/kostenlimit";
import { schluesselSchwaerzen } from "../verschluesselung";

// Ticket 344, Schritt 3 der Pipeline zum Einlesen (01-architektur.md, "Pipeline zum Einlesen (Ticket 259)", entschieden
// am 21.12.2026 vom Gründer): Mistral OCR liest die Seiten mit Wahl "mistral" als Markdown, getrennt von Kopf- und
// Fusszeile. Jedes ausgeschnittene Bild liest eine bbox-Annotation mit den Feldern `text` und `struktur`.

export const MISTRAL_OCR_URL = "https://api.mistral.ai/v1/ocr";
/** Der Prüfaufruf beim Speichern eines Schlüssels: die Liste der Modelle, ohne Daten über Personen und ohne Kosten. */
export const MISTRAL_MODELLE_URL = "https://api.mistral.ai/v1/models";
export const MISTRAL_OCR_MODELL = "mistral-ocr-4-1";
/**
 * Dollar pro Seite mit Annotation: 5 Dollar pro 1000 Seiten, nachgelesen vom Nutzer am 21.12.2026 (Ticket 259). Ändert
 * Mistral den Preis, muss jemand die Konstante von Hand nachführen.
 */
export const MISTRAL_PREIS_PRO_SEITE = 0.005;
/** Wartezeit auf Mistral. Gemessen 1 bis 30 s pro Anfrage (Ticket 259), Startwert mit Reserve. */
const ZEITGRENZE_MS = 120_000;

/**
 * Die Feldbeschreibungen der Annotation, im Wortlaut aus dem Probelauf `/home/agent/probelauf-mistral/vergleich.mts`,
 * an dem Ticket 259 die Annotation gemessen hat. Sie sind ein Auftrag an das Bildmodell von Mistral: Ändern heisst neu
 * messen.
 */
export const ANNOTATION_TEXT = "Every word, number and label visible in the image, copied verbatim, one item per line.";
export const ANNOTATION_STRUKTUR =
  "Every connection between labelled items, one per line: 'A -> B' for an arrow or activation, 'A -| B' for inhibition or blocking (a line ending in a bar), 'A -- B' for a plain line without direction. Put the condition of a branch in brackets: 'A -[YES]-> B'. For an item in an overlap of areas write 'X in A ∩ B'. List only connections you can see.";

const ANNOTATION_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "bildtext",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["text", "struktur"],
      properties: {
        text: { type: "string", description: ANNOTATION_TEXT },
        struktur: { type: "string", description: ANNOTATION_STRUKTUR },
      },
    },
  },
};

/** Mistral hat nicht oder mit einem Fehler geantwortet. Die Meldung enthält den Schlüssel nie. */
export class MistralFehler extends Error {
  override name = "MistralFehler";
}

const antwortSchema = z.object({
  pages: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      markdown: z.string(),
      images: z.array(z.object({ id: z.string(), image_annotation: z.string().nullish() })).catch([]),
    }),
  ),
});

const annotationSchema = z.object({ text: z.string().catch(""), struktur: z.string().catch("") });

/** Die Annotation eines Bildes als Text. Leer, wenn Mistral keine oder eine unlesbare lieferte. */
function annotationAlsText(roh: string | null | undefined): string {
  if (!roh) return "";
  let gelesen: z.infer<typeof annotationSchema>;
  try {
    gelesen = annotationSchema.parse(JSON.parse(roh));
  } catch {
    return "";
  }
  const teile: string[] = [];
  if (gelesen.text.trim() !== "") teile.push(`Text im Bild:\n${gelesen.text.trim()}`);
  if (gelesen.struktur.trim() !== "") teile.push(`Verbindungen im Bild:\n${gelesen.struktur.trim()}`);
  return teile.join("\n\n");
}

/**
 * Die Abschrift einer Seite: ihr Markdown ohne Kopf- und Fusszeile, jeder Bildplatzhalter `![id](id)` ersetzt durch die
 * Annotation des Bildes. Ein Bild ohne Annotation fällt weg, das Lehrmodell sähe davon nur den Dateinamen.
 */
function abschrift(seite: z.infer<typeof antwortSchema>["pages"][number]): string {
  let text = seite.markdown;
  for (const bild of seite.images) {
    const platzhalter = `![${bild.id}](${bild.id})`;
    text = text.replaceAll(platzhalter, annotationAlsText(bild.image_annotation));
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** Ein PDF nur mit den Seiten `nummern` (ab 1, in dieser Reihenfolge), damit keine andere Seite an Mistral geht. */
async function nurSeiten(pdf: Uint8Array, nummern: number[]): Promise<Uint8Array> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const dokument = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
  try {
    return await dokument.extractPages([{ document: null, includePages: nummern.map((nr) => nr - 1) }]);
  } finally {
    await dokument.destroy();
  }
}

/**
 * Lässt Mistral OCR die Seiten `nummern` (ab 1) des PDFs lesen. Mistral bekommt ein PDF nur mit diesen Seiten. Gibt je
 * Seite die Abschrift zurück; eine Seite ohne Text fehlt. Wirft `MistralFehler`.
 */
export async function mistralLesen(
  fetch: typeof globalThis.fetch,
  schluessel: string,
  pdf: Uint8Array,
  nummern: number[],
): Promise<Map<number, string>> {
  const auszug = await nurSeiten(pdf, nummern);
  let antwort: Response;
  try {
    antwort = await fetch(MISTRAL_OCR_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${schluessel}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MISTRAL_OCR_MODELL,
        document: { type: "document_url", document_url: `data:application/pdf;base64,${Buffer.from(auszug).toString("base64")}` },
        pages: nummern.map((_, i) => i),
        extract_header: true,
        extract_footer: true,
        bbox_annotation_format: ANNOTATION_FORMAT,
      }),
      signal: AbortSignal.timeout(ZEITGRENZE_MS),
    });
  } catch (fehler) {
    throw new MistralFehler(`Mistral nicht erreichbar: ${schluesselSchwaerzen(fehler instanceof Error ? fehler.message : String(fehler), schluessel)}`);
  }
  const text = schluesselSchwaerzen(await antwort.text(), schluessel);
  if (!antwort.ok) throw new MistralFehler(`Mistral antwortete mit HTTP ${String(antwort.status)}: ${text.slice(0, 300)}`);
  let gelesen: z.infer<typeof antwortSchema>;
  try {
    gelesen = antwortSchema.parse(JSON.parse(text));
  } catch {
    throw new MistralFehler("Mistral antwortete in unbekannter Form.");
  }
  const ergebnis = new Map<number, string>();
  for (const seite of gelesen.pages) {
    const nr = nummern[seite.index];
    const inhalt = abschrift(seite);
    if (nr !== undefined && inhalt !== "") ergebnis.set(nr, inhalt);
  }
  return ergebnis;
}

/**
 * Der Prüfaufruf beim Speichern eines Mistral-Schlüssels: die Liste der Modelle. Ohne Daten über Personen, kostenlos,
 * nicht in `tokenverbrauch`. Wirft, wenn Mistral den Schlüssel ablehnt.
 */
export async function mistralPruefen(schluessel: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<void> {
  let antwort: Response;
  try {
    antwort = await fetch(MISTRAL_MODELLE_URL, { method: "GET", headers: { Authorization: `Bearer ${schluessel}` }, signal: AbortSignal.timeout(20_000) });
  } catch (fehler) {
    throw new MistralFehler(`Mistral nicht erreichbar: ${schluesselSchwaerzen(fehler instanceof Error ? fehler.message : String(fehler), schluessel)}`);
  }
  if (!antwort.ok) {
    throw new MistralFehler(`Mistral antwortete mit HTTP ${String(antwort.status)}: ${schluesselSchwaerzen(await antwort.text(), schluessel).slice(0, 300)}`);
  }
}

/** Mistral als Leser im Worker. */
export interface MistralLeser {
  /**
   * Liest die Seiten `nummern` (ab 1) des PDFs, über den eigenen Schlüssel der Person, sonst über den von turned. Gibt
   * null zurück, wenn die Person Mistral OCR ausgeschaltet hat (Ticket 562), kein Schlüssel da ist oder das Kostenlimit (nur über den Schlüssel von turned) erreicht ist: Dann
   * liest das günstige Modell. Jede gelesene Seite steht in `tokenverbrauch`. Wirft `MistralFehler`.
   */
  lesen: (personId: string, pdf: Uint8Array, nummern: number[]) => Promise<Map<number, string> | null>;
}

/** Ticket 562: ob die Person Mistral OCR eingeschaltet hat, bei jedem Lesen neu gefragt. */
export const mistralEingeschaltet =
  (db: Datenbank) =>
  async (personId: string): Promise<boolean> => {
    const [p] = await alsPerson(db, personId, (tx) => tx.select({ an: person.mistralOcr }).from(person).where(eq(person.id, personId)));
    return p?.an ?? false;
  };

/**
 * `schluessel`: der von turned, die Vorgabe des Administrators oder `MISTRAL_API_KEY`. `eigenerSchluessel`: der der
 * Person, er geht vor und zählt nicht zum Kostenlimit, wie bei der Websuche (Tickets 284 und 291). `eingeschaltet`: der
 * Schalter "Mistral OCR verwenden" der Person, siehe `mistralEingeschaltet`.
 */
export function mistralLeserErstellen({
  eingeschaltet,
  schluessel,
  eigenerSchluessel,
  fetch = globalThis.fetch,
  protokoll,
  kostenlimit = null,
  jetzt = () => new Date(),
}: {
  eingeschaltet: (personId: string) => Promise<boolean>;
  schluessel: () => Promise<string | null>;
  eigenerSchluessel: (personId: string) => Promise<string | null>;
  fetch?: typeof globalThis.fetch;
  protokoll?: Verbrauchsprotokoll;
  kostenlimit?: Kostenlimit | null;
  jetzt?: () => Date;
}): MistralLeser {
  const abrechnung = abrechnungErstellen({ protokoll, kostenlimit, jetzt });
  return {
    lesen: async (personId, pdf, nummern) => {
      if (!(await eingeschaltet(personId))) return null;
      const eigen = await eigenerSchluessel(personId);
      const zugang = eigen ?? (await schluessel());
      if (zugang === null) return null;
      try {
        return await abrechnung.aufrufen(
          { personId, eigen: eigen !== null },
          () => mistralLesen(fetch, zugang, pdf, nummern),
          // Mistral rechnet jede verarbeitete Seite ab, auch eine ohne Text.
          () =>
            nummern.map(() => ({
              anbieter: "mistral-ocr" as const,
              modell: MISTRAL_OCR_MODELL,
              zweck: "bildbeschreibung" as const,
              sessionId: null,
              kostenDollar: MISTRAL_PREIS_PRO_SEITE,
            })),
        );
      } catch (fehler) {
        if (fehler instanceof KostenlimitErreicht) return null;
        throw fehler;
      }
    },
  };
}
