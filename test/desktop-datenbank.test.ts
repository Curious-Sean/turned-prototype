// Ticket 585: Die Windows-App sichert die Datenbank vor einer Migration und lässt neuere Daten in Ruhe.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import pg from "pg";
import { afterEach, beforeEach, expect, test } from "vitest";
import { datenbankAnlegen, datenbankStarten, datenbankStoppen, standMerken, vorMigrationSichern, type Ort } from "../desktop/dienst/datenbank";
import { freienPortHolen } from "../scripts/db/embedded";
import { testordnerAnlegen } from "../scripts/testablage";

const system = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform as string] ?? process.platform;
const paket = createRequire(createRequire(import.meta.url).resolve("embedded-postgres")).resolve(`@embedded-postgres/${system}-${process.arch}`);

let ort: Ort;
beforeEach(() => {
  ort = { daten: testordnerAnlegen("turned-desktop-"), programme: join(dirname(paket), "..", "native", "bin") };
  mkdirSync(join(ort.daten, "protokoll"));
});
afterEach(() => {
  datenbankStoppen(ort);
  rmSync(ort.daten, { recursive: true, force: true });
});

async function ausfuehren(sql: string): Promise<unknown[]> {
  const port = await freienPortHolen();
  await datenbankStarten(ort, port);
  const db = new pg.Client({ connectionString: `postgres://postgres:geheim@127.0.0.1:${port}/postgres` });
  await db.connect();
  try {
    const ergebnis: unknown = await db.query(sql);
    return [ergebnis].flat().flatMap((e) => (e as pg.QueryResult).rows as unknown[]);
  } finally {
    await db.end();
    datenbankStoppen(ort);
  }
}

test("eine neue Migration sichert vorher, die Sicherung hält den alten Stand, und drei Sicherungen bleiben", async () => {
  await datenbankAnlegen(ort, "geheim");
  await ausfuehren("CREATE TABLE probe (wert text); INSERT INTO probe VALUES ('vorher')");
  await standMerken(ort, 1);
  expect(await vorMigrationSichern(ort, 1)).toBeNull();

  const sicherung = await vorMigrationSichern(ort, 2, new Date("2026-01-01T10:00:00Z"));
  await ausfuehren("UPDATE probe SET wert = 'nachher'");
  for (const tag of ["02", "03", "04"]) await vorMigrationSichern(ort, 2, new Date(`2026-01-${tag}T10:00:00Z`));

  expect(sicherung).toContain("2026-01-01T10-00-00");
  expect(readdirSync(join(ort.daten, "sicherungen"))).toEqual(["2026-01-02T10-00-00", "2026-01-03T10-00-00", "2026-01-04T10-00-00"]);
  // Zurück zur jüngsten Sicherung, wie es docs/windows.md beschreibt.
  rmSync(join(ort.daten, "datenbank"), { recursive: true });
  renameSync(join(ort.daten, "sicherungen", "2026-01-04T10-00-00"), join(ort.daten, "datenbank"));
  expect(JSON.parse(readFileSync(join(ort.daten, "datenbank", "turned-stand.json"), "utf8"))).toEqual({ migration: 1 });
  expect(await ausfuehren("SELECT wert FROM probe")).toEqual([{ wert: "nachher" }]);
}, 120_000);

test("Daten einer neueren Fassung öffnet eine ältere nicht", async () => {
  await datenbankAnlegen(ort, "geheim");
  await standMerken(ort, 5);

  await expect(vorMigrationSichern(ort, 4)).rejects.toMatchObject({ grund: "neuereDaten" });
}, 120_000);
