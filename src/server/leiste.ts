import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { leistenplatz } from "./db/schema";
import type { Angemeldet } from "./http";
import { leisteReihenfolgeSetzenSchema, type LeisteReihenfolge } from "../shared/schemas";
import { eingabeLesen } from "./http";

/**
 * Ticket 251: die Reihenfolge von Themen, eigenen Notizen, Dokumenten und Sessions im Reiter "Ordner", gesetzt mit der
 * Maus. Sie gilt nur dort. Ordner haben ihre eigene Reihenfolge, siehe ordner.ts.
 */
export function leisteRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  routen.get("/leiste/reihenfolge", async (c) => {
    const zeilen = await alsPerson(db, c.var.personId, (tx) =>
      tx.select({ id: leistenplatz.eintragId, platz: leistenplatz.platz }).from(leistenplatz),
    );
    return c.json<LeisteReihenfolge>(Object.fromEntries(zeilen.map((z) => [z.id, z.platz])));
  });

  // Setzt die Plätze von Geschwistern. Plätze anderer Einträge bleiben.
  routen.put("/leiste/reihenfolge", async (c) => {
    const eingabe = await eingabeLesen(c, leisteReihenfolgeSetzenSchema);
    const { personId } = c.var;
    await alsPerson(db, personId, (tx) =>
      tx
        .insert(leistenplatz)
        .values(eingabe.ids.map((eintragId, i) => ({ personId, eintragId, platz: i + 1 })))
        .onConflictDoUpdate({ target: [leistenplatz.personId, leistenplatz.eintragId], set: { platz: sql`excluded.platz` } }),
    );
    return c.body(null, 204);
  });

  return routen;
}
