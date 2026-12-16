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
