import type { Sprache } from "./schemas";

// Ticket 492: Probe-PDFs zum Brotbacken für Personen, die Turned ohne eigenes Material testen wollen. Drei kurze Auszüge
// statt des ganzen Buchs, damit eine Session genau einen Auszug umfasst. Die Dateien liegen in src/server/probe-pdfs,
// gebaut mit scripts/probe-pdfs-bauen.ts.

/** Die Angaben zum Buch, die CC BY-SA 4.0 verlangt. Sie stehen auf jeder Titelseite, im Dialog und im Impressum. */
export const BUCH = {
  titel: "The Sourdough Framework",
  autor: "Hendrik Kleinwächter",
  adresse: "https://github.com/hendricius/the-sourdough-framework",
  lizenz: "CC BY-SA 4.0",
  lizenzadresse: "https://creativecommons.org/licenses/by-sa/4.0/",
} as const;

export interface Auszug {
  /** Name der Datei ohne Endung. */
  id: string;
  titel: Record<Sprache, string>;
  /** Buchseiten, wie sie unten auf der Seite gedruckt sind. */
  von: number;
  bis: number;
}

export const AUSZUEGE: readonly Auszug[] = [
  { id: "sauerteig-ansetzen", titel: { de: "Sauerteig ansetzen", en: "Making a sourdough starter" }, von: 21, bis: 28 },
  { id: "brot-backen", titel: { de: "Brot backen", en: "Baking bread" }, von: 120, bis: 124 },
  { id: "brot-lagern", titel: { de: "Brot lagern", en: "Storing bread" }, von: 132, bis: 134 },
];

/** Dateiname im Konto der Person, mit Nummer, damit die Reihenfolge der Auszüge sichtbar ist. */
export function auszugDateiname(auszug: Auszug, sprache: Sprache): string {
  return `${String(AUSZUEGE.indexOf(auszug) + 1)} ${auszug.titel[sprache]}.pdf`;
}

