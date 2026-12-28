import type { MitschriftAbschnitt, Sprache } from "./schemas";

/**
 * Ticket 204, ADR 0009: Blockarten, die nur die Mitschrift als Notiz trägt. Der Block `mitschriftAbschnitt` steht für
 * einen der drei festen Abschnitte und hat keinen Text, die Oberfläche zeigt den Namen in ihrer Sprache. Der Block
 * `diagramm` trägt ein Mermaid-Diagramm, wie Turny es in die Mitschrift schreibt.
 */
export const ABSCHNITT_BLOCK = "mitschriftAbschnitt";
export const DIAGRAMM_BLOCK = "diagramm";
/** Ticket 555: Formel, Strukturformel oder Noten, mit `art` und `quelltext`. Steht auch in eigenen Notizen aus "Speichern". */
export const FACHZEICHEN_BLOCK = "fachzeichen";

/** Der Abschnitt, für den ein Block steht, oder null, wenn er keiner der drei ist. */
export function abschnittVon(block: { type: string; props: Record<string, unknown> }): MitschriftAbschnitt | null {
  if (block.type !== ABSCHNITT_BLOCK) return null;
  const a = block.props.abschnitt;
  return a === "faehigkeiten" || a === "konzepte" || a === "fakten" ? a : null;
}

/** Die Namen der Abschnitte im Markdown, pro Sprache. Beim Lesen von Markdown gilt jeder bekannte. */
export const ABSCHNITT_NAMEN = {
  de: { faehigkeiten: "Fähigkeiten", konzepte: "Konzepte", fakten: "Fakten" },
  en: { faehigkeiten: "Skills", konzepte: "Concepts", fakten: "Facts" },
} as const satisfies Record<Sprache, Record<MitschriftAbschnitt, string>>;
