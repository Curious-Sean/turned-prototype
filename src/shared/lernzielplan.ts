import type { Lernzielgruppe, Lernzielplan } from "./schemas";

// Ticket 218: der gemeinsame Plan der Lernziele eines Themas, wie er gespeichert ist und wie die Person ihn sieht. Der
// Server löst ihn auf (`src/server/themenplan.ts`), die Themenseite zeichnet ihn (`src/web/lernzielplan.ts`).

/** Ein Pfeil von der Grundlage zum Lernziel, das auf ihr aufbaut. */
export type Pfeil = Lernzielplan["pfeile"][number];

/**
 * Ein Plan, wie er gespeichert ist. `schritte` ist `null`, solange niemand eine Reihenfolge gesetzt hat. Dann folgt sie
 * aus den Pfeilen, siehe `reihenfolgeAusPfeilen`, und ein neues Lernziel findet seinen Platz von selbst.
 */
export interface Gespeichert {
  schritte: Record<string, number | null> | null;
  pfeile: Pfeil[];
  /** Ticket 298: die Lernzielgruppen, getrennt vom Pfad. */
  gruppen: Lernzielgruppe[];
}

/**
 * Reihenfolge aus den Pfeilen: jede Grundlage vor dem Lernziel, das auf ihr aufbaut, sonst nach Kurznummer. Turny legt
 * Grundlagen mit höherer Kurznummer an (Ticket 12), darum genügt die Kurznummer allein nicht. Ein Kreis bricht nichts:
 * Was übrig bleibt, kommt nach Kurznummer ans Ende. `ids` steht nach Kurznummer.
 */
function reihenfolgeAusPfeilen(ids: string[], pfeile: Pfeil[]): string[] {
  const ergebnis: string[] = [];
  let offen = ids;
  while (offen.length > 0) {
    const naechstes = offen.find((id) => pfeile.every((p) => p.nach !== id || !offen.includes(p.von))) ?? offen[0];
    if (naechstes === undefined) break;
    ergebnis.push(naechstes);
    offen = offen.filter((id) => id !== naechstes);
  }
  return ergebnis;
}

/**
 * Der Plan, wie die Person ihn sieht: ein Schritt oder `null` (Zwischenablage) für jedes Lernziel des Themas, Pfeile und
 * Gruppen nur mit Lernzielen des Themas. Eine leere Gruppe bleibt. `ids` steht nach Kurznummer.
 */
export function aufloesen(ids: string[], g: Gespeichert): Lernzielplan {
  const da = new Set(ids);
  const pfeile = g.pfeile.filter((p) => da.has(p.von) && da.has(p.nach) && p.von !== p.nach);
  const gesetzt = g.schritte;
  const schritte = gesetzt
    ? Object.fromEntries(ids.map((id) => [id, gesetzt[id] ?? null]))
    : Object.fromEntries(reihenfolgeAusPfeilen(ids, pfeile).map((id, stelle) => [id, stelle + 1]));
  const gruppen = g.gruppen.map((gr) => ({ ...gr, lernziele: gr.lernziele.filter((id) => da.has(id)) }));
  return { schritte, pfeile, gruppen };
}

