import { Hono } from "hono";
import { asc, sql } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { aktivitaet, session, thema } from "./db/schema";
import { type Angemeldet } from "./http";
import { aktivitaetMeldenSchema, type Aktivitaet, type Fehler } from "../shared/schemas";

/**
 * Aktive Minuten, Ticket 37 (04-oberflaeche.md, "Heatmap"). Die Oberfläche meldet mit POST, dass die laufende Minute
 * zählt; seit Ticket 172, weil eine Session oder das Wiederholen offen und nicht pausiert ist, siehe
 * src/web/aktiveMinuten.ts. Welche Minute das ist, setzt der Server nach seiner Uhr, so
 * zählt keine Minute doppelt und keine aus der Zukunft. 204 auch, wenn die Minute schon zählte.
 * Ticket 38: Mit `{ lernen: true }` lag die Minute in einer Session oder beim Wiederholen und zählt für die Streak.
 * Ticket 167: `sessionId` nennt die offene Session, ihre Minuten zeigt die Themenseite.
 * Ticket 661: `themaId` nennt das Thema der Karte beim Wiederholen, für das Planungsziel.
 * Die Anmeldung prüft der Webserver davor, er hängt diese Wege unter /api ein.
 */
export function aktivitaetRouten(db: Datenbank) {
  const geschuetzt = new Hono<Angemeldet>();
  geschuetzt.post("/aktivitaet", async (c) => {
    const { personId } = c.var;
    // Ohne Body zählt die Minute nur für die Heatmap. Mit `lernen` auch für die Streak (Ticket 38).
    const roh: unknown = await c.req.json().catch(() => ({}));
    const eingabe = aktivitaetMeldenSchema.safeParse(roh ?? {});
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { lernen, sessionId, themaId } = eingabe.data;
    await alsPerson(db, personId, (tx) => {
      // Ticket 167: Die Row-Level Security zeigt nur eigene Sessions. Eine fremde oder unbekannte bleibt darum leer.
      const eigeneSession = sessionId ? sql`(SELECT ${session.id} FROM ${session} WHERE ${session.id} = ${sessionId})` : null;
      const eigenesThema = themaId ? sql`(SELECT ${thema.id} FROM ${thema} WHERE ${thema.id} = ${themaId})` : null;
      const neu = tx
        .insert(aktivitaet)
        .values({ personId, minute: sql`date_trunc('minute', now())`, lernen, sessionId: eigeneSession, themaId: eigenesThema });
      // Eine Minute, die schon zählte, wird höchstens zur Lernminute, nie zurück. Ihre Session bleibt, bis eine neue kommt.
      return lernen
        ? neu.onConflictDoUpdate({
            target: [aktivitaet.personId, aktivitaet.minute],
            set: { lernen: true, sessionId: sql`coalesce(excluded.session_id, ${aktivitaet.sessionId})`, themaId: sql`coalesce(excluded.thema_id, ${aktivitaet.themaId})` },
          })
        : neu.onConflictDoNothing();
    });
    return c.body(null, 204);
  });
  geschuetzt.get("/aktivitaet", async (c) => {
    const zeilen = await alsPerson(db, c.var.personId, (tx) =>
      tx.select({ minute: aktivitaet.minute }).from(aktivitaet).orderBy(asc(aktivitaet.minute)),
    );
    return c.json<Aktivitaet>({ minuten: zeilen.map((z) => z.minute.toISOString()) });
  });
  return geschuetzt;
}
