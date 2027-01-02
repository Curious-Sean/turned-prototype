import { zeilenNummerieren, type Zeilen } from "../shared/seitentext";
import { seitenAngabe, type Seitenlage } from "../shared/seitenbereich";
import type { Dokumentart, Inhaltseintrag } from "../shared/schemas";

// Der Text, in dem Material im Verlauf eines Gesprächs steht: Dokumente, gelesene Seiten, Suchtreffer und die Verweise
// der Kompaktierung. Dieses Modul schreibt ihn und liest ihn wieder. Wer die Schreibweise ändert, ändert beides hier.
// Gespeicherte Verläufe enthalten auch ältere Schreibweisen, darum muss das Lesen sie weiter verstehen.

/** Ein Dokument mit seinem Kürzel wie D1. */
interface DokumentKopf {
  kurz: string;
  dateiname: string;
}

/** Eine Seite, wie Turny sie liest. `bild`: die Bildbeschreibung, wenn die Seite bildlastig ist. */
export interface Materialseite {
  nr: number;
  text: string;
  zeitmarken: { zeitmarke: string; stelle: number }[];
  bild: string | null;
  /** Die Seite hat ein Bild, das noch kein Modell gelesen hat (Ticket 800). */
  bildFehlt?: boolean;
}

const BILD = "Bildbeschreibung: ";
/** Steht statt der Bildbeschreibung. `materialNachtragen` findet daran die Seiten, zu denen sie später kommt. */
const BILD_FEHLT = "Bildbeschreibung fehlt: Dieses Bild ist noch nicht gelesen.";

/**
 * Eine Seite hinter ihrer Marke wie [D1 S. 3], die Bildbeschreibung dahinter. PDF und Text mit nummerierten Zeilen
 * (Ticket 132), Transkripte mit jeder Zeitmarke an ihrer Stelle im Text, denn dort belegt Turny mit der Zeitmarke.
 */
export function seiteAlsText(d: { kurz: string; art: Dokumentart }, s: Materialseite): string {
  const { kurz } = d;
  let text = d.art === "transkript" ? s.text : zeilenNummerieren(s.text);
  for (const z of d.art === "transkript" ? [...s.zeitmarken].reverse() : []) {
    text = `${text.slice(0, z.stelle)}[${kurz} ${z.zeitmarke}] ${text.slice(z.stelle)}`;
  }
  const bild = s.bild !== null ? `\n${BILD}${s.bild}` : s.bildFehlt ? `\n${BILD_FEHLT}` : "";
  return `[${kurz} S. ${String(s.nr)}]\n${text}${bild}`;
}

/** Ganze Dokumente, jedes hinter seiner Kopfzeile. */
export function dokumenteAlsText(dokumente: (DokumentKopf & { art: Dokumentart; seiten: Materialseite[] })[]): string {
  return dokumente
    .map((d) => [`Dokument ${d.kurz}: ${d.dateiname}`, ...d.seiten.map((s) => seiteAlsText(d, s))].join("\n\n"))
    .join("\n\n");
}

/** Pro Dokument Kopfzeile, Seitenzahl und Inhaltsverzeichnis. Für Material, dessen Seiten Turny selbst holt. */
export function verzeichnisAlsText(
  dokumente: (DokumentKopf & Seitenlage & { seitenzahl: number; inhaltsverzeichnis: Inhaltseintrag[] })[],
): string {
  return dokumente
    .map((d) =>
      [
        `Dokument ${d.kurz}: ${d.dateiname}, ${seitenAngabe(d)}`,
        "Inhaltsverzeichnis:",
        ...d.inhaltsverzeichnis.map((e) => `${"  ".repeat(e.ebene - 1)}- S. ${String(e.seite)} ${e.titel}`),
      ].join("\n"),
    )
    .join("\n\n");
}

/** Seiten, die Turny gelesen hat, `texte` aus `seiteAlsText`. `hinweis` steht am Ende. */
export function gelesenAlsText(gelesen: { kurz: string; von: number; bis: number }, texte: string[], hinweis?: string): string {
  const kopf = `Gelesen: ${gelesen.kurz} S. ${String(gelesen.von)} bis ${String(gelesen.bis)}`;
  return [kopf, ...texte, ...(hinweis === undefined ? [] : [hinweis])].join("\n\n");
}

const NACHGETRAGEN = "Jetzt gelesene Bilder: ";

/** Bildbeschreibungen zu Seiten, die schon mit `BILD_FEHLT` im Verlauf stehen (Ticket 800). `text` null: ein Bild ohne Inhalt. */
export function bilderAlsText(kurz: string, bilder: { nr: number; text: string | null }[]): string {
  return [`${NACHGETRAGEN}${kurz}`, ...bilder.map((b) => `[${kurz} S. ${String(b.nr)}]\n${BILD}${b.text ?? "reine Dekoration"}`)].join("\n\n");
}

/** Ein Suchtreffer. `zeilen`: wo er in einem PDF oder Text steht (Ticket 410), null in Transkripten und Bildern. */
export interface Materialtreffer {
  kurz: string;
  seite: number;
  zeilen: Zeilen | null;
  text: string;
}

/** Das Ergebnis einer Suche, je Treffer die Marke und sein Text. */
export function suchtrefferAlsText(anfrage: string, treffer: Materialtreffer[]): string {
  if (treffer.length === 0) return `Suche nach „${anfrage}“: keine Treffer.`;
  const zeilen = treffer.map(({ kurz, seite, zeilen: z, text }) => {
    if (z === null) return `[${kurz} S. ${String(seite)}] ${text}`;
    const bereich = z.von === z.bis ? `Z${String(z.von)}` : `Z${String(z.von)}-${String(z.bis)}`;
    return `[${kurz} S. ${String(seite)} ${bereich}]\n${text}`;
  });
  return [`Suche nach „${anfrage}“:`, ...zeilen].join("\n");
}

