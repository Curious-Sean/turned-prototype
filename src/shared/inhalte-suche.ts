import { anfrageZerlegen, passung } from "./freitext";
import type { InhaltEintrag, PapierkorbEintrag } from "./schemas";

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

/**
 * Ticket 323: Suche nach Freitext unter den Inhalten, für die Suche der Seitenleiste. Ein Eintrag passt, wenn ein Wort
 * des freien Teils in Titel oder Text steht und jede Wortfolge in Anführungszeichen genau so (`passung`). Wer mehr Wörter
 * der Anfrage im Titel enthält, steht weiter oben, danach wer mehr in Titel und Text enthält, sonst bleibt die
 * Reihenfolge. Ohne Wort bleiben alle Einträge.
 */
export function freitextFiltern(eintraege: InhaltEintrag[], anfrage: string): InhaltEintrag[] {
  const a = anfrageZerlegen(anfrage);
  if (a.frei === "" && a.genau.length === 0) return eintraege;
  const freiImTitel = (titel: string) => passung(titel, { frei: a.frei, genau: [] }) ?? 0;
  return eintraege
    .map((e, i) => ({ e, i, wert: passung(`${e.titel}\n${e.text}`, a), titel: freiImTitel(e.titel) }))
    .filter((x): x is { e: InhaltEintrag; i: number; wert: number; titel: number } => x.wert !== null)
    .sort((x, y) => y.titel - x.titel || y.wert - x.wert || x.i - y.i)
    .map((x) => x.e);
}

/** Ticket 361: Suche im Papierkorb, gleiche Regel wie `inhalteFiltern`: jedes Wort in Titel oder Text, Reihenfolge bleibt. */
export function papierkorbFiltern(eintraege: PapierkorbEintrag[], anfrage: string): PapierkorbEintrag[] {
  const woerter = anfrage.toLocaleLowerCase("de").split(/\s+/).filter((w) => w !== "");
  if (woerter.length === 0) return eintraege;
  return eintraege.filter((e) => {
    const heuhaufen = `${e.titel}\n${e.text}`.toLocaleLowerCase("de");
    return woerter.every((w) => heuhaufen.includes(w));
  });
}
