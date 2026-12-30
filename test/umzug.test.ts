import { randomUUID } from "node:crypto";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterEach, beforeEach, expect, inject, test } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";
import { bindung, DIENST_ZWECK } from "../src/server/dienstschluessel";
import { migrieren } from "../src/server/db/migrieren";
import { EIGENER_ZWECK } from "../src/server/eigener-schluessel";
import { schluesselUmziehen, VERWALTUNG_ZWECK } from "../src/server/umzug";
import { entschluesseln, schluesselAbleiten, verschluesseln } from "../src/server/verschluesselung";
import { AUTH_GEHEIMNIS, datenbankLoeschen, SCHLUESSEL_GEHEIMNIS, sqlAusfuehren } from "./umgebung";

// Ticket 696: Eine Datenbank im Stand von 0.7.0 bekommt das Update. Lerndaten und Schlüssel bleiben.

/** Die letzte Migration in 0.7.0. */
const STAND_0_7_0 = 202;
const GEHEIMNISSE = { verwaltung: AUTH_GEHEIMNIS, person: SCHLUESSEL_GEHEIMNIS };

let url: string;
let db: pg.Client;
beforeEach(async () => {
  const ordner = join(testordnerAnlegen("turned-umzug-"), "drizzle");
  cpSync(fileURLToPath(new URL("../drizzle", import.meta.url)), ordner, { recursive: true });
  const journal = join(ordner, "meta", "_journal.json");
  const inhalt = JSON.parse(readFileSync(journal, "utf8")) as { entries: { idx: number }[] };
  writeFileSync(journal, JSON.stringify({ ...inhalt, entries: inhalt.entries.filter((e) => e.idx <= STAND_0_7_0) }));

  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(inject("postgresUrl"), `CREATE DATABASE ${name}`);
  url = inject("postgresUrl").replace(/\/postgres$/, `/${name}`);
  db = new pg.Client({ connectionString: url });
  await db.connect();
  await migrate(drizzle(db), { migrationsFolder: ordner });
});
afterEach(async () => {
  await db.end();
  await datenbankLoeschen(url);
});

async function kontoAnlegen(name: string, administrator = false): Promise<string> {
  const id = randomUUID();
  await db.query("INSERT INTO person (id, username, name, email, muss_passwort_wechseln, administrator, kostenlimit_dollar) VALUES ($1, $2::text, $2, $2 || '@turned.invalid', false, $3, 7)", [id, name, administrator]);
  await db.query("INSERT INTO zugang (id, person_id, account_id, provider_id, password) VALUES ($1, $1, $1, 'credential', 'hash')", [id]);
  await db.query("INSERT INTO sitzung (id, person_id, token, expires_at) VALUES ($1, $1, $1, now() + interval '1 day')", [id]);
  await db.query("INSERT INTO thema (person_id, name, zweck) VALUES ($1, 'Kardiologie', '')", [id]);
  return id;
}
async function verwaltungsschluessel(anbieter: string, klartext: string): Promise<void> {
  await db.query("INSERT INTO anbieterschluessel (anbieter, schluessel) VALUES ($1, $2)", [anbieter, verschluesseln(schluesselAbleiten(AUTH_GEHEIMNIS, VERWALTUNG_ZWECK), anbieter, klartext)]);
}
async function dienste(person: string): Promise<Record<string, string>> {
  const { rows } = await db.query<{ dienst: string; schluessel: string }>("SELECT dienst, schluessel FROM dienstschluessel WHERE person_id = $1", [person]);
  return Object.fromEntries(rows.map((z) => [z.dienst, entschluesseln(schluesselAbleiten(SCHLUESSEL_GEHEIMNIS, DIENST_ZWECK), bindung(person, z.dienst as "cohere"), z.schluessel)]));
}
async function eigener(person: string) {
  const { rows } = await db.query<{ anbieter: string; modell_gut: string; modell_guenstig: string | null; schluessel: string }>("SELECT * FROM eigener_schluessel WHERE person_id = $1", [person]);
  return rows.map((z) => [z.anbieter, z.modell_gut, z.modell_guenstig, entschluesseln(schluesselAbleiten(SCHLUESSEL_GEHEIMNIS, EIGENER_ZWECK), person, z.schluessel)]);
}
const inVerwaltung = async () => (await db.query<{ anbieter: string }>("SELECT anbieter FROM anbieterschluessel ORDER BY anbieter")).rows.map((z) => z.anbieter);