const VERWEIS = "Hier stand früher ";

/** Der Verweis nennt die Seiten als Marken, so ergibt eine zweite Kompaktierung denselben Text. */
function verweisAlsText(rolle: "material" | "suchtreffer", seiten: string[]): string {
  const was = rolle === "material" ? "der Text dieser Seiten" : "Suchtreffer auf diesen Seiten";
  return `${VERWEIS}${was}, jetzt nur als Verweis: ${seiten.join(" ")}\nHole den Text bei Bedarf mit seiten_lesen.`;
}

// Ab hier liest das Modul, was es oben schreibt.

/** Das Kürzel in der Kopfzeile, mit der ein Dokument beginnt. */
const KOPF = /^Dokument (D\d+): /;
/** Die Zeile über einer Seite, wie `seiteAlsText` sie schreibt. */
const SEITENKOPF = /^\[(D\d+) S\. (\d+)\]$/;
const GELESEN = /^Gelesen: (D\d+) S\. (\d+) bis (\d+)/;
/** Eine Marke mit Seite, dahinter höchstens Zeilen. Gruppe 1: Kürzel, Gruppe 2: Seite. */
const MARKE = String.raw`\[(D\d+) S\. (\d+)(?: Z\d+(?:-\d+)?)?\]`;
/**
 * Vor jedem Treffer. Ohne Gruppen, sonst mischt `split` sie unter die Teile. Vor Ticket 410 stand der Text immer in der
 * Zeile der Marke, seither bei Zeilen darunter.
 */
const VOR_TREFFER = /\n(?=\[D\d+ S\. \d+(?: Z\d+(?:-\d+)?)?\][ \n])/;

/** Die Abschnitte eines Texts aus `dokumenteAlsText` oder `verzeichnisAlsText`, je Dokument einer. */
function abschnitte(text: string): string[] {
  return text.split(/\n\n(?=Dokument D\d+: )/);
}

/** Die Kürzel der Dokumente, die mit ihrer Kopfzeile in diesem Text stehen. */
export function dokumenteIm(text: string): string[] {
  return abschnitte(text).flatMap((a) => KOPF.exec(a)?.[1] ?? []);
}

/** Welche Seiten ein Text aus `gelesenAlsText` nennt. null: Es ist keiner. */
export function gelesenIm(text: string): { kurz: string; von: number; bis: number } | null {
  const [, kurz, von, bis] = GELESEN.exec(text) ?? [];
  return kurz === undefined ? null : { kurz, von: Number(von), bis: Number(bis) };
}

/** Je Kürzel die Seiten, deren Bild nach diesen Texten noch fehlt. `texte` in der Reihenfolge des Verlaufs. */
export function fehlendeBilderIm(texte: string[]): Map<string, Set<number>> {
  const fehlt = new Map<string, Set<number>>();
  for (const text of texte) {
    let seite: { kurz: string; nr: number } | null = null;
    for (const zeile of text.split("\n")) {
      const [, kurz, nr] = SEITENKOPF.exec(zeile) ?? [];
      if (kurz !== undefined) seite = { kurz, nr: Number(nr) };
      else if (seite && zeile === BILD_FEHLT) fehlt.set(seite.kurz, (fehlt.get(seite.kurz) ?? new Set()).add(seite.nr));
      else if (seite && zeile.startsWith(BILD)) fehlt.get(seite.kurz)?.delete(seite.nr);
    }
  }
  return fehlt;
}

/** Was vom Text bleibt, wenn Turny nur die Dokumente `an` sieht. null: nichts. */
export function nurDokumenteIm(text: string, an: ReadonlySet<string>): string | null {
  if (KOPF.test(text)) {
    const teile = abschnitte(text).filter((a) => an.has(KOPF.exec(a)?.[1] ?? ""));
    return teile.length === 0 ? null : teile.join("\n\n");
  }
  const gelesen = gelesenIm(text);
  if (gelesen) return an.has(gelesen.kurz) ? text : null;
  if (text.startsWith(NACHGETRAGEN)) return an.has(text.slice(NACHGETRAGEN.length).split("\n", 1)[0] ?? "") ? text : null;
  if (text.startsWith(VERWEIS)) {
    const neu = text.replace(new RegExp(`${MARKE} ?`, "g"), (marke, kurz: string) => (an.has(kurz) ? marke : ""));
    return new RegExp(MARKE).test(neu) ? neu : null;
  }
  const [kopf = "", ...treffer] = text.split(VOR_TREFFER);
  const uebrig = treffer.filter((t) => an.has(new RegExp(`^${MARKE}`).exec(t)?.[1] ?? ""));
  return treffer.length > 0 && uebrig.length === 0 ? null : [kopf, ...uebrig].join("\n");
}

/** Der Verweis auf die Seiten, die ein Text nennt, in der Reihenfolge ihres ersten Vorkommens. null: Er nennt keine. */
export function alsVerweis(rolle: "material" | "suchtreffer", text: string): string | null {
  const seiten = [...text.matchAll(new RegExp(MARKE, "g"))].map(([, kurz = "", nr = ""]) => `[${kurz} S. ${nr}]`);
  return seiten.length === 0 ? null : verweisAlsText(rolle, [...new Set(seiten)]);
}
