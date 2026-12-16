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

// Ticket 218: Die Migration zum gemeinsamen Plan legt lernziel_grundlage in lernzielplan zusammen. Der bearbeitete Plan
// einer Person bleibt, die Pfeile aus den Grundlagen werden Turnys Vorschlag.

const MIGRATIONEN = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Kopie des Migrationsordners, die vor der Migration zum gemeinsamen Plan endet. */
function migrationenDavor(): string {
  const ordner = testordnerAnlegen("turned-migrationen-");
  cpSync(MIGRATIONEN, ordner, { recursive: true });
  const pfad = join(ordner, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(pfad, "utf8")) as { entries: { tag: string }[] };
  const ende = journal.entries.findIndex((e) => e.tag.endsWith("_gemeinsamer_plan"));
  expect(ende).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, ende);
  writeFileSync(pfad, JSON.stringify(journal));
  return ordner;
}

const L1 = "00000000-0000-4000-8000-000000000001";
const L2 = "00000000-0000-4000-8000-000000000002";
const L3 = "00000000-0000-4000-8000-000000000003";
const L4 = "00000000-0000-4000-8000-000000000004";

test("ein bearbeiteter Plan bleibt, die Grundlagen werden Turnys Vorschlag und der Plan jedes anderen Themas", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenDavor();
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    // Thema "bearbeitet": L1 ist Grundlage von L2, die Person hat den Pfeil umgedreht. Thema "unberuehrt": L3 ist
    // Grundlage von L4, niemand hat den Plan geändert.
    await sqlAusfuehren(
      adminUrl,
      `INSERT INTO person (id, username, name, email) VALUES ('p1', 'jana', 'Jana', 'jana@example.org');
       INSERT INTO thema (id, person_id, name, zweck) VALUES
         ('10000000-0000-4000-8000-000000000001', 'p1', 'bearbeitet', 'pruefung'),
         ('10000000-0000-4000-8000-000000000002', 'p1', 'unberuehrt', 'pruefung');
       INSERT INTO lernziel (id, person_id, thema_id, nr, wortlaut, denkstufe) VALUES
         ('${L1}', 'p1', '10000000-0000-4000-8000-000000000001', 1, 'a', 'remember'),
         ('${L2}', 'p1', '10000000-0000-4000-8000-000000000001', 2, 'b', 'remember'),
         ('${L3}', 'p1', '10000000-0000-4000-8000-000000000002', 1, 'c', 'remember'),
         ('${L4}', 'p1', '10000000-0000-4000-8000-000000000002', 2, 'd', 'remember');
       INSERT INTO lernziel_grundlage (person_id, lernziel_id, grundlage_id) VALUES ('p1', '${L2}', '${L1}'), ('p1', '${L4}', '${L3}');
       INSERT INTO lernzielplan (person_id, thema_id, schritte, pfeile) VALUES
         ('p1', '10000000-0000-4000-8000-000000000001', '{"${L1}": 2, "${L2}": 1}', '[{"von": "${L2}", "nach": "${L1}"}]');`,
    );

    await migrieren(adminUrl);

    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      const { rows } = await c.query<{ name: string; schritte: unknown; pfeile: unknown; vorschlag_schritte: unknown; vorschlag_pfeile: unknown }>(
        `SELECT t.name, p.schritte, p.pfeile, p.vorschlag_schritte, p.vorschlag_pfeile
           FROM lernzielplan p JOIN thema t ON t.id = p.thema_id ORDER BY t.name`,
      );
      expect(rows).toEqual([
        {
          name: "bearbeitet",
          schritte: { [L1]: 2, [L2]: 1 },
          pfeile: [{ von: L2, nach: L1 }],
          vorschlag_schritte: null,
          vorschlag_pfeile: [{ von: L1, nach: L2 }],
        },
        {
          name: "unberuehrt",
          schritte: null,
          pfeile: [{ von: L3, nach: L4 }],
          vorschlag_schritte: null,
          vorschlag_pfeile: [{ von: L3, nach: L4 }],
        },
      ]);
    } finally {
      await c.end();
    }
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
