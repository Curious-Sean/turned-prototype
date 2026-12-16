import { rmSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { erreichbar, mitDatenbank, type DevOrt } from "../scripts/db/dev-datenbank";
import { freienPortHolen, postgresStarten } from "../scripts/db/embedded";
import { testordnerAnlegen } from "../scripts/testablage";

let ordner: string;
let ort: DevOrt;
let url: string;
beforeEach(async () => {
  ordner = testordnerAnlegen("turned-dev-datenbank-");
  ort = { verzeichnis: join(ordner, "dev"), port: await freienPortHolen() };
  url = `postgres://postgres:postgres@127.0.0.1:${String(ort.port)}/postgres`;
});
afterEach(() => {
  rmSync(ordner, { recursive: true, force: true });
});

async function tabellePersonVorhanden(): Promise<boolean> {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const { rows } = await db.query<{ da: boolean }>("SELECT to_regclass('person') IS NOT NULL AS da");
    return rows[0]?.da === true;
  } finally {
    await db.end();
  }
}

describe("Skript ohne gestartete Datenbank", () => {
  test("läuft keine Datenbank, startet sie für die Arbeit mit Migrationen und stoppt danach wieder", async () => {
    const migriert = await mitDatenbank(url, tabellePersonVorhanden, ort);

    expect(migriert).toBe(true);
    expect(await erreichbar(ort.port)).toBe(false);
  }, 120_000);

  test("scheitert die Arbeit, stoppt die Datenbank trotzdem", async () => {
    const arbeit = () => Promise.reject(new Error("Arbeit gescheitert"));

    await expect(mitDatenbank(url, arbeit, ort)).rejects.toThrow("Arbeit gescheitert");
    expect(await erreichbar(ort.port)).toBe(false);
  }, 120_000);

  test("läuft die Datenbank schon, bleibt sie nach der Arbeit offen", async () => {
    const laufend = await postgresStarten({ verzeichnis: ort.verzeichnis, port: ort.port, persistent: false });
    try {
      await mitDatenbank(url, () => Promise.resolve(), ort);

      expect(await erreichbar(ort.port)).toBe(true);
    } finally {
      await laufend.stoppen();
    }
  }, 120_000);

  test("zeigt die Adresse auf eine andere Datenbank, startet nichts", async () => {
    const andere = "postgres://postgres:postgres@db.example.org:5432/postgres";

    const liefDatenbank = await mitDatenbank(andere, () => erreichbar(ort.port), ort);

    expect(liefDatenbank).toBe(false);
  });
});
