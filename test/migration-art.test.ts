import { randomUUID } from "node:crypto";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { expect, inject, test } from "vitest";
import { migrieren } from "../src/server/db/migrieren";
import { datenbankLoeschen, sqlAusfuehren } from "./umgebung";
import { testordnerAnlegen } from "../scripts/testablage";

// Ticket 111: Migration 0045 benennt die Art "kurze_antwort" in "antwort_ohne_begruendung" um. Eine Lernhandlung von
// vorher behält ihre Einordnung unter dem neuen Namen.

const MIGRATIONEN = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Kopie des Migrationsordners, die vor `tag` endet. */
function migrationenBis(tag: string): string {
  const ordner = testordnerAnlegen("turned-migrationen-");
  cpSync(MIGRATIONEN, ordner, { recursive: true });
  const pfad = join(ordner, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(pfad, "utf8")) as { entries: { tag: string }[] };
  const ende = journal.entries.findIndex((e) => e.tag === tag);
  expect(ende).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, ende);
  writeFileSync(pfad, JSON.stringify(journal));
  return ordner;
}

test("eine Lernhandlung mit der alten Art heisst danach Antwort ohne Begründung", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenBis("0045_antwort_ohne_begruendung");
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    // Ohne Fremdschlüssel-Prüfung, damit die Zeilen ohne Session und Nachricht auskommen.
    await sqlAusfuehren(
      adminUrl,
      `SET session_replication_role = replica;
       INSERT INTO lernhandlung (person_id, session_id, nachricht_id, weiterleitung, abweichung, lernhandlung, art, eingeordnet_von)
       VALUES ('p1', gen_random_uuid(), gen_random_uuid(), 'antwort', 'keine', 'reaktiv', 'kurze_antwort', 'code'),
              ('p1', gen_random_uuid(), gen_random_uuid(), 'antwort', 'keine', 'proaktiv', 'antwort_mit_begruendung', 'entscheider');`,
    );

    await migrieren(adminUrl);

    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      const { rows } = await c.query<{ lernhandlung: string; art: string }>("SELECT lernhandlung, art FROM lernhandlung ORDER BY lernhandlung");
      expect(rows).toEqual([
        { lernhandlung: "proaktiv", art: "antwort_mit_begruendung" },
        { lernhandlung: "reaktiv", art: "antwort_ohne_begruendung" },
      ]);
    } finally {
      await c.end();
    }
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
