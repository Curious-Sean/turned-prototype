import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { authErstellen } from "../src/server/auth";
import { datenbankVerbinden } from "../src/server/db/client";
import { kontoAnlegen } from "../src/server/konto";
import type { Verbindungen } from "../src/server/db/rollen";
import { datenbankAusVorlage, datenbankLoeschen } from "./umgebung";

// Ticket 46: Wer nach `schliessen` die Datenbank löscht, darf keine Verbindung mehr abschiessen.
// Sonst meldet Postgres der noch offenen Verbindung FATAL 57P01, der Pool wirft den Fehler,
// und der Testlauf bricht ab. Darum gilt: Hat `schliessen` sich erfüllt, zählt Postgres keine
// Verbindung dieser Pools mehr.
//
// Ohne Warten auf das Ende der Verbindungen war in einer Stichprobe etwa jede dreissigste Runde
// noch eine offen. Deshalb mehrere Runden pro Test.
const RUNDEN = 20;

let adminUrl: string;
let verbindungen: Verbindungen;
/** Schon vor `schliessen` verbunden, so zählt sie gleich danach, ohne Verbindungsaufbau dazwischen. */
let zaehler: pg.Client;

beforeAll(async () => {
  ({ adminUrl, verbindungen } = await datenbankAusVorlage());
  zaehler = new pg.Client({ connectionString: adminUrl });
  await zaehler.connect();
});
afterAll(async () => {
  await zaehler.end();
  await datenbankLoeschen(adminUrl);
});

/** Verbindungen, die Postgres zu dieser Datenbank zählt, ohne die des Zählers. */
async function offeneVerbindungen(): Promise<number> {
  const ergebnis = await zaehler.query<{ anzahl: number }>(
    "SELECT count(*)::int AS anzahl FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()",
  );
  return ergebnis.rows[0]?.anzahl ?? -1;
}

describe("schliessen", () => {
  test("die Verbindungen der App sind zu, sobald schliessen fertig ist", async () => {
    const offenNachSchliessen: number[] = [];
    for (let runde = 0; runde < RUNDEN; runde++) {
      const db = datenbankVerbinden(verbindungen.app);
      // Mehrere Abfragen gleichzeitig, damit der Pool mehrere Verbindungen öffnet.
      await Promise.all([1, 2, 3, 4, 5].map(() => db.pool.query("SELECT pg_sleep(0.01)")));

      await db.schliessen();

      offenNachSchliessen.push(await offeneVerbindungen());
    }
    expect(offenNachSchliessen).toEqual(Array<number>(RUNDEN).fill(0));
  });

  test("die Verbindungen von Better Auth sind zu, sobald schliessen fertig ist", async () => {
    const offenNachSchliessen: number[] = [];
    for (let runde = 0; runde < RUNDEN; runde++) {
      const anmeldung = authErstellen(verbindungen.auth, {
        secret: "test-geheimnis-mindestens-32-zeichen-lang",
        baseURL: "http://localhost:3000",
        vertrauteUrspruenge: [],
      });
      await Promise.all(
        [1, 2, 3].map((nummer) =>
          kontoAnlegen(anmeldung.auth, { benutzername: `p${String(runde)}n${String(nummer)}`, startpasswort: `start-${randomUUID()}` }),
        ),
      );

      await anmeldung.schliessen();

      offenNachSchliessen.push(await offeneVerbindungen());
    }
    expect(offenNachSchliessen).toEqual(Array<number>(RUNDEN).fill(0));
  });
});
