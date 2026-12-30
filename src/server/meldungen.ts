import { Hono } from "hono";
import type { Datenbank } from "./db/client";
import { type Angemeldet, eingabeLesen } from "./http";
import { meldungEntwicklungSchema, type Fehler, type MeldungEntwicklung } from "../shared/schemas";

/** Ticket 367: Anhänge von Meldungen aus der Zeit vor Ticket 693 löscht der Server 90 Tage nach der Meldung. */
export const ANHANG_TAGE = 90;

/** Löscht die Anhänge aller Meldungen, die `jetzt` mindestens 90 Tage zurückliegen. Die Meldung selbst bleibt. */
export async function meldungAnhaengeAufraeumen({ db, jetzt = new Date() }: { db: Datenbank; jetzt?: Date }): Promise<void> {
  const grenze = new Date(jetzt.getTime() - ANHANG_TAGE * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const client = await db.pool.connect();
  try {
    await client.query("SELECT meldung_anhaenge_loeschen($1::date)", [grenze]);
  } finally {
    client.release();
  }
}

/**
 * POST /api/meldungen/entwicklung: Meldungen gehen nur an die Entwicklung von Turned (Tickets 663 und 693). Der Server reicht
 * weiter, was die Person im Fenster gelesen hat, und speichert es nicht.
 */
export function meldungenRouten({ anEntwicklung }: { anEntwicklung: (m: MeldungEntwicklung) => Promise<boolean> }) {
  return new Hono<Angemeldet>().post("/meldungen/entwicklung", async (c) => {
    const eingabe = await eingabeLesen(c, meldungEntwicklungSchema);
    return (await anEntwicklung(eingabe)) ? c.body(null, 204) : c.json<Fehler>({ code: "entwicklung_nicht_erreicht" }, 502);
  });
}
