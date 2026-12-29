import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, nachricht, planaenderung, schritt, schrittLernziel, session, versuch } from "./db/schema";
import { besitzerInSession, gehoert } from "./lernziel-besitz";
import { inPapierkorbLegen } from "./papierkorb";
import { themenplanStandLesen, themenplanZurueckstellen, type ThemenplanStand } from "./themenplan";
import type { Pfeil } from "../shared/lernzielplan";
import type { PlanGeaendert, SchrittStatus } from "../shared/schemas";

// Ticket 554: "Rückgängig" unter "Plan geändert". Vor jeder Planänderung von Turny hält der Code den Plan fest und danach
// noch einmal. Zurück geht es nur, solange der Plan genau so steht, wie Turny ihn hinterliess, und in seinen neuen
// Lernzielgruppen noch nichts gelernt ist. So überschreibt "Rückgängig" weder eine spätere Änderung noch Fortschritt.

/** Der Plan einer Session mit allem, was Turnys Änderung daran berührt. */
export interface Planstand {
  schritte: {
    id: string;
    nr: number;
    name: string;
    voraussetzungen: number[];
    status: SchrittStatus;
    gruppeId: string | null;
    lernziele: { id: string; stelle: number }[];
  }[];
  /** Pfeile einer Session ohne Thema (Ticket 381). */
  sessionPfeile: Pfeil[];
  /** null: Die Session hat kein Thema. */
  thema: ({ id: string } & ThemenplanStand) | null;
}

/** Was `aenderungFesthalten` braucht: der Plan vor der Änderung und was die Änderung löschen oder anlegen kann. */
export interface Vorher {
  stand: Planstand;
  einschaetzungen: Record<string, string>;
  lernzielIds: string[];
}

/** Liest den Plan. `gesperrt`: Session und Thema sind gesperrt, bis zum Ende der Transaktion ändert ihn niemand anders. */
async function standLesen(tx: AppDb, sessionId: string, gesperrt = true): Promise<Planstand | null> {
  const abfrage = tx.select({ themaId: session.themaId, pfeile: session.lernzielPfeile }).from(session).where(eq(session.id, sessionId));
  const [s] = await (gesperrt ? abfrage.for("update") : abfrage);
  if (!s) return null;
  const schritte = await tx.select().from(schritt).where(eq(schritt.sessionId, sessionId)).orderBy(asc(schritt.nr));
  const ziele = await tx
    .select({ schrittId: schrittLernziel.schrittId, id: schrittLernziel.lernzielId, stelle: schrittLernziel.stelle })
    .from(schrittLernziel)
    .innerJoin(schritt, eq(schritt.id, schrittLernziel.schrittId))
    .where(eq(schritt.sessionId, sessionId))
    .orderBy(asc(schrittLernziel.stelle), asc(schrittLernziel.lernzielId));
  return {
    schritte: schritte.map(({ id, nr, name, voraussetzungen, status, gruppeId }) => ({
      id,
      nr,
      name,
      voraussetzungen,
      status,
      gruppeId,
      lernziele: ziele.filter((z) => z.schrittId === id).map((z) => ({ id: z.id, stelle: z.stelle })),
    })),
    sessionPfeile: s.pfeile,
    thema: s.themaId === null ? null : { id: s.themaId, ...(await themenplanStandLesen(tx, s.themaId, gesperrt)) },
  };
}

async function lernzielIds(tx: AppDb, sessionId: string, themaId: string | null): Promise<string[]> {
  const zeilen = await tx
    .select({ id: lernziel.id })
    .from(lernziel)
    .where(gehoert(lernziel, besitzerInSession(sessionId, themaId)));
  return zeilen.map((z) => z.id);
}

/** Vor `planAendern` aufzurufen, in derselben Transaktion. */
export async function vorherLesen(tx: AppDb, sessionId: string): Promise<Vorher | null> {
  const stand = await standLesen(tx, sessionId);
  if (!stand) return null;
  const zeilen = await tx.select({ id: schritt.id, text: schritt.einschaetzung }).from(schritt).where(eq(schritt.sessionId, sessionId));
  return {
    stand,
    einschaetzungen: Object.fromEntries(zeilen.flatMap((z) => (z.text === null ? [] : [[z.id, z.text]]))),
    lernzielIds: await lernzielIds(tx, sessionId, stand.thema?.id ?? null),
  };
}

/** Hält die Änderung an Turnys Nachricht fest, unter der "Plan geändert" steht. */
export async function aenderungFesthalten(
  tx: AppDb,
  ort: { personId: string; sessionId: string; nachrichtId: string },
  vorher: Vorher,
): Promise<void> {
  const nachher = await standLesen(tx, ort.sessionId);
  if (!nachher) return;
  const bekannt = new Set(vorher.lernzielIds);
  const neueLernziele = (await lernzielIds(tx, ort.sessionId, nachher.thema?.id ?? null)).filter((id) => !bekannt.has(id));
  await tx.insert(planaenderung).values({ ...ort, vorher: vorher.stand, einschaetzungen: vorher.einschaetzungen, nachher, neueLernziele });
}

