import pg from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { poolOeffnen } from "./pool";
import * as schema from "./schema";

export type AppDb = NodePgDatabase<typeof schema>;

/**
 * Verbindungen als Rolle turned_app. Dort gilt Row-Level Security:
 * Jede Abfrage läuft über `alsPerson` und sieht nur Zeilen dieser Person.
 * Die Verbindungen von Better Auth hält `authErstellen` für sich.
 */
export interface Datenbank {
  pool: pg.Pool;
  schliessen: () => Promise<void>;
}

/** `appUrl` meldet sich als turned_app an, siehe `rollenFreischalten`. */
export function datenbankVerbinden(appUrl: string): Datenbank {
  return poolOeffnen(appUrl);
}

/** Führt `arbeit` in einer Transaktion aus, in der nur Zeilen von `personId` sichtbar sind. */
export async function alsPerson<T>(
  db: Datenbank,
  personId: string,
  arbeit: (tx: AppDb) => Promise<T>,
): Promise<T> {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('turned.person_id', $1, true)", [personId]);
    const ergebnis = await arbeit(drizzle(client, { schema }));
    await client.query("COMMIT");
    return ergebnis;
  } catch (fehler) {
    await client.query("ROLLBACK");
    throw fehler;
  } finally {
    client.release();
  }
}
