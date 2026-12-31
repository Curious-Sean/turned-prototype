import { originalseite, type Seitenlage } from "../../shared/seitenbereich";
import { z } from "zod";
import type { Dokumentart, Inhaltseintrag, Seite, Zeitstempelformat, ZeitstempelPosition } from "../../shared/schemas";
import { seitentext } from "../../shared/seitentext";
import { seitenAufteilen } from "../../shared/seitenumbruch";
import { BILDREGELN, bildBefehle, bilderDerSeite, eigeneBilder, type BildAufSeite, type Bildregeln } from "../../shared/pdf-bilder";
import { liteparseGruende } from "./liteparse";
import { dateitext, folien, NUR_TEXT, TextUnlesbar } from "../../shared/dateitext";

// Liest hochgeladenes Material: PDFs mit PDF.js, Text und Transkripte als Text. Kennt weder Datenbank noch Warteschlange.
// `vorpruefen` läuft beim Upload, bestimmt die Lesart und zählt Seiten und Zeitmarken. `einlesen` läuft im Worker
// und zieht alles Übrige.

export { BILDREGELN, type Bildregeln } from "../../shared/pdf-bilder";

/** Länger wird ein Eintrag im Inhaltsverzeichnis aus der ersten Zeile einer Seite nicht. */
const TITEL_HOECHSTENS = 120;

const ENDUNGEN: Record<string, Dokumentart> = {
  pdf: "pdf",
  txt: "text",
  vtt: "transkript",
  srt: "transkript",
  md: "text",
  // Ticket 721: nur der Text, ohne Bilder und Gestaltung.
  docx: "text",
  pptx: "text",
  html: "text",
  htm: "text",
};

/**
 * Wie der Code eine Datei liest. `zeitstempelformat` nur bei Transkripten aus .txt oder .md, `zeitstempelBeispiel`
 * und `zeitstempelPosition` nur beim Format "eigen". So steht die Lesart auch in der Tabelle dokument.
 */
export interface Lesart {
  art: Dokumentart;
  zeitstempelformat: Zeitstempelformat | null;
  zeitstempelBeispiel: string | null;
  zeitstempelPosition: ZeitstempelPosition | null;
}

/** Lesart eines PDFs. */
export const PDF: Lesart = { art: "pdf", zeitstempelformat: null, zeitstempelBeispiel: null, zeitstempelPosition: null };

/** Was die Person beim Upload angibt. Gilt nur für .txt und .md. */
export interface Angabe {
  transkript: boolean;
  zeitstempelformat: Zeitstempelformat;
  zeitstempelBeispiel: string | null;
  zeitstempelPosition: ZeitstempelPosition;
}

/** Ohne Angabe ist .txt und .md Text. */
const OHNE_ANGABE: Angabe = {
  transkript: false,
  zeitstempelformat: "zeilenanfang",
  zeitstempelBeispiel: null,
  zeitstempelPosition: "zeilenanfang",
};

/**
 * `zeitmarken`: wie viele Zeitmarken der Code im Transkript fand, null bei PDF und Text.
 * `ungueltige_eingabe`: Das Beispiel eines eigenen Formats enthält keine Zeit.
 */
export type Vorpruefung =
  | { ok: true; lesart: Lesart; seitenzahl: number; woerter: number | null; zeitmarken: number | null }
  | { ok: false; code: "format_unbekannt" | "datei_unlesbar" | "ungueltige_eingabe" };

/** Meldegrund des Skripts `eigeneBilder`: Die Seite hat ein eigenes Bild (`bildlastig`). */
export const EIGENES_BILD = "eigenes-bild";

/**
 * Eine eingelesene Seite, wie sie in der Tabelle seite steht. `meldegruende`: warum Schritt 1 der Pipeline zum Einlesen
 * (01-architektur.md, Ticket 342) die Seite meldet, die Gründe von LiteParse und `EIGENES_BILD`. Leer heisst: nicht
 * gemeldet, die Seite behält den Text der Textschicht. Bei Text und Transkript immer leer.
 */
export type EingeleseneSeite = Seite & { meldegruende: string[] };

/** Was der Worker beim Einlesen zieht. `ohne_textschicht`: Keine Seite hat Text, etwa bei einem gescannten PDF. */
export interface Einlesung {
  status: "bereit" | "ohne_textschicht";
  seiten: EingeleseneSeite[];
  inhaltsverzeichnis: Inhaltseintrag[];
}

/** Die Datei liess sich nicht als die erwartete Art lesen. */
export class DateiUnlesbar extends Error {}

/** Art aus der Endung des Dateinamens, Gross- und Kleinschreibung egal. */
function artAusName(dateiname: string): Dokumentart | null {
  const endung = /\.([^.]+)$/.exec(dateiname)?.[1]?.toLowerCase();
  return (endung && ENDUNGEN[endung]) || null;
}