type Aenderung = typeof planaenderung.$inferSelect;

/** Die Lernzielgruppen, die Turnys Änderung angelegt hat. */
function neueSchritte(a: Aenderung): string[] {
  const alte = new Set(a.vorher.schritte.map((s) => s.id));
  return a.nachher.schritte.map((s) => s.id).filter((id) => !alte.has(id));
}

/** Ob "Rückgängig" nichts verliert, das nach der Änderung kam. */
async function umkehrbar(tx: AppDb, a: Aenderung, jetzt: Planstand | null): Promise<boolean> {
  if (!isDeepStrictEqual(jetzt, a.nachher)) return false;
  const neu = neueSchritte(a);
  if (neu.length > 0) {
    const [gelernt] = await tx.select({ id: nachricht.id }).from(nachricht).where(inArray(nachricht.schrittId, neu)).limit(1);
    if (gelernt) return false;
  }
  if (a.neueLernziele.length > 0) {
    const [geuebt] = await tx.select({ id: versuch.id }).from(versuch).where(inArray(versuch.lernzielId, a.neueLernziele)).limit(1);
    if (geuebt) return false;
  }
  return true;
}

/** Je Nachricht von Turny mit einer Planänderung ihr Stand. */
export async function aenderungenIn(tx: AppDb, sessionId: string): Promise<Map<string, PlanGeaendert>> {
  const alle = await tx.select().from(planaenderung).where(eq(planaenderung.sessionId, sessionId));
  const ergebnis = new Map<string, PlanGeaendert>();
  if (alle.length === 0) return ergebnis;
  const jetzt = await standLesen(tx, sessionId, false);
  for (const a of alle) {
    ergebnis.set(a.nachrichtId, a.rueckgaengigAm !== null ? "zurueckgenommen" : (await umkehrbar(tx, a, jetzt)) ? "rueckgaengig_moeglich" : "fest");
  }
  return ergebnis;
}

/** "Rückgängig": stellt den Plan vor der Änderung her. "veraltet": Seither kam etwas dazu, das verloren ginge. */
export async function aenderungZuruecknehmen(
  tx: AppDb,
  ort: { personId: string; sessionId: string; nachrichtId: string },
): Promise<"ok" | "nicht_gefunden" | "veraltet"> {
  const { personId, sessionId } = ort;
  // Erst sperren, dann die Änderung lesen: Ein zweiter Klick wartet und findet sie zurückgenommen.
  const jetzt = await standLesen(tx, sessionId);
  const [a] = await tx
    .select()
    .from(planaenderung)
    .where(and(eq(planaenderung.sessionId, sessionId), eq(planaenderung.nachrichtId, ort.nachrichtId)));
  if (!a) return "nicht_gefunden";
  if (a.rueckgaengigAm !== null || !(await umkehrbar(tx, a, jetzt))) return "veraltet";

  const { vorher, nachher } = a;
  const heute = nachher.schritte.map((s) => s.id);
  if (heute.length > 0) await tx.delete(schrittLernziel).where(inArray(schrittLernziel.schrittId, heute));
  const neu = neueSchritte(a);
  if (neu.length > 0) await tx.delete(schritt).where(inArray(schritt.id, neu));
  // Die Nummern sind pro Session eindeutig. Erst alle aus dem Weg, dann neu vergeben.
  await tx.update(schritt).set({ nr: sql`-${schritt.nr}` }).where(eq(schritt.sessionId, sessionId));
  for (const { id, lernziele, ...werte } of vorher.schritte) {
    if (heute.includes(id)) await tx.update(schritt).set(werte).where(eq(schritt.id, id));
    else await tx.insert(schritt).values({ id, personId, sessionId, ...werte, einschaetzung: a.einschaetzungen[id] ?? null });
    if (lernziele.length > 0) {
      await tx.insert(schrittLernziel).values(lernziele.map((l) => ({ personId, schrittId: id, lernzielId: l.id, stelle: l.stelle })));
    }
  }
  if (vorher.thema) await themenplanZurueckstellen(tx, personId, vorher.thema.id, vorher.thema);
  await tx
    .update(session)
    .set({ lernzielPfeile: vorher.sessionPfeile, planStand: sql`${session.planStand} + 1` })
    .where(eq(session.id, sessionId));
  // Neue Grundlagen gehen in den Papierkorb, nicht verloren: Die Person kann eine davon behalten wollen.
  for (const id of a.neueLernziele) await inPapierkorbLegen(tx, "lernziel", id);
  await tx.update(planaenderung).set({ rueckgaengigAm: new Date() }).where(eq(planaenderung.id, a.id));
  return "ok";
}
