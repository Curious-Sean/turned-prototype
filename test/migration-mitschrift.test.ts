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

// Ticket 204, ADR 0009: Nach Migration 0111 zieht `mitschriftenUmziehen` jede Mitschrift aus mitschrift_block in eine
// Notiz um, ohne Verlust. Frühere Änderungen des Systems lassen sich danach weiter rückgängig machen.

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

test("jede Mitschrift wird eine Notiz mit drei Abschnitten, Einträge, Markierung und Änderungen bleiben", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenBis("0111_mitschrift_als_notiz");
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    const [session, mitschrift, konzept, fakt] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sqlAusfuehren(
      adminUrl,
      `INSERT INTO person (id, username, name, email) VALUES ('p1', 'jana', 'Jana', 'jana@example.org');
       INSERT INTO session (id, person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
       VALUES ('${session}', 'p1', 'S', 'wiederholen', 'verstehen', 'standard', 'schritt', 'strikt', '{}');
       INSERT INTO mitschrift (id, person_id, session_id, gesperrt) VALUES ('${mitschrift}', 'p1', '${session}', true);
       INSERT INTO mitschrift_block (id, person_id, mitschrift_id, abschnitt, inhalt, reihenfolge, angehaengt) VALUES
         ('${konzept}', 'p1', '${mitschrift}', 'konzepte', E'### Nachlast\\n- ACE-Hemmer senken sie\\n\\n\`\`\`mermaid\\ngraph TD\\nA-->B\\n\`\`\`', 1, false),
         ('${fakt}', 'p1', '${mitschrift}', 'fakten', E'Die Vorlast ist die Füllung.', 1, true);
       INSERT INTO aenderung (person_id, mitschrift_id, block_id, vorher, nachher) VALUES
         ('p1', '${mitschrift}', '${konzept}', E'### Nachlast\\n- alt', E'### Nachlast\\n- ACE-Hemmer senken sie\\n\\n\`\`\`mermaid\\ngraph TD\\nA-->B\\n\`\`\`'),
         ('p1', '${mitschrift}', '${konzept}', NULL, E'### Nachlast\\n- alt');`,
    );

    await migrieren(adminUrl);
    // Ein zweiter Lauf, etwa beim nächsten Start, ändert nichts.
    await migrieren(adminUrl);

    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      const { rows: notizen } = await c.query<{ inhalt: { id: string; type: string; props: Record<string, unknown> }[]; markdown: string }>(
        "SELECT inhalt, markdown FROM notiz WHERE mitschrift_id = $1",
        [mitschrift],
      );
      expect(notizen).toHaveLength(1);
      const [n] = notizen;
      expect(n?.inhalt.map((b) => b.type)).toEqual([
        "mitschriftAbschnitt",
        "mitschriftAbschnitt",
        "heading",
        "bulletListItem",
        "diagramm",
        "mitschriftAbschnitt",
        "paragraph",
      ]);
      expect(n?.inhalt[2]?.id).toBe(konzept);
      expect(n?.inhalt[4]?.props).toEqual({ mermaid: "graph TD\nA-->B" });
      expect(n?.markdown).toBe(
        "## Fähigkeiten\n\n## Konzepte\n\n### Nachlast\n\n- ACE-Hemmer senken sie\n\n```mermaid\ngraph TD\nA-->B\n```\n\n## Fakten\n\nDie Vorlast ist die Füllung.",
      );
      const { rows: m } = await c.query<{ anfaenge: string[]; angehaengt: string[] }>("SELECT anfaenge, angehaengt FROM mitschrift WHERE id = $1", [mitschrift]);
      expect(m[0]).toEqual({ anfaenge: [konzept, fakt], angehaengt: [fakt] });
      const { rows: aenderungen } = await c.query<{ anker: string; vorher: string | null; bloecke_vorher: unknown[] | null; bloecke_nachher: { id: string }[] }>(
        "SELECT anker, vorher, bloecke_vorher, bloecke_nachher FROM aenderung WHERE mitschrift_id = $1 ORDER BY vorher NULLS FIRST",
        [mitschrift],
      );
      // Die jüngere Änderung zeigt auf die Blöcke im Inhalt, ihre Fassung davor ist die Fassung nach der älteren.
      const [angelegt, geaendert] = aenderungen;
      expect(geaendert?.anker).toBe(konzept);
      expect(geaendert?.bloecke_nachher).toEqual(n?.inhalt.slice(2, 5));
      expect(geaendert?.bloecke_vorher).toEqual(angelegt?.bloecke_nachher);
      expect(angelegt?.bloecke_vorher).toBeNull();
    } finally {
      await c.end();
    }
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