/**
 * Lesart aus Endung und Angabe der Person. .txt und .md sind Text, mit Angabe "Transkript" ein Transkript im gewählten
 * Zeitstempelformat. Bei PDF, .vtt und .srt zählt die Angabe nicht.
 */
function lesartBestimmen(dateiname: string, angabe: Angabe): Lesart | null {
  const art = artAusName(dateiname);
  if (!art) return null;
  if (art !== "text" || !angabe.transkript || NUR_TEXT.test(dateiname)) return { art, zeitstempelformat: null, zeitstempelBeispiel: null, zeitstempelPosition: null };
  const eigen = angabe.zeitstempelformat === "eigen";
  return {
    art: "transkript",
    zeitstempelformat: angabe.zeitstempelformat,
    zeitstempelBeispiel: eigen ? (angabe.zeitstempelBeispiel?.trim() ?? "") : null,
    zeitstempelPosition: eigen ? angabe.zeitstempelPosition : null,
  };
}

/**
 * Prüft beim Upload Format und Lesbarkeit und zählt die Seiten, für die Grenze von 200 Seiten. Bei Transkripten zählt
 * sie auch die Zeitmarken: Findet der Code keine, meldet der Upload es der Person.
 */
export async function vorpruefen(dateiname: string, daten: Uint8Array, angabe = OHNE_ANGABE): Promise<Vorpruefung> {
  const lesart = lesartBestimmen(dateiname, angabe);
  if (!lesart) return { ok: false, code: "format_unbekannt" };
  if (lesart.zeitstempelformat === "eigen" && !eigenesMuster(lesart.zeitstempelBeispiel ?? "")) {
    return { ok: false, code: "ungueltige_eingabe" };
  }
  try {
    if (lesart.art === "pdf") {
      const pdf = await pdfOeffnen(daten);
      try {
        return { ok: true, lesart, seitenzahl: pdf.numPages, woerter: null, zeitmarken: null };
      } finally {
        await pdf.destroy();
      }
    }
    const gelesen = await transkriptLesen(dateiname, daten, lesart);
    const { woerter, zeitmarken } = gelesen;
    return {
      ok: true,
      lesart,
      seitenzahl: seitenAnfaenge(gelesen).length,
      woerter: woerter.length,
      zeitmarken: lesart.art === "transkript" ? zeitmarken.length : null,
    };
  } catch (fehler) {
    if (fehler instanceof DateiUnlesbar) return { ok: false, code: "datei_unlesbar" };
    throw fehler;
  }
}

/**
 * Ein PDF als Seitenbereich aus einem grösseren PDF (Ticket 66). `ersteSeite`: die erste hochgeladene Seite im Original.
 * `originalseiten`: alle Seiten im Original, wenn sie Lücken haben (Ticket 629).
 * `bildseiten`: die Seiten mit eigenem Bild, gezählt im Original, wie der Browser sie am ganzen PDF bestimmt hat. Null
 * heisst: nach den Bildern dieser Datei bestimmen, wie bei einem ganzen PDF.
 */
export interface Ausschnitt extends Seitenlage {
  bildseiten: number[] | null;
}

/** Ein ganzes PDF, Text oder Transkript. */
export const GANZ: Ausschnitt = { ersteSeite: 1, bildseiten: null };

/**
 * Zieht Text, Kennzahlen und Inhaltsverzeichnis, mit der Lesart aus `vorpruefen`. Wirft `DateiUnlesbar`, wenn die
 * Datei sich nicht lesen lässt. Bei einem Seitenbereich (`ausschnitt`) tragen Seiten und Inhaltsverzeichnis die
 * Seitenzahlen des Originals.
 */
export async function einlesen(
  dateiname: string,
  daten: Uint8Array,
  lesart: Lesart,
  bildregeln: Bildregeln = BILDREGELN,
  ausschnitt: Ausschnitt = GANZ,
): Promise<Einlesung> {
  if (lesart.art !== "pdf") return await transkriptEinlesen(dateiname, daten, lesart);
  const [ergebnis, liteparse] = await Promise.all([pdfEinlesen(daten, bildregeln), liteparseGruende(daten)]);
  const { bildseiten } = ausschnitt;
  return {
    ...ergebnis,
    seiten: ergebnis.seiten.map((s) => {
      const nr = originalseite(ausschnitt, s.nr);
      const bildlastig = bildseiten === null ? s.bildlastig : bildseiten.includes(nr);
      // LiteParse zählt die Seiten der Datei, nicht des Originals. Ohne LiteParse gilt nur das Skript.
      const meldegruende = [...(liteparse?.[s.nr - 1] ?? []), ...(bildlastig ? [EIGENES_BILD] : [])];
      return { ...s, nr, bildlastig, meldegruende };
    }),
    inhaltsverzeichnis: ergebnis.inhaltsverzeichnis.map((e) => ({ ...e, seite: originalseite(ausschnitt, e.seite) })),
  };
}

