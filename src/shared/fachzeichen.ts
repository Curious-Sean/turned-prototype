// Ticket 555 und 560: Fachzeichen sind Formeln, Strukturformeln, Noten und Schaltpläne. Turny schreibt sie als Codeblock, die Oberfläche
// zeichnet ihn (src/web/Fachzeichen.tsx). Das ist kein Werkzeugaufruf und passt zu ADR 0002.

/** Die Arten, die turned zeichnet. */
export const FACHZEICHEN_ARTEN = ["formel", "strukturformeln", "noten", "schaltplaene"] as const;
export type FachzeichenArt = (typeof FACHZEICHEN_ARTEN)[number];

/** Die Arten, die im Rahmen des Themas stehen. Formeln gehen immer. */
export const THEMA_FACHZEICHEN = ["strukturformeln", "noten", "schaltplaene"] as const satisfies readonly FachzeichenArt[];
export type ThemaFachzeichen = (typeof THEMA_FACHZEICHEN)[number];

export interface Fachzeichen {
  art: FachzeichenArt;
  quelltext: string;
}

/** Die Sprache am Codeblock und die Art dazu. Beim Schreiben von Markdown gilt die erste Sprache einer Art. */
const SPRACHEN: Record<string, FachzeichenArt> = { math: "formel", latex: "formel", smiles: "strukturformeln", abc: "noten", circuitikz: "schaltplaene" };

/** Die Art zur ersten Zeile eines Codeblocks wie "```math". null: kein Fachzeichen. */
export function fachzeichenArt(zeile: string): FachzeichenArt | null {
  return SPRACHEN[/^\s*```(\w+)\s*$/.exec(zeile)?.[1]?.toLowerCase() ?? ""] ?? null;
}

/** Längster Quelltext eines Schaltplans in Zeichen, für Browser und Server. Startwert ohne Evidenz. */
export const SCHALTPLAN_LAENGE_MAX = 4_000;

/** Das Fachzeichen als Codeblock in Markdown. */
export function fachzeichenMarkdown({ art, quelltext }: Fachzeichen): string {
  const sprache = Object.keys(SPRACHEN).find((s) => SPRACHEN[s] === art) ?? "";
  return `\`\`\`${sprache}\n${quelltext}\n\`\`\``;
}

/** Ein Codeblock mit Fachzeichen, fertig oder am Ende des Texts noch offen. */
const BLOCK = new RegExp(String.raw`^[^\S\n]*(${"```"}(?:${Object.keys(SPRACHEN).join("|")}))[^\S\n]*\n([\s\S]*?)(${"```"}|$(?![\s\S]))`, "gim");

/**
 * Nimmt die Fachzeichen aus dem Text. Ein offener Block am Ende fällt weg, mitten im Stream erscheint er erst fertig.
 * `fertig`: Nach dem Text kommt schon etwas, ein offener Block bleibt also offen. Er zählt dann als Fachzeichen.
 */
export function fachzeichenHerausnehmen(text: string, fertig: boolean): { rest: string; fachzeichen: Fachzeichen[] } {
  const fachzeichen: Fachzeichen[] = [];
  const rest = text.replace(BLOCK, (_ganz, beginn: string, quelltext: string, ende: string) => {
    const art = fachzeichenArt(beginn);
    if (art !== null && (ende !== "" || fertig) && quelltext.trim() !== "") fachzeichen.push({ art, quelltext: quelltext.trim() });
    return "";
  });
  return { rest, fachzeichen };
}
