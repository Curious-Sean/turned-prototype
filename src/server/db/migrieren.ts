import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const MIGRATIONEN = fileURLToPath(new URL("../../../drizzle", import.meta.url));

/** Spielt alle Migrationen ein. Läuft als Eigentümer der Datenbank, nicht als turned_app. */
export async function migrieren(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONEN });
  } finally {
    await client.end();
  }
}