/** Eine Seite beim Einlesen, mit ihrer ersten Zeile für das Inhaltsverzeichnis. */
type GeleseneSeite = Seite & { ersteZeile: string };

function einlesung(seiten: GeleseneSeite[], inhaltsverzeichnis: Inhaltseintrag[]): Einlesung {
  return {
    status: seiten.some((s) => s.zeichen > 0) ? "bereit" : "ohne_textschicht",
    seiten: seiten.map((s) => ({
      nr: s.nr,
      zeitmarke: s.zeitmarke,
      zeitmarken: s.zeitmarken,
      text: s.text,
      zeichen: s.zeichen,
      bilder: s.bilder,
      bildlastig: s.bildlastig,
      meldegruende: [],
    })),
    inhaltsverzeichnis: inhaltsverzeichnis.length > 0 ? inhaltsverzeichnis : ausErstenZeilen(seiten),
  };
}

/** Zeichen ohne Leerraum: die Textmenge einer Seite. */
function zeichenZaehlen(text: string): number {
  return text.replace(/\s/g, "").length;
}

/** Inhaltsverzeichnis aus der ersten nicht leeren Zeile jeder Seite. Seiten ohne Text fehlen darin. */
function ausErstenZeilen(seiten: GeleseneSeite[]): Inhaltseintrag[] {
  return seiten.flatMap((s) => {
    const zeile = s.ersteZeile.trim();
    if (!zeile) return [];
    const titel = zeile.length > TITEL_HOECHSTENS ? `${zeile.slice(0, TITEL_HOECHSTENS - 1).trimEnd()}…` : zeile;
    return [{ titel, seite: s.nr, ebene: 1 }];
  });
}

// ---------- PDF ----------

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfDokument = Awaited<PdfJs["getDocument"] extends (...a: never[]) => { promise: infer P } ? P : never>;

let pdfjs: Promise<PdfJs> | null = null;
/** PDF.js erst beim ersten PDF laden. Die Fassung für Node ("legacy") braucht keinen Browser. */
function pdfjsLaden(): Promise<PdfJs> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs;
}

async function pdfOeffnen(daten: Uint8Array): Promise<PdfDokument> {
  const { getDocument } = await pdfjsLaden();
  try {
    // PDF.js übernimmt den Puffer, darum eine Kopie. verbosity 0: nur Fehler, keine Warnungen zu Schriften.
    return await getDocument({ data: daten.slice(), verbosity: 0 }).promise;
  } catch (fehler) {
    throw new DateiUnlesbar(fehler instanceof Error ? fehler.message : String(fehler));
  }
}

async function pdfEinlesen(daten: Uint8Array, bildregeln: Bildregeln): Promise<Einlesung> {
  const { OPS } = await pdfjsLaden();
  const bild = bildBefehle(OPS);
  const pdf = await pdfOeffnen(daten);
  try {
    const seiten: GeleseneSeite[] = [];
    const bilderJeSeite: BildAufSeite[][] = [];
    for (let nr = 1; nr <= pdf.numPages; nr++) {
      const seite = await pdf.getPage(nr);
      // Wie der Viewer Lector: getTextContent ohne Optionen, die Texte der Stücke aneinander. Dazu an jedem
      // Zeilenende ein "\n", den `viewerBereich` für Lector wieder abzieht (01-architektur.md, "Material und Suche").
      const inhalt = await seite.getTextContent();
      const text = seitentext(inhalt.items.filter((stueck) => "str" in stueck));
      // Die erste Zeile endet beim ersten Zeilenende, das schon Text hinter sich hat.
      const ersteZeile = text.split("\n").find((zeile) => zeile.trim()) ?? null;
      const ablauf = await seite.getOperatorList();
      const bilder = ablauf.fnArray.filter((befehl) => bild.has(befehl)).length;
      bilderJeSeite.push(await bilderDerSeite(nr, seite, ablauf, bild));
      seiten.push({
        nr,
        zeitmarke: null,
        zeitmarken: [],
        text,
        zeichen: zeichenZaehlen(text),
        bilder,
        // Steht erst fest, wenn alle Seiten gelesen sind: Ob ein Bild wiederkehrt, zeigen erst die übrigen.
        bildlastig: false,
        ersteZeile: ersteZeile ?? text,
      });
      seite.cleanup();
    }
    const eigen = eigeneBilder(bilderJeSeite, bildregeln);
    for (const [i, s] of seiten.entries()) s.bildlastig = eigen[i] ?? false;
    return einlesung(seiten, await gliederungLesen(pdf));
  } catch (fehler) {
    if (fehler instanceof DateiUnlesbar) throw fehler;
    throw new DateiUnlesbar(fehler instanceof Error ? fehler.message : String(fehler));
  } finally {
    await pdf.destroy();
  }
}

