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

// Ticket 52: Migration 0027 macht früher eingelesene .txt und .md zu Text. .vtt und .srt bleiben Transkripte.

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

test("früher eingelesene .txt und .md gelten nach der Migration als Text, .vtt, .srt und PDF bleiben", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenBis("0027_text_transkript");
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    const thema = randomUUID();
    const dokument = (datei: string, art: string) =>
      `INSERT INTO dokument (person_id, thema_id, art, dateiname, fingerabdruck, seitenzahl, nicht_vertraulich_am, nicht_vertraulich_fassung)
       VALUES ('p1', '${thema}', '${art}', '${datei}', '${datei}', 1, now(), 'f');`;
    await sqlAusfuehren(
      adminUrl,
      `INSERT INTO person (id, username, name, email) VALUES ('p1', 'jana', 'Jana', 'jana@example.org');
       INSERT INTO thema (id, person_id, name, zweck) VALUES ('${thema}', 'p1', 'Herz', 'praxis');
       ${dokument("notizen.txt", "transkript")}
       ${dokument("Vorlesung.MD", "transkript")}
       ${dokument("v.vtt", "transkript")}
       ${dokument("v.srt", "transkript")}
       ${dokument("s.pdf", "pdf")}`,
    );

    await migrieren(adminUrl);

    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      const { rows } = await c.query<{ dateiname: string; art: string; zeitstempelformat: string | null }>(
        "SELECT dateiname, art, zeitstempelformat FROM dokument ORDER BY dateiname",
      );
      expect(rows).toEqual([
        { dateiname: "Vorlesung.MD", art: "text", zeitstempelformat: null },
        { dateiname: "notizen.txt", art: "text", zeitstempelformat: null },
        { dateiname: "s.pdf", art: "pdf", zeitstempelformat: null },
        { dateiname: "v.srt", art: "transkript", zeitstempelformat: null },
        { dateiname: "v.vtt", art: "transkript", zeitstempelformat: null },
      ]);
    } finally {
      await c.end();
    }
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
