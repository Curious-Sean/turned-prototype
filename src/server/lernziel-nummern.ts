import { and, isNull } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel } from "./db/schema";
import { gehoert, type Besitzer } from "./lernziel-besitz";

// Ticket 757, entschieden am 01.01.2027 vom Gründer: Neue Lernziele bekommen die kleinsten freien Kurznummern. Ein
// Lernziel im Papierkorb belegt keine. Der Aufrufer hält Thema oder Session gesperrt, sonst vergeben zwei dieselbe Nummer.

/** Die vergebenen Nummern beim Besitzer. Der Filter gilt auch, wenn der Papierkorb gerade sichtbar ist. */
export async function belegteNummern(tx: AppDb, besitzer: Besitzer): Promise<Set<number>> {
  const zeilen = await tx.select({ nr: lernziel.nr }).from(lernziel).where(and(gehoert(lernziel, besitzer), isNull(lernziel.geloeschtAm)));
  return new Set(zeilen.map((z) => z.nr));
}

/** Die `anzahl` kleinsten Nummern, die nicht in `belegt` stehen, aufsteigend. */
export function freieNummern(belegt: ReadonlySet<number>, anzahl: number): number[] {
  const frei: number[] = [];
  for (let nr = 1; frei.length < anzahl; nr++) if (!belegt.has(nr)) frei.push(nr);
  return frei;
}
