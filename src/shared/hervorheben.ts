/**
 * Farben zum Hervorheben in einer eigenen Notiz (Ticket 97): die 6 Farben von Obsidian. Die Namen sind die von BlockNote,
 * weil der Editor sie so im JSON speichert. Andere Hintergrundfarben zeigt turned nicht und gibt sie im Markdown nicht aus.
 * Dieselbe Palette gilt für die Textfarbe (Ticket 112).
 */
export const HERVORHEBEN_FARBEN = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
export type HervorhebenFarbe = (typeof HERVORHEBEN_FARBEN)[number];

export function istHervorhebenFarbe(farbe: unknown): farbe is HervorhebenFarbe {
  return (HERVORHEBEN_FARBEN as readonly unknown[]).includes(farbe);
}

/** Die Farben im Standard-Theme hell von Obsidian als Hex, für Textfarbe und den blassen Grund beim Hervorheben. */
export const OBSIDIAN_HEX: Record<HervorhebenFarbe, string> = {
  red: "#e93147",
  orange: "#ec7500",
  yellow: "#e0ac00",
  green: "#08b94e",
  blue: "#086ddd",
  purple: "#7852ee",
};

/** Textfarbe in der App. Ein Theme (Ticket 748) hellt sie auf oder dunkelt sie ab. */
export function textfarbe(farbe: HervorhebenFarbe): string {
  return `var(--textfarbe-${farbe}, ${OBSIDIAN_HEX[farbe]})`;
}

/** Der blasse Grund beim Hervorheben, in Notizen und hinter Fundstellen. */
export function hervorhebenGrund(farbe: HervorhebenFarbe): string {
  const [r, g, b] = [1, 3, 5].map((i) => String(parseInt(OBSIDIAN_HEX[farbe].slice(i, i + 2), 16)));
  return `rgba(${r ?? ""}, ${g ?? ""}, ${b ?? ""}, var(--marker-kraft, .28))`;
}

/** Ticket 255: die Farben der Dokumente in der Reihenfolge, in der sie zur Session kamen. Ab dem siebten von vorn. */
const DOKUMENT_FARBEN = ["yellow", "orange", "red", "purple", "blue", "green"] as const satisfies readonly HervorhebenFarbe[];

/** Der Grund für Fundstellen des Dokuments an `stelle`, ab 0 gezählt: in der Lernzielwahl und in den Belegen. */
export function dokumentGrund(stelle: number): string {
  return hervorhebenGrund(DOKUMENT_FARBEN[stelle % DOKUMENT_FARBEN.length] ?? "yellow");
}

/** Wie `dokumentGrund`, aus dem Kürzel in der Session: D1 ist das erste Dokument. */
export function kuerzelGrund(kurz: string): string {
  return dokumentGrund(Number(kurz.slice(1)) - 1);
}
