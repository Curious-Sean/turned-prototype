import type { InhaltEintrag } from "./schemas";

/**
 * Suche unter Inhalte, im Browser (Ticket 36, 01-architektur.md "Drei Arten von Suche"): Jedes Wort der Anfrage muss in
 * Titel oder Text vorkommen, auch als Teil eines Worts, ohne Rücksicht auf Gross- und Kleinschreibung. Ohne Wort bleiben
 * alle Einträge. Die Reihenfolge bleibt.
 */
export function inhalteFiltern(eintraege: InhaltEintrag[], anfrage: string): InhaltEintrag[] {
  const woerter = anfrage.toLocaleLowerCase("de").split(/\s+/).filter((w) => w !== "");
  if (woerter.length === 0) return eintraege;
  return eintraege.filter((e) => {
    const heuhaufen = `${e.titel}\n${e.text}`.toLocaleLowerCase("de");
    return woerter.every((w) => heuhaufen.includes(w));
  });
}