/**
 * Längste Seite eines gerenderten Bilds in Pixeln. Startwert ohne Evidenz: Beschriftungen auf Folien bleiben lesbar,
 * das Bild kostet nur wenige Tausend Tokens.
 */
export const BILD_LAENGSTE_SEITE = 1568;

/** Eine Seite als PNG. */
export interface Seitenbild {
  nr: number;
  png: Uint8Array;
}

/** Was turned von der Leinwand braucht, die PDF.js in Node mit @napi-rs/canvas anlegt. */
interface Leinwand {
  canvas: { toBuffer: (format: "image/png") => Uint8Array };
  context: CanvasRenderingContext2D;
}
interface Leinwandfabrik {
  create: (breite: number, hoehe: number) => Leinwand;
  destroy: (leinwand: Leinwand) => void;
}

/** PDF.js gibt seine Leinwandfabrik nur als `Object` heraus. Prüft, dass sie die nötigen Methoden hat. */
function leinwandfabrik(pdf: PdfDokument): Leinwandfabrik {
  const fabrik: unknown = pdf.canvasFactory;
  if (
    typeof fabrik !== "object" ||
    fabrik === null ||
    !("create" in fabrik && typeof fabrik.create === "function") ||
    !("destroy" in fabrik && typeof fabrik.destroy === "function")
  ) {
    throw new Error("PDF.js hat keine Leinwandfabrik, fehlt @napi-rs/canvas?");
  }
  return fabrik as Leinwandfabrik;
}

/**
 * Rendert die Seiten `nummern` eines PDFs als PNG, eine nach der anderen, mit `BILD_LAENGSTE_SEITE` Pixeln an der
 * längsten Seite. Nummern ausserhalb des Dokuments überspringt sie. Wirft `DateiUnlesbar`, wenn sich das PDF nicht
 * öffnen lässt.
 */
export async function* seitenAlsBilder(daten: Uint8Array, nummern: number[]): AsyncGenerator<Seitenbild> {
  const pdf = await pdfOeffnen(daten);
  try {
    const fabrik = leinwandfabrik(pdf);
    for (const nr of nummern) {
      if (nr < 1 || nr > pdf.numPages) continue;
      const seite = await pdf.getPage(nr);
      const masse = seite.getViewport({ scale: 1 });
      const viewport = seite.getViewport({ scale: BILD_LAENGSTE_SEITE / Math.max(masse.width, masse.height) });
      const leinwand = fabrik.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        await seite.render({ canvas: null, canvasContext: leinwand.context, viewport }).promise;
        yield { nr, png: leinwand.canvas.toBuffer("image/png") };
      } finally {
        fabrik.destroy(leinwand);
        seite.cleanup();
      }
    }
  } finally {
    await pdf.destroy();
  }
}

/** Ein Knoten der Gliederung, wie PDF.js ihn liefert. Nur die Felder, die turned braucht. */
interface Gliederungsknoten {
  title: string;
  dest: string | unknown[] | null;
  items: Gliederungsknoten[];
}
const gliederungsknotenSchema: z.ZodType<Gliederungsknoten> = z.lazy(() =>
  z.object({
    title: z.string(),
    dest: z.union([z.string(), z.array(z.unknown()), z.null()]),
    items: z.array(gliederungsknotenSchema),
  }),
);
/** Verweis auf ein Objekt im PDF, hier auf eine Seite. */
const verweisSchema = z.object({ num: z.number().int(), gen: z.number().int() });

/** Inhaltsverzeichnis aus der Gliederung des PDFs. Einträge ohne Ziel im Dokument, etwa Links ins Netz, fehlen. */
async function gliederungLesen(pdf: PdfDokument): Promise<Inhaltseintrag[]> {
  const wurzel = z.array(gliederungsknotenSchema).nullable().parse(await pdf.getOutline());
  const eintraege: Inhaltseintrag[] = [];
  const durchgehen = async (knoten: Gliederungsknoten[], ebene: number) => {
    for (const k of knoten) {
      const seite = await zielseite(pdf, k.dest);
      if (seite !== null) eintraege.push({ titel: k.title.trim(), seite, ebene });
      await durchgehen(k.items, ebene + 1);
    }
  };
  await durchgehen(wurzel ?? [], 1);
  return eintraege;
}

/** Seitennummer ab 1 zu einem Ziel der Gliederung. Ein Name steht für ein Ziel im Verzeichnis benannter Ziele. */
async function zielseite(pdf: PdfDokument, ziel: string | unknown[] | null): Promise<number | null> {
  try {
    const explizit = typeof ziel === "string" ? await pdf.getDestination(ziel) : ziel;
    const erstes: unknown = explizit?.[0];
    const verweis = verweisSchema.safeParse(erstes);
    if (verweis.success) return (await pdf.getPageIndex(verweis.data)) + 1;
    // Manche PDFs nennen statt eines Verweises gleich die Seitennummer ab 0.
    if (typeof erstes === "number" && Number.isInteger(erstes) && erstes >= 0 && erstes < pdf.numPages) return erstes + 1;
    return null;
  } catch {
    return null;
  }
}

