import { asc, eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, session } from "./db/schema";
import { gehoert, type Besitzer } from "./lernziel-besitz";
import { pfeileGeaendert, themenplanLesen, turnyPlantEin, turnySetztThemenpfeile } from "./themenplan";
import { aufloesen, type Pfeil } from "../shared/lernzielplan";

// Ticket 737: die Pfeile "Grundlage von" zwischen Lernzielen, egal wem die Lernziele gehören. Mit Thema stehen sie im Plan
// des Themas (`themenplan.ts`), ohne Thema in `session.lernziel_pfeile` (Ticket 377). Nur dieses Modul unterscheidet das.

/** Die geltenden Pfeile, nur zwischen Lernzielen, die dem Besitzer gehören. */
export async function pfeileLesen(tx: AppDb, besitzer: Besitzer): Promise<Pfeil[]> {
  if ("themaId" in besitzer) return (await themenplanLesen(tx, besitzer.themaId)).plan.pfeile;
  const [s] = await tx.select({ pfeile: session.lernzielPfeile }).from(session).where(eq(session.id, besitzer.sessionId));
  const ziele = await tx.select({ id: lernziel.id }).from(lernziel).where(gehoert(lernziel, besitzer)).orderBy(asc(lernziel.nr));
  return aufloesen(ziele.map((z) => z.id), { schritte: null, pfeile: s?.pfeile ?? [], gruppen: [] }).pfeile;
}

/** Turny entfernt und setzt Pfeile (Tickets 378 und 381). Pfeile auf sich selbst und doppelte fallen weg. */
export async function turnySetztPfeile(tx: AppDb, personId: string, besitzer: Besitzer, setzen: Pfeil[], entfernen: Pfeil[] = []): Promise<void> {
  if (setzen.length === 0 && entfernen.length === 0) return;
  if ("themaId" in besitzer) {
    await turnySetztThemenpfeile(tx, personId, besitzer.themaId, setzen, entfernen);
    return;
  }
  const { sessionId } = besitzer;
  const [s] = await tx.select({ pfeile: session.lernzielPfeile }).from(session).where(eq(session.id, sessionId)).for("update");
  await tx.update(session).set({ lernzielPfeile: pfeileGeaendert(s?.pfeile ?? [], setzen, entfernen) }).where(eq(session.id, sessionId));
}

/** Neue Grundlagen mit ihren Pfeilen. Im Thema bekommen sie dazu einen Platz im gemeinsamen Plan (Ticket 218). */
export async function neueGrundlagenEintragen(tx: AppDb, personId: string, besitzer: Besitzer, neu: string[], pfeile: Pfeil[]): Promise<void> {
  if ("themaId" in besitzer) await turnyPlantEin(tx, personId, besitzer.themaId, neu, pfeile);
  else await turnySetztPfeile(tx, personId, besitzer, pfeile);
}
