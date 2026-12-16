import { createHash, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { expect, inject, test } from "vitest";
import { migrieren } from "../src/server/db/migrieren";
import { ablageImOrdner, ablageUmziehen } from "../src/server/dokumente/ablage";
import { datenbankLoeschen, sqlAusfuehren } from "./umgebung";
import { testordnerAnlegen } from "../scripts/testablage";

// Ticket 75: Vor Migration 0035 lag jede Datei unter Person und Fingerabdruck, zwei Uploads derselben Datei teilten
// sich eine. Beim Start zieht jede Datei zu jedem ihrer Dokumente um, wie in src/server/index.ts.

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

const fingerabdruck = (daten: string) => createHash("sha256").update(daten).digest("hex");

test("jede Datei zieht beim Start zu jedem ihrer Dokumente um, auch zweimal gestartet, und keine geht verloren", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenBis("0035_dokument_eigene_datei");
  const ordner = testordnerAnlegen("turned-test-ablage-");
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    const thema = randomUUID();
    const [skriptA, skriptB, notizen, gescheitert] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const dokument = (id: string, fp: string) =>
      `INSERT INTO dokument (id, person_id, thema_id, art, dateiname, fingerabdruck, seitenzahl, nicht_vertraulich_am, nicht_vertraulich_fassung)
       VALUES ('${id}', 'p1', '${thema}', 'text', 'd.txt', '${fp}', 1, now(), 'f');`;
    await sqlAusfuehren(
      adminUrl,
      `INSERT INTO person (id, username, name, email) VALUES ('p1', 'jana', 'Jana', 'jana@example.org');
       INSERT INTO thema (id, person_id, name, zweck) VALUES ('${thema}', 'p1', 'Herz', 'praxis');
       ${dokument(skriptA, fingerabdruck("Skript"))}
       ${dokument(skriptB, fingerabdruck("Skript"))}
       ${dokument(notizen, fingerabdruck("Notizen"))}
       ${dokument(gescheitert, fingerabdruck("Nie gespeichert"))}`,
    );
    // So lagen die Dateien vor Ticket 75: eine pro Person und Fingerabdruck.
    mkdirSync(join(ordner, "p1"));
    writeFileSync(join(ordner, "p1", fingerabdruck("Skript")), "Skript");
    writeFileSync(join(ordner, "p1", fingerabdruck("Notizen")), "Notizen");

    // Zweimal vor der Migration, wie nach einem Absturz mitten im Umzug, und einmal danach.
    await ablageUmziehen({ ordner, verwaltungUrl: adminUrl });
    await ablageUmziehen({ ordner, verwaltungUrl: adminUrl });
    await migrieren(adminUrl);
    await ablageUmziehen({ ordner, verwaltungUrl: adminUrl });

    const ablage = ablageImOrdner(ordner);
    const text = async (id: string) => new TextDecoder().decode(await ablage.lesen("p1", id));
    expect([await text(skriptA), await text(skriptB), await text(notizen)]).toEqual(["Skript", "Skript", "Notizen"]);
    expect(readdirSync(join(ordner, "p1")).sort()).toEqual([skriptA, skriptB, notizen].sort());
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    rmSync(ordner, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