// ---------- Text und Transkript ----------

/** Ein Wort im Fliesstext, mit seiner Stelle und der Zeitmarke des Abschnitts, in dem es steht. */
interface Wort {
  start: number;
  zeitmarke: string | null;
}

/** Eine Zeitmarke mit der Stelle im ganzen Fliesstext, an der ihr Text beginnt. */
interface Marke {
  zeitmarke: string;
  stelle: number;
}

/**
 * Ein Stück einer Datei. `stempel`: Das Stück beginnt mit einer Zeitmarke, die die Person anspringen kann. Fehlt er,
 * setzt das Stück den Text davor fort oder steht vor der ersten Zeitmarke. `ueberschrift`: kein gesprochener Text,
 * etwa "Kapitel 2: ..." aus YouTube. Sie zählt nicht als Wörter und kommt ins Inhaltsverzeichnis.
 */
interface Abschnitt {
  text: string;
  zeitmarke: string | null;
  stempel: boolean;
  ueberschrift: boolean;
}

/** Was eine Zeile im gewählten Format ist: Beginn eines Abschnitts mit Zeitmarke, Überschrift oder nichts davon. */
type Zeilenart = { zeitmarke: string; rest: string } | { ueberschrift: string } | null;

const UNTERTITEL = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})\s*-->/;

/** Eine Zeit in Stunden, Minuten und Sekunden oder Minuten und Sekunden, mit Bruchteil der Sekunde. */
const ZEIT = String.raw`(\d{1,2}(?::\d{2}){1,2})(?:[.,]\d+)?`;
const ZEILENANFANG = new RegExp(String.raw`^\s*(?:\[${ZEIT}\]|\(${ZEIT}\)|${ZEIT})(?=\s|$)\s*(.*)$`);
/** Bei .md auch nach einem Listenpunkt oder einer Überschrift. */
const ZEILENANFANG_MD = new RegExp(String.raw`^\s*(?:[-*]\s+|#+\s*)?(?:\[${ZEIT}\]|\(${ZEIT}\)|${ZEIT})(?=\s|$)\s*(.*)$`);

/** Sekunden aus einer Zeit wie "12:30" oder "1:02:03". Null, wenn Minuten oder Sekunden über 59 liegen. */
function sekundenAus(zeit: string): number | null {
  const teile = zeit.split(":").map(Number);
  const [sekunden = 0, minuten = 0, stunden = 0] = teile.reverse();
  // Bei "75:30" sind die Minuten das erste Feld, dort gibt es keine Grenze.
  if (sekunden > 59 || (teile.length > 2 && minuten > 59)) return null;
  return stunden * 3600 + minuten * 60 + sekunden;
}

