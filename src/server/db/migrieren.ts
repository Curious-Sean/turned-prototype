import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { mitschriftenUmziehen } from "./mitschriften-umziehen";

const MIGRATIONEN = fileURLToPath(new URL("../../../drizzle", import.meta.url));

/**
 * Spielt alle Migrationen ein. Läuft als Eigentümer der Datenbank, nicht als turned_app. Danach zieht es Daten um, die
 * sich nicht in SQL umziehen lassen (Ticket 204).
 */
export async function migrieren(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONEN });
    await mitschriftenUmziehen(client);
  } finally {
    await client.end();
  }
}
