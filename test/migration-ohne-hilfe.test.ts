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

// Ticket 84: Migration 0086 leitet "ohne Hilfe" bestehender Zeilen neu ab (03-lernablauf.md, "Ohne Hilfe sofort oder
// später"). Ein Versuch ist ohne Hilfe sofort, wenn seine Kette mit einer Lernzielfrage begann und Turny vorher im Schritt
// erklärt hat, ohne "Kann ich schon" dazwischen. Lernziel und Konzept folgen ihrem letzten Versuch, ausser das senkte
// einen Stand ohne Hilfe später. Was sich nicht ableiten lässt, bleibt ohne Hilfe später.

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

const S1 = randomUUID(); // Schritt mit Erklärung um 10:00
const S2 = randomUUID(); // Schritt ohne Erklärung
const S3 = randomUUID(); // Schritt mit Erklärung um 11:00 und "Kann ich schon" um 11:02
const SESSION = randomUUID();
const SKIP = randomUUID();
const L = { nachErklaerung: randomUUID(), ohneErklaerung: randomUUID(), abfrage: randomUUID(), kannIchSchon: randomUUID(), schonSpaeter: randomUUID(), nacherzaehlt: randomUUID(), selbst: randomUUID() };
const K = { nachErklaerung: randomUUID(), schonSpaeter: randomUUID() };
const V = { a: randomUUID(), wurzel: randomUUID(), schleife: randomUUID(), abfrage: randomUUID(), ohne: randomUUID(), skip: randomUUID(), frueh: randomUUID(), spaet: randomUUID(), nach: randomUUID(), selbst: randomUUID() };

function versuch(id: string, art: string, schritt: string, lernziel: string | null, gestellt: string, stand: string | null, ursprung: string | null = null) {
  const zeit = (t: string) => `'2026-12-10 ${t}+00'`;
  return `('${id}', 'p1', '${SESSION}', '${schritt}', '${art}', 'Frage', ${lernziel ? `'${lernziel}'` : "NULL"}, ${zeit(gestellt)}, ${zeit(gestellt)}, ${stand ? `'${stand}'` : "NULL"}, ${ursprung ? `'${ursprung}'` : "NULL"})`;
}

