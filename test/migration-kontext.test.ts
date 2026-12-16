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

// Ticket 174: Migration 0077 überträgt die Abwahl "material" aus session.kontext_aus auf jedes Dokument der Session.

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

test("war Material abgewählt, sind danach alle Dokumente der Session aus, sonst an", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenBis("0080_dokumente_im_kontext");
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    const sessionZeile = (id: string, aus: string) =>
      `INSERT INTO session (id, person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler, kontext_aus)
       VALUES ('${id}', 'p1', 'S', 'wiederholen', 'verstehen', 'standard', 'schritt', 'strikt', '{}', '${aus}');`;
    const verbunden = (session: string, dokument: string) =>
      `INSERT INTO dokument (id, person_id, art, dateiname, seitenzahl, nicht_vertraulich_am, nicht_vertraulich_fassung)
       VALUES ('${dokument}', 'p1', 'text', 'a.txt', 1, now(), 'f');
       INSERT INTO session_dokument (person_id, session_id, dokument_id) VALUES ('p1', '${session}', '${dokument}');`;
    const [abgewaehlt, normal] = [randomUUID(), randomUUID()];
    await sqlAusfuehren(
      adminUrl,
      `SET session_replication_role = replica;
       INSERT INTO person (id, username, name, email) VALUES ('p1', 'jana', 'Jana', 'jana@example.org');
       ${sessionZeile(abgewaehlt, "{thema,material}")}
       ${sessionZeile(normal, "{gespraech}")}
       ${verbunden(abgewaehlt, randomUUID())}
       ${verbunden(abgewaehlt, randomUUID())}
       ${verbunden(normal, randomUUID())}`,
    );

    await migrieren(adminUrl);

    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      const { rows } = await c.query<{ session_id: string; zustand: string }>("SELECT session_id, zustand FROM session_dokument");
      expect(rows.filter((r) => r.session_id === abgewaehlt).map((r) => r.zustand)).toEqual(["aus", "aus"]);
      expect(rows.filter((r) => r.session_id === normal).map((r) => r.zustand)).toEqual(["an"]);
    } finally {
      await c.end();
    }
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
