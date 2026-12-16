import { randomBytes } from "node:crypto";
import type { TestProject } from "vitest/node";
import pg from "pg";
import { postgresStarten } from "../scripts/db/embedded";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { direktaufrufMeldung } from "../scripts/prueflauf";
import { testordnerAnlegen } from "../scripts/testablage";

declare module "vitest" {
  export interface ProvidedContext {
    postgresUrl: string;
    geheimnis: string;
  }
}

/** Startet einmal pro Testlauf einen echten Postgres in einem leeren Verzeichnis. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const meldung = direktaufrufMeldung("test");
  if (meldung !== null) throw new Error(meldung);
  const verzeichnis = testordnerAnlegen("turned-test-pg-");
  const laufend = await postgresStarten({ verzeichnis, persistent: false });
  // Einmal migrieren, in eine Vorlage. Jede Testdatei kopiert sie, so laufen Migrationen
  // nicht parallel (CREATE ROLE gleichzeitig scheitert) und jede Datei hat eigene Daten.
  const verwaltung = new pg.Client({ connectionString: laufend.url });
  await verwaltung.connect();
  await verwaltung.query("CREATE DATABASE turned_vorlage");
  await verwaltung.end();
  const vorlage = laufend.url.replace(/\/postgres$/, "/turned_vorlage");
  await migrieren(vorlage);
  // Die Rollen gelten im ganzen Postgres-Server, darum einmal hier freischalten, mit einem Geheimnis pro Lauf.
  const geheimnis = randomBytes(32).toString("hex");
  await rollenFreischalten(vorlage, geheimnis);
  project.provide("postgresUrl", laufend.url);
  project.provide("geheimnis", geheimnis);
  return laufend.stoppen;
}
