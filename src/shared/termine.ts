import type { Termin, TerminArt } from "./schemas";
import { TODO_PRIORITAETEN } from "./todos";
import type { Schluessel } from "./woerterbuch";

/** Name jeder Terminart im Wörterbuch. */
export const TERMINART_TEXT: Record<TerminArt, Schluessel> = {
  pruefung: "termin.art.pruefung",
  abgabe: "termin.art.abgabe",
  lerntermin: "termin.art.lerntermin",
  meilenstein: "termin.art.meilenstein",
  uebrige: "termin.art.uebrige",
};

/** Wie viele Tage die Übersicht "Heute" vorausschaut: heute und die sechs Tage danach, eine Woche wie im Mockup. */
export const TAGE_VORAUS = 7;

/** Das heutige Datum in Ortszeit als JJJJ-MM-TT. Es zählt der Kalendertag der Person, nicht der in UTC. */
export function heuteIso(): string {
  return isoDatum(new Date());
}

/** Ein Datum in Ortszeit als JJJJ-MM-TT. */
export function isoDatum(d: Date): string {
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

/** Der Tag `n` Tage nach `d`, in Ortszeit. */
export function plusTage(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Die Nummer der Kalenderwoche nach ISO 8601, in der `iso` (JJJJ-MM-TT) liegt: Woche 1 enthält den 4. Januar. */
export function kalenderwoche(iso: string): number {
  const tag = new Date(`${iso}T00:00:00Z`);
  // Der Donnerstag entscheidet, zu welchem Jahr die Woche gehört.
  tag.setUTCDate(tag.getUTCDate() + 3 - ((tag.getUTCDay() + 6) % 7));
  return Math.floor((tag.getTime() - Date.UTC(tag.getUTCFullYear(), 0, 1)) / (7 * 86_400_000)) + 1;
}

/** Ganze Kalendertage von `heute` bis `datum`, beide JJJJ-MM-TT. Negativ, wenn `datum` vorbei ist. */
export function tageBis(datum: string, heute: string): number {
  // In UTC gerechnet, so hat jeder Tag 24 Stunden, auch bei der Zeitumstellung.
  return Math.round((Date.parse(`${datum}T00:00:00Z`) - Date.parse(`${heute}T00:00:00Z`)) / 86_400_000);
}

/** Übrige Termine stehen nur im Kalender und in der ICS-Datei, nicht auf der Themenseite und nicht auf "Heute". */
function imUeberblick(t: Termin): boolean {
  return t.art !== "uebrige";
}

/**
 * Frühester zuerst. Am selben Tag stehen ganztägige Termine vor denen mit Uhrzeit. Ticket 389: Zur selben Zeit ordnet die
 * Priorität, hoch zuerst; sie ordnet nur die Anzeige.
 */
function frueher(a: Termin, b: Termin): number {
  const rang = (t: Termin) => TODO_PRIORITAETEN.indexOf(t.prioritaet);
  return a.datum.localeCompare(b.datum) || (a.uhrzeit ?? "").localeCompare(b.uhrzeit ?? "") || rang(a) - rang(b);
}

/** Ticket 389: der letzte Tag des Termins, bei einer Spanne ihr Ende. */
export function letzterTag(t: Pick<Termin, "datum" | "endeDatum">): string {
  return t.endeDatum ?? t.datum;
}

/** Ticket 389: Tag, ab dem `abstandText` zählt. Eine Spanne, die schon läuft, zählt ab heute. */
export function abstandAb(t: Termin, heute: string): string {
  return t.datum < heute ? heute : t.datum;
}

/**
 * Für "Heute": die Termine aller Themen und ohne Thema von heute bis in `TAGE_VORAUS - 1` Tagen, ohne übrige, frühester
 * zuerst. Ticket 389: dazu Spannen, die schon begonnen haben und noch laufen.
 */
export function naechsteTermine(termine: Termin[], heute: string): Termin[] {
  return termine
    .filter((t) => imUeberblick(t) && tageBis(letzterTag(t), heute) >= 0 && tageBis(t.datum, heute) < TAGE_VORAUS)
    .sort(frueher);
}

/** Für die Themenseite: die Termine des Themas ab heute, ohne übrige, frühester zuerst. */
export function kommendeTermine(termine: Termin[], themaId: string, heute: string): Termin[] {
  return termine.filter((t) => t.themaId === themaId && imUeberblick(t) && tageBis(letzterTag(t), heute) >= 0).sort(frueher);
}

/** Übersetzt einen Schlüssel des Wörterbuchs, wie `useT` in der Oberfläche. */
type Uebersetzer = (schluessel: Schluessel, werte?: Record<string, string>) => string;

/** Abstand von `heute` bis `datum` wie im Mockup: "heute", "morgen" oder "in 5 Tagen". Für Termine ab heute. */
export function abstandText(datum: string, heute: string, t: Uebersetzer): string {
  const tage = tageBis(datum, heute);
  if (tage === 0) return t("termin.heute");
  if (tage === 1) return t("termin.morgen");
  return t("termin.in_tagen", { n: String(tage) });
}