test("Schlüssel und Modelle aus der Verwaltung gehören danach der Person, Lerndaten bleiben, das Kostenlimit ist aus", async () => {
  const mia = await kontoAnlegen("mia", true);
  await db.query("INSERT INTO modellwahl (art, anbieter, modell) VALUES ('gut', 'openrouter', 'anthropic/claude-opus-5.5'), ('guenstig', 'openrouter', 'qwen/qwen3.7-flash')");
  for (const [anbieter, wert] of [["openrouter", "sk-or"], ["cohere", "co"], ["deepgram", "dg"], ["tavily", "tv"], ["typesafe", "jev"]] as const) await verwaltungsschluessel(anbieter, wert);

  await migrieren(url);
  const ergebnis = await schluesselUmziehen(url, GEHEIMNISSE);

  expect(ergebnis).toEqual({ umgezogen: ["cohere", "deepgram", "openrouter", "tavily"], geblieben: [] });
  expect(await dienste(mia)).toEqual({ cohere: "co", deepgram: "dg", tavily: "tv" });
  expect(await eigener(mia)).toEqual([["openrouter", "anthropic/claude-opus-5.5", "qwen/qwen3.7-flash", "sk-or"]]);
  expect(await inVerwaltung()).toEqual([]);
  expect((await db.query("SELECT username, administrator, kostenlimit_dollar, umzug FROM person")).rows).toEqual([{ username: "mia", administrator: true, kostenlimit_dollar: null, umzug: "hinweis" }]);
  expect((await db.query("SELECT name FROM thema WHERE person_id = $1", [mia])).rows).toEqual([{ name: "Kardiologie" }]);
  // Beim nächsten Start geschieht nichts mehr.
  expect(await schluesselUmziehen(url, GEHEIMNISSE)).toEqual({ umgezogen: [], geblieben: [] });
});

test("ein eigener Schlüssel der Person bleibt, der aus der Verwaltung bleibt daneben gespeichert", async () => {
  const mia = await kontoAnlegen("mia", true);
  await db.query("INSERT INTO dienstschluessel (person_id, dienst, schluessel) VALUES ($1, 'deepgram', $2)", [mia, verschluesseln(schluesselAbleiten(SCHLUESSEL_GEHEIMNIS, DIENST_ZWECK), bindung(mia, "deepgram"), "dg-eigen")]);
  await db.query("INSERT INTO eigener_schluessel (person_id, anbieter, modell_gut, schluessel) VALUES ($1, 'anthropic', 'claude-opus-5-5', $2)", [mia, verschluesseln(schluesselAbleiten(SCHLUESSEL_GEHEIMNIS, EIGENER_ZWECK), mia, "sk-eigen")]);
  for (const [anbieter, wert] of [["anthropic", "sk-alt"], ["deepgram", "dg-alt"], ["tavily", "tv"]] as const) await verwaltungsschluessel(anbieter, wert);

  await migrieren(url);
  const ergebnis = await schluesselUmziehen(url, GEHEIMNISSE);

  expect(ergebnis).toEqual({ umgezogen: ["tavily"], geblieben: ["anthropic", "deepgram"] });
  expect(await dienste(mia)).toEqual({ deepgram: "dg-eigen", tavily: "tv" });
  expect(await eigener(mia)).toEqual([["anthropic", "claude-opus-5-5", null, "sk-eigen"]]);
  expect(await inVerwaltung()).toEqual(["anthropic", "deepgram"]);
});

test("bei mehreren Konten bekommt das des Administrators die Schlüssel, die übrigen behalten ihre Daten", async () => {
  const jon = await kontoAnlegen("jon");
  const mia = await kontoAnlegen("mia", true);
  await verwaltungsschluessel("cohere", "co");

  await migrieren(url);
  await schluesselUmziehen(url, GEHEIMNISSE);

  expect(await dienste(mia)).toEqual({ cohere: "co" });
  expect(await dienste(jon)).toEqual({});
  expect((await db.query("SELECT person_id FROM thema")).rows).toHaveLength(2);
});

test("lässt sich ein Schlüssel nicht lesen, bleibt er gespeichert, und Turned startet", async () => {
  await kontoAnlegen("mia", true);
  await db.query("INSERT INTO anbieterschluessel (anbieter, schluessel) VALUES ('cohere', 'unlesbar')");
  await verwaltungsschluessel("deepgram", "dg");

  await migrieren(url);

  expect(await schluesselUmziehen(url, GEHEIMNISSE)).toEqual({ umgezogen: ["deepgram"], geblieben: ["cohere"] });
  expect(await inVerwaltung()).toEqual(["cohere"]);
});

test("eine neue Installation hat nichts umzuziehen und zeigt keinen Hinweis", async () => {
  await migrieren(url);
  expect(await schluesselUmziehen(url, GEHEIMNISSE)).toEqual({ umgezogen: [], geblieben: [] });
});
