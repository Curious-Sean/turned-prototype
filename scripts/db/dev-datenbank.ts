// Die Datenbank für die Entwicklung: Postgres auf Port 5433, im Ordner .db/dev des Projekts (nicht im Git) oder,
// liegt das Projekt auf dem Windows-Laufwerk, in ~/.turned-db/dev. Siehe devVerzeichnis.
// `mitDatenbank` lässt ein Skript ohne gestartete Datenbank laufen: Es startet sie bei Bedarf und stoppt sie am Ende.
// So bleibt nach einem Skript kein Postgres zurück, an den niemand mehr denkt (Ticket 178).
import { mkdirSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { migrieren } from "../../src/server/db/migrieren";
import { DEV_DATENBANK_PORT } from "../../src/server/konfiguration";
import { postgresStarten, type LaufendePostgres } from "./embedded";

export interface DevOrt {
  verzeichnis: string;
  port: number;
}

export function devOrt(): DevOrt {
  return { verzeichnis: devVerzeichnis(resolve(".")), port: DEV_DATENBANK_PORT };
}

/**
 * Der Datenordner darf nicht auf dem Windows-Laufwerk /workspace liegen. Dort benennt die Dateifreigabe von Docker
 * die Sperrdatei postmaster.pid in "postmaster [conflicted].pid" um, sobald Postgres sie beim Start neu schreibt.
 * Postgres prüft die Datei jede Minute, findet sie nicht mehr und beendet sich: Die App verlor so ihre Datenbank
 * etwa eine Minute nach dem Start. Ein Projekt unter /workspace, also der Ordner app/, legt die Datenbank darum
 * auf die Linux-Platte des Containers. Worktrees liegen schon dort und behalten ihren eigenen Ordner .db/dev.
 */
export function devVerzeichnis(projekt: string): string {
  return projekt.startsWith("/workspace/") ? join(homedir(), ".turned-db", "dev") : join(projekt, ".db", "dev");
}

const SIGNALE = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Räumt auf, wenn jemand den Prozess beendet: Ctrl+C, ein Werkzeug mit SIGTERM oder ein geschlossenes Terminal.
 * Ohne das läuft ein gestarteter Postgres nach dem Ende des Skripts weiter. Gibt eine Funktion zurück, die das
 * Aufräumen wieder abmeldet.
 */
export function beiAbbruch(aufraeumen: () => Promise<void>): () => void {
  let laeuft = false;
  const beenden = (): void => {
    if (laeuft) return;
    laeuft = true;
    void aufraeumen().finally(() => process.exit(130));
  };
  for (const signal of SIGNALE) process.on(signal, beenden);
  return () => {
    for (const signal of SIGNALE) process.off(signal, beenden);
  };
}

/** Nimmt auf diesem Rechner ein Dienst Verbindungen auf dem Port an? */
export function erreichbar(port: number): Promise<boolean> {
  return new Promise((aufloesen) => {
    const verbindung = connect({ host: "127.0.0.1", port });
    const antworten = (wert: boolean): void => {
      verbindung.destroy();
      aufloesen(wert);
    };
    verbindung.setTimeout(2000, () => {
      antworten(false);
    });
    verbindung.on("connect", () => {
      antworten(true);
    });
    verbindung.on("error", () => {
      antworten(false);
    });
  });
}

/** Startet die Datenbank für die Entwicklung und spielt die Migrationen ein. */
export async function devDatenbankStarten(ort: DevOrt = devOrt()): Promise<LaufendePostgres> {
  mkdirSync(dirname(ort.verzeichnis), { recursive: true });
  const pg = await postgresStarten({ verzeichnis: ort.verzeichnis, port: ort.port, persistent: true });
  await migrieren(pg.url);
  return pg;
}

/** Zeigt `url` auf diesen Rechner und den Port der Datenbank für die Entwicklung? */
export function meintDevDatenbank(url: string, port: number): boolean {
  const ziel = new URL(url);
  return ["127.0.0.1", "localhost"].includes(ziel.hostname) && ziel.port === String(port);
}

/**
 * Führt `arbeit` mit laufender Datenbank aus. Zeigt `url` auf die Datenbank für die Entwicklung und läuft dort
 * nichts, startet die Funktion sie und stoppt sie am Ende, auch bei einem Fehler oder Abbruch. Läuft sie schon, etwa
 * durch `npm run dev`, bleibt sie unberührt. Eine andere Datenbank startet die Funktion nie.
 */
export async function mitDatenbank<T>(url: string, arbeit: () => Promise<T>, ort: DevOrt = devOrt()): Promise<T> {
  if (!meintDevDatenbank(url, ort.port) || (await erreichbar(ort.port))) return arbeit();
  const pg = await devDatenbankStarten(ort);
  const abmelden = beiAbbruch(pg.stoppen);
  try {
    return await arbeit();
  } finally {
    abmelden();
    await pg.stoppen();
  }
}