test("bestehende Zeilen mit ohne Hilfe werden nach der Art der Frage neu abgeleitet", async () => {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name}`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  const vorher = migrationenBis("0086_ohne_hilfe_sofort");
  try {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    try {
      await migrate(drizzle(client), { migrationsFolder: vorher });
    } finally {
      await client.end();
    }
    // Ohne Fremdschlüssel-Prüfung, damit die Zeilen ohne Session, Thema und Schritt auskommen.
    await sqlAusfuehren(
      adminUrl,
      `SET session_replication_role = replica;
       INSERT INTO nachricht (person_id, session_id, schritt_id, rolle, text, art, zeitpunkt) VALUES
         ('p1', '${SESSION}', '${S1}', 'turny', 'Erklärung', 'erklaerung', '2026-12-10 10:00+00'),
         ('p1', '${SESSION}', '${S3}', 'turny', 'Erklärung', 'erklaerung', '2026-12-10 11:00+00');
       INSERT INTO nachricht (id, person_id, session_id, schritt_id, rolle, text, art, zeitpunkt) VALUES
         ('${SKIP}', 'p1', '${SESSION}', '${S3}', 'person', 'Frage übersprungen', 'lernzielfrage', '2026-12-10 11:02+00');
       INSERT INTO ueberspringen (person_id, session_id, nachricht_id, art, gruende) VALUES
         ('p1', '${SESSION}', '${SKIP}', 'lernzielfrage', '{kann_ich_schon}');
       INSERT INTO lernziel (id, person_id, thema_id, nr, wortlaut, denkstufe, stand, stand_vor_selbst) VALUES
         ('${L.nachErklaerung}', 'p1', gen_random_uuid(), 1, 'L', 'remember', 'unaided', NULL),
         ('${L.ohneErklaerung}', 'p1', gen_random_uuid(), 2, 'L', 'remember', 'unaided', NULL),
         ('${L.abfrage}', 'p1', gen_random_uuid(), 3, 'L', 'remember', 'unaided', NULL),
         ('${L.kannIchSchon}', 'p1', gen_random_uuid(), 4, 'L', 'remember', 'unaided', NULL),
         ('${L.schonSpaeter}', 'p1', gen_random_uuid(), 5, 'L', 'remember', 'unaided', NULL),
         ('${L.nacherzaehlt}', 'p2', gen_random_uuid(), 6, 'L', 'remember', 'unaided', NULL),
         ('${L.selbst}', 'p1', gen_random_uuid(), 7, 'L', 'remember', 'selbst', 'unaided');
       INSERT INTO versuch (id, person_id, session_id, schritt_id, art, frage, lernziel_id, gestellt_am, beantwortet_am, stand_danach, ursprung_id) VALUES
         ${[
           versuch(V.a, "lernzielfrage", S1, L.nachErklaerung, "10:05", "unaided"),
           versuch(V.wurzel, "lernzielfrage", S1, null, "10:06", "hinted"),
           versuch(V.schleife, "schleife", S1, null, "10:07", "unaided", V.wurzel),
           versuch(V.abfrage, "abfrage", S1, L.abfrage, "10:08", "unaided"),
           versuch(V.ohne, "lernzielfrage", S2, L.ohneErklaerung, "10:09", "unaided"),
           versuch(V.skip, "lernzielfrage", S3, L.kannIchSchon, "11:03", "unaided"),
           versuch(V.frueh, "abfrage", S1, L.schonSpaeter, "09:00", "unaided"),
           versuch(V.spaet, "lernzielfrage", S1, L.schonSpaeter, "10:10", "unaided"),
           versuch(V.nach, "lernzielfrage", S1, L.nacherzaehlt, "10:11", "unaided"),
           versuch(V.selbst, "lernzielfrage", S1, L.selbst, "10:12", "unaided"),
         ].join(",\n")};
       UPDATE versuch SET person_id = 'p2' WHERE id = '${V.nach}';
       INSERT INTO nacherzaehlung (person_id, session_id, text, bewertung, zeitpunkt) VALUES
         ('p2', '${SESSION}', 'Nacherzählt', '[]', '2026-12-10 12:00+00');
       INSERT INTO konzept (id, person_id, thema_id, name, stand) VALUES
         ('${K.nachErklaerung}', 'p1', gen_random_uuid(), 'K1', 'unaided'),
         ('${K.schonSpaeter}', 'p1', gen_random_uuid(), 'K2', 'unaided');
       INSERT INTO bewertungspunkt (person_id, versuch_id, nr, wortlaut, pruefergebnis, konzept_id) VALUES
         ('p1', '${V.a}', 1, 'P', 'gestuetzt', '${K.nachErklaerung}'),
         ('p1', '${V.frueh}', 1, 'P', 'gestuetzt', '${K.schonSpaeter}'),
         ('p1', '${V.spaet}', 1, 'P', 'gestuetzt', '${K.schonSpaeter}');`,
    );

    await migrieren(adminUrl);

    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      const stand = async (tabelle: string, spalte: string, id: string) =>
        (await c.query<{ s: string }>(`SELECT ${spalte} AS s FROM ${tabelle} WHERE id = $1`, [id])).rows[0]?.s;
      // Versuche: nur die Lernzielfrage nach der Erklärung und ihre Schleife sind ohne Hilfe sofort.
      expect(await stand("versuch", "stand_danach", V.a)).toBe("unaided_now");
      expect(await stand("versuch", "stand_danach", V.schleife)).toBe("unaided_now");
      expect(await stand("versuch", "stand_danach", V.wurzel)).toBe("hinted");
      expect(await stand("versuch", "stand_danach", V.abfrage)).toBe("unaided");
      expect(await stand("versuch", "stand_danach", V.ohne)).toBe("unaided");
      expect(await stand("versuch", "stand_danach", V.skip)).toBe("unaided");
      // Lernziele folgen dem letzten Versuch.
      expect(await stand("lernziel", "stand", L.nachErklaerung)).toBe("unaided_now");
      expect(await stand("lernziel", "stand", L.ohneErklaerung)).toBe("unaided");
      expect(await stand("lernziel", "stand", L.abfrage)).toBe("unaided");
      expect(await stand("lernziel", "stand", L.kannIchSchon)).toBe("unaided");
      // Ohne Hilfe sofort senkt nie ohne Hilfe später, und nach einer Nacherzählung ist der Grund unklar.
      expect(await stand("lernziel", "stand", L.schonSpaeter)).toBe("unaided");
      expect(await stand("lernziel", "stand", L.nacherzaehlt)).toBe("unaided");
      // Selbst abgehakt bleibt, der Stand davor wird abgeleitet.
      expect(await stand("lernziel", "stand", L.selbst)).toBe("selbst");
      expect(await stand("lernziel", "stand_vor_selbst", L.selbst)).toBe("unaided_now");
      // Konzepte folgen dem letzten Versuch mit einem ihrer Punkte.
      expect(await stand("konzept", "stand", K.nachErklaerung)).toBe("unaided_now");
      expect(await stand("konzept", "stand", K.schonSpaeter)).toBe("unaided");
    } finally {
      await c.end();
    }
  } finally {
    rmSync(vorher, { recursive: true, force: true });
    await datenbankLoeschen(adminUrl);
  }
});
