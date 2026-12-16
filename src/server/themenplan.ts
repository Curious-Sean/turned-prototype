import { asc, eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, lernzielplan, thema } from "./db/schema";
import { aufloesen, type Gespeichert, type Pfeil } from "../shared/lernzielplan";
import type { Lernzielplan } from "../shared/schemas";

// Ticket 218: der Plan der Lernziele eines Themas, ein gemeinsamer Plan von Person und Turny (entschieden am 16.12.2026
// vom Gründer, ersetzt den Entscheid vom 14.12.2026 aus Ticket 168). Einzige Quelle ist die Zeile in `lernzielplan`.
// Die Person setzt dort Pfeile und Schritte auf der Themenseite, Turny trägt neue Grundlagen und im Planmodus seine
// Reihenfolge ein, und `plan.ts` plant neue Sessions danach. Neben dem Plan steht Turnys letzter eigener Vorschlag:
// Jede Änderung durch Turny gilt für beide, eine Änderung der Person nur für den Plan. "Vorschlag von Turny" kopiert
// den Vorschlag in den Plan.

const LEER: Gespeichert = { schritte: null, pfeile: [] };

/** Ob zwei aufgelöste Pläne gleich sind, unabhängig von der Reihenfolge der Pfeile. */
function gleich(a: Lernzielplan, b: Lernzielplan): boolean {
  const pfeile = (p: Pfeil[]) => p.map((x) => `${x.von}>${x.nach}`).sort().join(",");
  const ids = Object.keys(a.schritte);
  return (
    ids.length === Object.keys(b.schritte).length &&
    ids.every((id) => a.schritte[id] === b.schritte[id]) &&
    pfeile(a.pfeile) === pfeile(b.pfeile)
  );
}

/**
 * Trägt neue Lernziele und Pfeile ein. Hat der Plan eine gesetzte Reihenfolge, kommt ein neues Lernziel direkt vor das
 * früheste Lernziel, das auf ihm aufbaut, die folgenden rücken um eins. Baut keines darauf auf, kommt es ans Ende.
 */
function einplanen(g: Gespeichert, neu: string[], pfeile: Pfeil[]): Gespeichert {
  const alle = [...g.pfeile];
  for (const p of pfeile) if (!alle.some((x) => x.von === p.von && x.nach === p.nach)) alle.push(p);
  if (!g.schritte) return { schritte: null, pfeile: alle };
  const schritte = { ...g.schritte };
  for (const id of neu) {
    if (id in schritte) continue;
    const davor = alle.flatMap((p) => (p.von === id ? [schritte[p.nach] ?? null] : [])).filter((s) => s !== null);
    if (davor.length === 0) {
      schritte[id] = Math.max(0, ...Object.values(schritte).filter((s) => s !== null)) + 1;
      continue;
    }
    const platz = Math.min(...davor);
    for (const [z, s] of Object.entries(schritte)) if (s !== null && s >= platz) schritte[z] = s + 1;
    schritte[id] = platz;
  }
  return { schritte, pfeile: alle };
}

/**
 * Übernimmt eine Reihenfolge von Lernzielen: Die genannten Lernziele mit Schritt tauschen ihre Plätze, sodass sie in der
 * genannten Reihenfolge stehen. Alle übrigen bleiben, wo sie sind. `ids` steht nach Kurznummer.
 */
function ordnen(ids: string[], g: Gespeichert, reihenfolge: string[]): Gespeichert {
  const { schritte } = aufloesen(ids, g);
  const genannt = [...new Set(reihenfolge)].filter((id) => (schritte[id] ?? null) !== null);
  const plaetze = genannt.map((id) => schritte[id] ?? 0).sort((a, b) => a - b);
  genannt.forEach((id, i) => {
    schritte[id] = plaetze[i] ?? null;
  });
  return { schritte, pfeile: g.pfeile };
}

