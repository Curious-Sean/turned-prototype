import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { createServer } from "node:net";

export interface LaufendePostgres {
  url: string;
  stoppen: () => Promise<void>;
}

/** Fragt das Betriebssystem nach einem freien Port: Port 0 öffnen, die vergebene Nummer lesen, wieder schliessen. */
export function freienPortHolen(): Promise<number> {
  return new Promise((aufloesen, ablehnen) => {
    const server = createServer();
    server.unref();
    server.on("error", ablehnen);
    server.listen(0, "127.0.0.1", () => {
      const adresse = server.address();
      if (adresse === null || typeof adresse === "string") {
        server.close();
        ablehnen(new Error("Kein freier Port erhalten"));
        return;
      }
      server.close(() => {
        aufloesen(adresse.port);
      });
    });
  });
}

/**
 * Einstellungen für einen Postgres, dessen Daten nach dem Lauf gelöscht werden: keine Sicherung auf die Platte.
 * Postgres wartet sonst bei jedem Commit, bis die Platte den Schreibvorgang bestätigt. Das schützt Daten vor einem
 * Absturz, kostet in Tests aber nur Zeit (Ticket 128). Nie für Daten, die bleiben sollen.
 */
const OHNE_SICHERUNG = ["-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off"];

/**
 * Startet einen echten Postgres-Server aus dem npm-Paket embedded-postgres.
 * Nur für Entwicklung und Tests. `persistent: false` löscht das Datenverzeichnis beim Stoppen und schaltet darum
 * auch die Sicherung auf die Platte aus. `persistent: true` läuft mit den Vorgaben von Postgres.
 * Ohne `port` nimmt er einen freien Port vom Betriebssystem.
 */
export async function postgresStarten(optionen: {
  verzeichnis: string;
  port?: number;
  persistent: boolean;
}): Promise<LaufendePostgres> {
  const port = optionen.port ?? (await freienPortHolen());
  const pg = new EmbeddedPostgres({
    databaseDir: optionen.verzeichnis,
    user: "postgres",
    password: "postgres",
    port,
    persistent: optionen.persistent,
    initdbFlags: optionen.persistent ? [] : ["--no-sync"],
    postgresFlags: optionen.persistent ? [] : OHNE_SICHERUNG,
    onLog: () => undefined,
  });
  if (!existsSync(`${optionen.verzeichnis}/PG_VERSION`)) {
    await pg.initialise();
  }
  await pg.start();
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${String(port)}/postgres`,
    stoppen: () => pg.stop(),
  };
}