/** Zeitmarke in der Form "00:12:30" wie im Ticket, ohne Bruchteil. */
function zeitmarkeAus(sekunden: number): string {
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${zwei(Math.floor(sekunden / 3600))}:${zwei(Math.floor(sekunden / 60) % 60)}:${zwei(sekunden % 60)}`;
}

/** Die erste Zeit unter den Gruppen eines Treffers, normiert. Null, wenn sie keine gültige Zeit ist. */
function zeitAusGruppen(gruppen: (string | undefined)[]): string | null {
  const zeit = gruppen.find((g) => g !== undefined);
  const sekunden = zeit === undefined ? null : sekundenAus(zeit);
  return sekunden === null ? null : zeitmarkeAus(sekunden);
}

/** Format "Zeilenanfang": `12:30 Text`, `[00:12:30]`, `(12:30)`, bei .md auch nach `- `, `* ` oder `#`. */
function zeilenanfang(md: boolean): (zeile: string) => Zeilenart {
  const muster = md ? ZEILENANFANG_MD : ZEILENANFANG;
  return (zeile) => {
    const m = muster.exec(zeile);
    if (!m) return null;
    const zeitmarke = zeitAusGruppen([m[1], m[2], m[3]]);
    return zeitmarke === null ? null : { zeitmarke, rest: m[4] ?? "" };
  };
}

/** Ein Stempel, wie YouTube ihn beim Kopieren des Transkripts schreibt, mit dem Vorlesetext gleich dahinter. */
const YOUTUBE_STEMPEL = /^\s*(\d{1,2}(?::\d{2}){1,2})(.*)$/;
/** Kapitel im Transkript von YouTube, etwa "Kapitel 2: Level 1". */
const YOUTUBE_KAPITEL = /^\s*Kapitel \d+:/;

/** Was ein Vorleseprogramm zu einer Zeit sagt, wie YouTube es hinter den Stempel schreibt: "1 Minute, 8 Sekunden". */
function vorlesetext(sekunden: number): string {
  const teile: [number, string, string][] = [
    [Math.floor(sekunden / 3600), "Stunde", "Stunden"],
    [Math.floor(sekunden / 60) % 60, "Minute", "Minuten"],
    [sekunden % 60, "Sekunde", "Sekunden"],
  ];
  const genannt = teile.filter(([n]) => n > 0).map(([n, eins, mehr]) => `${String(n)} ${n === 1 ? eins : mehr}`);
  return genannt.length > 0 ? genannt.join(", ") : "0 Sekunden";
}

/**
 * Format "YouTube kopiert": `0:000 SekundenText`, `1:081 Minute, 8 SekundenText`. Stempel und Vorlesetext stehen ohne
 * Leerzeichen vor dem Text. Der Stempel gilt nur, wenn der Vorlesetext genau zu ihm passt, sonst ist die Zeile Text.
 * Zeilen wie `Kapitel 2: ...` sind Überschriften.
 */
function youtube(zeile: string): Zeilenart {
  if (YOUTUBE_KAPITEL.test(zeile)) return { ueberschrift: zeile.trim() };
  const m = YOUTUBE_STEMPEL.exec(zeile);
  const sekunden = m?.[1] === undefined ? null : sekundenAus(m[1]);
  if (sekunden === null) return null;
  const rest = m?.[2] ?? "";
  const vorlesen = vorlesetext(sekunden);
  return rest.startsWith(vorlesen) ? { zeitmarke: zeitmarkeAus(sekunden), rest: rest.slice(vorlesen.length) } : null;
}

/** Format "Zeitbereich", wie Whisper es schreibt: `[00:12.000 --> 00:15.000] Text`. Die Zeitmarke ist der Beginn. */
const ZEITBEREICH = new RegExp(String.raw`^\s*\[\s*${ZEIT}\s*-->[^\]]*\]\s*(.*)$`);

function zeitbereich(zeile: string): Zeilenart {
  const m = ZEITBEREICH.exec(zeile);
  const zeitmarke = m ? zeitAusGruppen([m[1]]) : null;
  return zeitmarke === null ? null : { zeitmarke, rest: m?.[2] ?? "" };
}

/** Die Zeit in einem Beispiel: Ziffern, durch Doppelpunkte getrennt. */
const ZEIT_IM_BEISPIEL = /\d+(?::\d+){0,2}/;

/**
 * Muster aus dem Beispiel eines eigenen Formats, etwa `<00:12:30>`. Ziffern darin stehen für beliebige Ziffern, der
 * Rest muss genau so dastehen, am Zeilenanfang oder bei `irgendwo` an beliebiger Stelle der Zeile. Die erste Folge von
 * Ziffern und Doppelpunkten ist die Zeit, weitere Ziffern, etwa ein Bruchteil, zählen nicht. Null, wenn das Beispiel
 * keine Ziffer enthält.
 */
function eigenesMuster(beispiel: string, position: ZeitstempelPosition = "zeilenanfang"): RegExp | null {
  const zeit = ZEIT_IM_BEISPIEL.exec(beispiel);
  if (!zeit) return null;
  const genau = (teil: string) =>
    teil
      .split(/\d+/)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(String.raw`\d+`);
  const doppelpunkte = zeit[0].split(":").length - 1;
  const vor = genau(beispiel.slice(0, zeit.index));
  const nach = genau(beispiel.slice(zeit.index + zeit[0].length));
  const ziffern = String.raw`(\d+(?::\d+){${String(doppelpunkte)}})`;
  if (position === "irgendwo") {
    // Mitten in der Zeile: Der Stempel darf an Satzzeichen grenzen, aber nicht an weitere Ziffern.
    return new RegExp(String.raw`(?<!\d)${vor}${ziffern}${nach}(?!\d)`);
  }
  return new RegExp(String.raw`^${vor}${ziffern}${nach}(?=\s|$)\s*(.*)$`);
}

/**
 * Format "eigen": nach dem Muster aus dem Beispiel der Person. Steht der Stempel mitten in der Zeile, bleibt der Text
 * davor und dahinter, ohne den Stempel: `Sprecher 1 (00:12:30): Text` wird `Sprecher 1: Text`.
 */
function eigen(beispiel: string, position: ZeitstempelPosition): (zeile: string) => Zeilenart {
  const muster = eigenesMuster(beispiel, position);
  return (zeile) => {
    const m = muster?.exec(zeile);
    const zeitmarke = m ? zeitAusGruppen([m[1]]) : null;
    if (!m || zeitmarke === null) return null;
    if (position === "zeilenanfang") return { zeitmarke, rest: m[2] ?? "" };
    const links = zeile.slice(0, m.index).trim();
    const rechts = zeile.slice(m.index + m[0].length);
    const rest = links && rechts && !/^\s/.test(rechts) ? links + rechts.trimEnd() : [links, rechts.trim()].filter(Boolean).join(" ");
    return { zeitmarke, rest };
  };
}

/** Wie die Zeilen des gewählten Formats zu lesen sind. */
function zeilenleser(lesart: Lesart, md: boolean): (zeile: string) => Zeilenart {
  switch (lesart.zeitstempelformat) {
    case "zeilenanfang":
    case null:
      return zeilenanfang(md);
    case "youtube":
      return youtube;
    case "zeitbereich":
      return zeitbereich;
    case "eigen":
      return eigen(lesart.zeitstempelBeispiel ?? "", lesart.zeitstempelPosition ?? "zeilenanfang");
  }
}

/** Abschnitte einer Datei aus Zeilen: Jede Zeile mit Stempel beginnt einen Abschnitt, die übrigen setzen ihn fort. */
function zeilenAbschnitte(roh: string, lesen: (zeile: string) => Zeilenart): Abschnitt[] {
  const abschnitte: Abschnitt[] = [];
  let aktuell: Abschnitt & { zeilen: string[] } = { text: "", zeitmarke: null, stempel: false, ueberschrift: false, zeilen: [] };
  const abschliessen = () => {
    const text = aktuell.zeilen.join("\n").trim();
    if (text || aktuell.stempel || aktuell.ueberschrift) abschnitte.push({ ...aktuell, text });
  };
  for (const zeile of roh.split(/\r?\n/)) {
    const art = lesen(zeile);
    if (art === null) {
      aktuell.zeilen.push(zeile);
    } else if ("ueberschrift" in art) {
      abschliessen();
      abschnitte.push({ text: art.ueberschrift, zeitmarke: null, stempel: false, ueberschrift: true });
      // Text nach der Überschrift setzt die Zeitmarke davor fort, bis der nächste Stempel kommt.
      aktuell = { text: "", zeitmarke: aktuell.zeitmarke, stempel: false, ueberschrift: false, zeilen: [] };
    } else {
      abschliessen();
      aktuell = { text: "", zeitmarke: art.zeitmarke, stempel: true, ueberschrift: false, zeilen: [art.rest] };
    }
  }
  abschliessen();
  return abschnitte;
}

/** Abschnitte einer .vtt- oder .srt-Datei: Jeder Block mit Zeitmarke ist einer, Kopf und Notizen zählen nicht. */
function untertitelAbschnitte(roh: string): Abschnitt[] {
  const abschnitte: Abschnitt[] = [];
  for (const block of roh.split(/\r?\n\s*\r?\n/)) {
    const zeilen = block.split(/\r?\n/);
    const stelle = zeilen.findIndex((z) => UNTERTITEL.test(z));
    // Ohne Zeitmarke ist es Kopf (WEBVTT), eine Notiz oder ein Stil-Block, kein gesprochener Text.
    if (stelle < 0) continue;
    const zeitmarke = UNTERTITEL.exec(zeilen[stelle] ?? "")?.[1]?.replace(",", ".") ?? null;
    abschnitte.push({
      text: zeilen.slice(stelle + 1).join("\n").trim(),
      zeitmarke,
      stempel: zeitmarke !== null,
      ueberschrift: false,
    });
  }
  return abschnitte;
}

/** Eine Überschrift in Markdown: eine Zeile, die mit `#` bis `######` und Leerzeichen beginnt. */
const MD_UEBERSCHRIFT = /^#{1,6}\s/;

/**
 * Wo die Seiten im Fliesstext beginnen, wie Word beim Drucken auf A4 (seitenumbruch.ts). Überschriften sind die
 * Kapitel aus YouTube und bei Text aus .md die Zeilen mit `#`. Bei PowerPoint ist jede Folie eine Seite (Ticket 732).
 */
function seitenAnfaenge(gelesen: Gelesen): number[] {
  if (gelesen.folien) return gelesen.folien;
  const stellen = new Set(gelesen.ueberschriften.map((u) => u.stelle));
  const md = gelesen.art === "text" && /\.md$/i.test(gelesen.dateiname);
  return seitenAufteilen(gelesen.text, (stelle, zeile) => stellen.has(stelle) || (md && MD_UEBERSCHRIFT.test(zeile)));
}

/** Was `transkriptLesen` aus einer Datei zieht, mit Dateiname und Art für die Seiten. */
interface Gelesen {
  dateiname: string;
  art: Dokumentart;
  text: string;
  woerter: Wort[];
  zeitmarken: Marke[];
  ueberschriften: { titel: string; stelle: number }[];
  /** Bei PowerPoint, wo jede Folie im Fliesstext beginnt, sonst null. */
  folien: number[] | null;
}

/**
 * Fliesstext, Wörter, Zeitmarken und Überschriften einer Datei. Stempel stehen nicht im Fliesstext und zählen nicht
 * als Wörter, ebenso Kopf und Nummern von .vtt und .srt. Die Zeitmarke eines Worts ist der Beginn seines Abschnitts.
 * Text liest sie ganz als Fliesstext, ohne Zeitmarken.
 */
async function transkriptLesen(dateiname: string, daten: Uint8Array, lesart: Lesart): Promise<Gelesen> {
  // Zeilenenden wie unter Windows zählen wie "\n", sonst stünde das "\r" im Seitentext.
  const zeilenenden = (t: string) => t.replace(/\r\n?/g, "\n");
  let roh: string;
  let folienAnfaenge: number[] | null = null;
  try {
    if (/\.pptx$/i.test(dateiname)) {
      const texte = (await folien(daten)).map(zeilenenden);
      folienAnfaenge = texte.map((_, i) => texte.slice(0, i).reduce((n, t) => n + t.length + 2, 0));
      roh = texte.join("\n\n");
    } else {
      roh = zeilenenden(await dateitext(dateiname, daten));
    }
  } catch (fehler) {
    if (fehler instanceof TextUnlesbar) throw new DateiUnlesbar(fehler.message);
    throw fehler;
  }
  let abschnitte: Abschnitt[];
  if (lesart.art === "text") abschnitte = [{ text: roh, zeitmarke: null, stempel: false, ueberschrift: false }];
  else if (lesart.zeitstempelformat === null) abschnitte = untertitelAbschnitte(roh);
  else abschnitte = zeilenAbschnitte(roh, zeilenleser(lesart, /\.md$/i.test(dateiname)));

  let text = "";
  const woerter: Wort[] = [];
  const zeitmarken: Marke[] = [];
  const ueberschriften: { titel: string; stelle: number }[] = [];
  /** Zeitmarken ohne eigenen Text: Sie zeigen auf den Text, der als nächster kommt. */
  let offen: string[] = [];
  /** Beginn der Überschriften vor dem nächsten Wort. Die Seite dieses Worts beginnt dann schon bei ihnen. */
  let vorspann: number | null = null;
  for (const a of abschnitte) {
    if (a.stempel && a.zeitmarke !== null) offen.push(a.zeitmarke);
    if (!a.text) continue;
    if (text) text += "\n";
    const versatz = text.length;
    text += a.text;
    if (a.ueberschrift) {
      ueberschriften.push({ titel: a.text, stelle: versatz });
      vorspann ??= versatz;
      continue;
    }
    for (const z of offen) zeitmarken.push({ zeitmarke: z, stelle: versatz });
    offen = [];
    for (const m of a.text.matchAll(/\S+/g)) {
      woerter.push({ start: vorspann ?? versatz + m.index, zeitmarke: a.zeitmarke });
      vorspann = null;
    }
  }
  for (const z of offen) zeitmarken.push({ zeitmarke: z, stelle: text.length });
  return { dateiname, art: lesart.art, text, woerter, zeitmarken, ueberschriften, folien: folienAnfaenge };
}

async function transkriptEinlesen(dateiname: string, daten: Uint8Array, lesart: Lesart): Promise<Einlesung> {
  const gelesen = await transkriptLesen(dateiname, daten, lesart);
  const { text, woerter, zeitmarken, ueberschriften } = gelesen;
  /** Wo jede Seite im Fliesstext beginnt. */
  const anfaenge = seitenAnfaenge(gelesen);
  const seiten: GeleseneSeite[] = anfaenge.map((anfang, i) => {
    const stueck = text.slice(anfang, anfaenge[i + 1] ?? text.length).trimEnd();
    return {
      nr: i + 1,
      // Die Zeitmarke des ersten Worts auf der Seite. Vor dem ersten Stempel ist sie leer.
      zeitmarke: woerter.find((w) => w.start >= anfang)?.zeitmarke ?? null,
      zeitmarken: [],
      text: stueck,
      zeichen: zeichenZaehlen(stueck),
      bilder: 0,
      bildlastig: false,
      ersteZeile: stueck.split("\n", 1)[0] ?? "",
    };
  });
  /** Index der Seite, auf der die Stelle steht. */
  const seiteZu = (stelle: number) => Math.max(0, anfaenge.findLastIndex((a) => a <= stelle));
  for (const z of zeitmarken) {
    const i = seiteZu(z.stelle);
    const s = seiten[i];
    const anfang = anfaenge[i] ?? 0;
    if (s) s.zeitmarken.push({ zeitmarke: z.zeitmarke, stelle: Math.min(Math.max(0, z.stelle - anfang), s.text.length) });
  }
  const inhaltsverzeichnis = ueberschriften.map((u) => ({ titel: u.titel, seite: seiteZu(u.stelle) + 1, ebene: 1 }));
  return einlesung(seiten, inhaltsverzeichnis);
}