/** Die Lernziel-IDs des Themas nach Kurznummer. */
async function idsLesen(tx: AppDb, themaId: string): Promise<string[]> {
  const zeilen = await tx.select({ id: lernziel.id }).from(lernziel).where(eq(lernziel.themaId, themaId)).orderBy(asc(lernziel.nr));
  return zeilen.map((z) => z.id);
}

async function zeileLesen(tx: AppDb, themaId: string): Promise<{ plan: Gespeichert; vorschlag: Gespeichert }> {
  const [z] = await tx.select().from(lernzielplan).where(eq(lernzielplan.themaId, themaId));
  if (!z) return { plan: LEER, vorschlag: LEER };
  return {
    plan: { schritte: z.schritte, pfeile: z.pfeile },
    vorschlag: { schritte: z.vorschlagSchritte, pfeile: z.vorschlagPfeile },
  };
}

/** Sperrt das Thema, damit zwei Änderungen am Plan nacheinander laufen. */
async function sperren(tx: AppDb, themaId: string): Promise<void> {
  await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId)).for("update");
}

async function zeileSchreiben(tx: AppDb, personId: string, themaId: string, plan: Gespeichert, vorschlag: Gespeichert): Promise<void> {
  const werte = {
    schritte: plan.schritte,
    pfeile: plan.pfeile,
    vorschlagSchritte: vorschlag.schritte,
    vorschlagPfeile: vorschlag.pfeile,
    geaendertAm: new Date(),
  };
  await tx
    .insert(lernzielplan)
    .values({ personId, themaId, ...werte })
    .onConflictDoUpdate({ target: lernzielplan.themaId, set: werte });
}

/** Der Plan des Themas und ob er Turnys letztem eigenen Vorschlag gleicht. */
export interface Themenplan {
  plan: Lernzielplan;
  wieVorschlag: boolean;
}

export async function themenplanLesen(tx: AppDb, themaId: string): Promise<Themenplan> {
  const ids = await idsLesen(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  const aufgeloest = aufloesen(ids, plan);
  return { plan: aufgeloest, wieVorschlag: gleich(aufgeloest, aufloesen(ids, vorschlag)) };
}

/** Je Lernziel die IDs seiner Grundlagen im Plan, also der Lernziele mit einem Pfeil zu ihm. */
export function grundlagenIm(plan: Lernzielplan): Map<string, string[]> {
  const ergebnis = new Map<string, string[]>();
  for (const p of plan.pfeile) ergebnis.set(p.nach, [...(ergebnis.get(p.nach) ?? []), p.von]);
  return ergebnis;
}

/** Turny legt Lernziele an oder setzt Pfeile, etwa beim Vorschlag der Lernziele oder mit neuen Grundlagen. */
export async function turnyPlantEin(tx: AppDb, personId: string, themaId: string, neu: string[], pfeile: Pfeil[]): Promise<void> {
  await sperren(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, einplanen(plan, neu, pfeile), einplanen(vorschlag, neu, pfeile));
}

/** Turny ordnet Lernziele im Planmodus neu. Die Reihenfolge gilt im Plan und im Vorschlag. */
export async function turnyOrdnet(tx: AppDb, personId: string, themaId: string, reihenfolge: string[]): Promise<void> {
  await sperren(tx, themaId);
  const ids = await idsLesen(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, ordnen(ids, plan, reihenfolge), ordnen(ids, vorschlag, reihenfolge));
}

/** Die Person setzt den ganzen Plan auf der Themenseite. Turnys Vorschlag bleibt. */
export async function personSetzt(tx: AppDb, personId: string, themaId: string, neu: Lernzielplan): Promise<void> {
  await sperren(tx, themaId);
  const { vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, neu, vorschlag);
}

/** "Vorschlag von Turny": Der Plan wird wieder Turnys letzter eigener Vorschlag. */
export async function aufVorschlag(tx: AppDb, personId: string, themaId: string): Promise<void> {
  await sperren(tx, themaId);
  const { vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, vorschlag, vorschlag);
}
