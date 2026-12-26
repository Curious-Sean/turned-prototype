import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, schritt, schrittLernziel, session } from "./db/schema";
import { anstehendesLernziel } from "./steuerung";
import { versucheIn } from "./versuch";

/**
 * Ticket 173: Die Person setzt oder entfernt auf der Themenseite den Haken "Kann ich" bei einem Lernziel. Wie im Mockup
 * (`TL.toggleSelf`) gilt danach in jeder offenen Session mit diesem Lernziel im Plan:
 * - Setzen: Ein offener oder laufender Schritt, dessen Lernziele alle erledigt sind, ist erledigt. Erledigt heisst
 *   abgehakt, mit Stand "ohne Hilfe später" oder in der Session abgeschlossen. Lief der Schritt, beginnt der nächste
 *   offene mit der Einschätzung, nach dem letzten die Nacherzählung, wie `TL.nextTeil` im Mockup.
 * - Entfernen: Ein Schritt, den der Haken erledigt hat, bevor die Session ihn behandelte, ist wieder offen, sobald eines
 *   seiner Lernziele nicht mehr erledigt ist. Nur er trägt `selbst`. Einen Schritt, der schon lief, öffnet der Haken
 *   nicht wieder (Kriterium 3 von Ticket 173).
 * Offen ist eine Session, solange sie nicht abgeschlossen ist und das Abschliessen nicht begonnen hat.
 */
export async function schritteNachHaken(tx: AppDb, lernzielId: string, an: boolean): Promise<void> {
  const betroffen = (
    await tx
      .select({ id: schritt.id, sessionId: schritt.sessionId, status: schritt.status, selbst: schritt.selbst })
      .from(schrittLernziel)
      .innerJoin(schritt, eq(schritt.id, schrittLernziel.schrittId))
      .innerJoin(session, eq(session.id, schritt.sessionId))
      .where(and(eq(schrittLernziel.lernzielId, lernzielId), ne(session.status, "abgeschlossen"), isNull(session.abschliessenAm)))
  )
    // Offene Schritte zuerst: Endet danach der laufende, beginnt nur ein Schritt, der offen bleibt.
    .sort((a, b) => Number(a.status === "laeuft") - Number(b.status === "laeuft"));
  for (const s of betroffen) {
    const erledigen = an && (s.status === "offen" || s.status === "laeuft");
    const oeffnen = !an && s.status === "erledigt" && s.selbst;
    if (!erledigen && !oeffnen) continue;
    const fertig = await alleErledigt(tx, s.id, s.sessionId);
    if (erledigen && fertig) {
      await tx.update(schritt).set({ status: "erledigt", selbst: s.status === "offen" }).where(eq(schritt.id, s.id));
      if (s.status === "laeuft") await naechsterSchritt(tx, s.sessionId);
    }
    if (oeffnen && !fertig) await tx.update(schritt).set({ status: "offen", selbst: false }).where(eq(schritt.id, s.id));
  }
}

/** Alle Lernziele des Schritts sind erledigt, siehe `schritteNachHaken`. Ein Schritt ohne Lernziele ist es nie. */
async function alleErledigt(tx: AppDb, schrittId: string, sessionId: string): Promise<boolean> {
  const lernziele = (
    await tx
      .select({ nr: lernziel.nr, stand: lernziel.stand, ausKontextEntfernt: lernziel.ausKontextEntfernt })
      .from(schrittLernziel)
      .innerJoin(lernziel, eq(lernziel.id, schrittLernziel.lernzielId))
      .where(eq(schrittLernziel.schrittId, schrittId))
  )
    // Wie `lernzieleDesSchritts`: Ein aus dem Kontext entferntes Lernziel zählt im Schritt nicht.
    .filter((l) => !l.ausKontextEntfernt);
  if (lernziele.length === 0) return false;
  const versuche = await versucheIn(tx, sessionId);
  return lernziele.every(
    (l) => l.stand === "unaided" || l.stand === "retained" || anstehendesLernziel([{ kurznummer: `L${String(l.nr)}`, stand: l.stand }], versuche) === null,
  );
}

/** Der nächste offene Schritt des Plans läuft. Ist keiner mehr offen, folgt die Nacherzählung (Ticket 27). */
async function naechsterSchritt(tx: AppDb, sessionId: string): Promise<void> {
  const [naechster] = await tx
    .select({ id: schritt.id })
    .from(schritt)
    .where(and(eq(schritt.sessionId, sessionId), eq(schritt.status, "offen")))
    .orderBy(asc(schritt.nr))
    .limit(1);
  if (naechster) await tx.update(schritt).set({ status: "laeuft" }).where(eq(schritt.id, naechster.id));
  else await tx.update(session).set({ abschliessenAm: sql`coalesce(${session.abschliessenAm}, now())` }).where(eq(session.id, sessionId));
}
