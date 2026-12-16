import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import pg from "pg";
import { afterEach, beforeEach, expect, test } from "vitest";
import { testdaten } from "../scripts/db/testdaten";
import { testordnerAnlegen } from "../scripts/testablage";
import { ablageImOrdner, type Ablage } from "../src/server/dokumente/ablage";
import { datenbankAusVorlage, datenbankLoeschen } from "./umgebung";

let url: string;
let ordner: string;
let ablage: Ablage;
let db: pg.Client;
const datei = randomUUID();

beforeEach(async () => {
  ({ adminUrl: url } = await datenbankAusVorlage());
  ordner = testordnerAnlegen("turned-testdaten-");
  ablage = ablageImOrdner(ordner);
  db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query("INSERT INTO person (id, username, name, email) VALUES ('p1', 'lena', 'lena', 'lena@example.invalid')");
  await db.query("INSERT INTO thema (person_id, name, zweck) VALUES ('p1', 'HNO', 'beides')");
  await db.query("INSERT INTO tokenverbrauch (person_id, anbieter, modell, zweck, kosten_dollar) VALUES ('p1', 'openrouter', 'm', 'plan', 0.1)");
  await ablage.speichern("p1", datei, new Uint8Array([1]));
});
afterEach(async () => {
  await db.end();
  await datenbankLoeschen(url);
  rmSync(ordner, { recursive: true, force: true });
});

/** Einträge in Thema, Konto und Tokenverbrauch. */
async function zahlen(): Promise<unknown> {
  const { rows } = await db.query(
    `SELECT (SELECT count(*)::int FROM thema) AS thema, (SELECT count(*)::int FROM person) AS person,
            (SELECT count(*)::int FROM tokenverbrauch) AS verbrauch`,
  );
  return rows[0];
}
const ort = () => ({ verzeichnis: ordner, port: Number(new URL(url).port) });

test("löscht Lerndaten und Dateien, Konto und Tokenverbrauch bleiben", async () => {
  const ergebnis = await testdaten({ url, ablage, loeschen: true }, ort());

  expect(ergebnis).toEqual({ tabellen: [{ name: "thema", anzahl: 1 }], konten: ["lena"] });
  expect(await zahlen()).toEqual({ thema: 0, person: 1, verbrauch: 1 });
  await expect(ablage.lesen("p1", datei)).rejects.toThrow("ENOENT");
});

test("ohne Bestätigung zählt es nur", async () => {
  await testdaten({ url, ablage, loeschen: false }, ort());

  expect(await zahlen()).toEqual({ thema: 1, person: 1, verbrauch: 1 });
  expect(await ablage.lesen("p1", datei)).toHaveLength(1);
});

test("bei einer anderen Datenbank bricht es ab und löscht nichts", async () => {
  await expect(testdaten({ url, ablage, loeschen: true }, { verzeichnis: ordner, port: 1 })).rejects.toThrow("Nichts gelöscht");

  expect(await zahlen()).toEqual({ thema: 1, person: 1, verbrauch: 1 });
});

test("ist eine geschützte Tabelle umbenannt, bricht es ab und leert sie nicht, Ticket 183", async () => {
  await db.query("ALTER TABLE tokenverbrauch RENAME TO verbrauch");

  await expect(testdaten({ url, ablage, loeschen: true }, ort())).rejects.toThrow("Geschützte Tabelle fehlt: tokenverbrauch");

  const { rows } = await db.query("SELECT count(*)::int AS n FROM verbrauch");
  expect(rows[0]).toEqual({ n: 1 });
});
