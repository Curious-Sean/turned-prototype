import { eq, inArray, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { schritt, schrittLernziel } from "./db/schema";
import type { PlanSchritt } from "../shared/schemas";

// Ticket 738: Hier speichern Planmodus, Pfad von Hand und "Als Nächstes lernen" den geänderten Plan einer Session. `plan_stand`
// erhöht der Aufrufer, er hält die Sperre auf der Session. "Rückgängig" stellt in `planaenderung.ts` feste IDs wieder her.

/** Eine Zeile des neuen Plans. */
export interface Planzeile {
  schritt: Omit<PlanSchritt, "lernziele"> & { lernziele: readonly { id: string }[] };
  /** Die Nummer des bisherigen Stücks, dessen Zeile mit Gespräch und Versuchen weiterläuft. null: eine neue Zeile. */
  alt: number | null;
  /** Bei einer neuen Zeile das bisherige Stück, dessen Antwort auf die Einstiegsfrage auch für sie gilt. */
  einschaetzungVon?: number;
}

/**
 * Nummeriert die erledigten Stücke `vorn` und die ausgelassenen `hinten` neu, mit ihren Voraussetzungen. Was wegfällt oder
 * nicht mehr davor steht, ist keine Voraussetzung mehr. `mitte`: je Stück dazwischen seine bisherige Nummer, null für ein
 * neues. `ab` ist die Nummer des ersten Stücks der Mitte.
 */
export function neuNummerieren(
  vorn: readonly PlanSchritt[],
  mitte: readonly (number | null)[],
  hinten: readonly PlanSchritt[],
): { ab: number; vorn: PlanSchritt[]; hinten: PlanSchritt[] } {
  const reihe = [...vorn.map((p) => p.nr), ...mitte, ...hinten.map((p) => p.nr)];
  const neuNr = new Map(reihe.flatMap((alt, i) => (alt === null ? [] : [[alt, i + 1] as const])));
  const fest = (p: PlanSchritt): PlanSchritt => {
    const nr = neuNr.get(p.nr) ?? 0;
    const voraussetzungen = p.voraussetzungen.flatMap((v) => {
      const n = neuNr.get(v);
      return n !== undefined && n < nr ? [n] : [];
    });
    return { ...p, nr, voraussetzungen };
  };
  return { ab: vorn.length + 1, vorn: vorn.map(fest), hinten: hinten.map(fest) };
}

/** Schreibt den Plan. Bisherige Zeilen, die `zeilen` nicht nennt, fallen weg. */
export async function planSchreiben(
  tx: AppDb,
  { personId, sessionId }: { personId: string; sessionId: string },
  bisher: readonly PlanSchritt[],
  zeilen: readonly Planzeile[],
): Promise<void> {
  const alle = await tx.select({ id: schritt.id, nr: schritt.nr, einschaetzung: schritt.einschaetzung }).from(schritt).where(eq(schritt.sessionId, sessionId));
  const vonNr = new Map(alle.map((z) => [z.nr, z]));
  // Die Nummern sind pro Session eindeutig. Erst alle aus dem Weg, dann neu vergeben.
  await tx.update(schritt).set({ nr: sql`-${schritt.nr}` }).where(eq(schritt.sessionId, sessionId));
  const behalten = new Set(zeilen.map((z) => z.alt));
  const uebrig = alle.filter((z) => !behalten.has(z.nr)).map((z) => z.id);
  if (uebrig.length > 0) await tx.delete(schritt).where(inArray(schritt.id, uebrig));
  for (const { schritt: neu, alt, einschaetzungVon } of zeilen) {
    const werte = { nr: neu.nr, name: neu.name, status: neu.status, voraussetzungen: neu.voraussetzungen, gruppeId: neu.gruppe };
    const lernziele = neu.lernziele.map((l) => l.id);
    let id = alt === null ? undefined : vonNr.get(alt)?.id;
    if (id) {
      await tx.update(schritt).set(werte).where(eq(schritt.id, id));
      const vorher = bisher.find((p) => p.nr === alt)?.lernziele.map((l) => l.id) ?? [];
      if (vorher.join() === lernziele.join()) continue;
      await tx.delete(schrittLernziel).where(eq(schrittLernziel.schrittId, id));
    } else {
      const einschaetzung = einschaetzungVon === undefined ? null : (vonNr.get(einschaetzungVon)?.einschaetzung ?? null);
      const [angelegt] = await tx.insert(schritt).values({ personId, sessionId, ...werte, einschaetzung }).returning({ id: schritt.id });
      if (!angelegt) throw new Error("Schritt nicht gespeichert");
      id = angelegt.id;
    }
    const schrittId = id;
    if (lernziele.length > 0) {
      await tx.insert(schrittLernziel).values(lernziele.map((lernzielId, stelle) => ({ personId, schrittId, lernzielId, stelle })));
    }
  }
}
