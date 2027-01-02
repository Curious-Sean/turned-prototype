// Ticket 585: Postgres der Windows-App. Gestartet und gestoppt mit `pg_ctl`, nicht über das Paket embedded-postgres:
// Dessen `stop` beendet Postgres unter Windows mit Gewalt (`taskkill /f`), und nur `pg_ctl` startet Postgres auch dann,
// wenn das Konto in Windows Administratorrechte hat.
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Startfehler } from "./nachrichten";

export interface Ort {
  /** Ordner mit `initdb`, `pg_ctl` und `postgres`. */
  programme: string;
  /** Ordner der Person: Datenbank, Sicherungen, Protokoll. */
  daten: string;
}

/** Hauptfassung der mitgelieferten Datenbank. Eine andere liest die Daten nicht ohne Umzug. */
export const POSTGRES = "17";
const SICHERUNGEN_MAX = 3;

const datenbank = (ort: Ort) => join(ort.daten, "datenbank");
/** Liegt im Ordner der Datenbank, damit jede Sicherung ihren eigenen Stand mitbringt. */
const standdatei = (ort: Ort) => join(datenbank(ort), "turned-stand.json");
const programm = (ort: Ort, name: string) => join(ort.programme, process.platform === "win32" ? `${name}.exe` : name);

export const datenbankVorhanden = (ort: Ort) => existsSync(join(datenbank(ort), "PG_VERSION"));

/**
 * Aus dem Finder gestartet, kennt ein Programm auf dem Mac keine Sprache. Postgres fragt dann macOS danach, dabei entsteht
 * ein zweiter Thread, und Postgres bricht den Start ab. Der Hinweis in seinem Quelltext (postmaster.c): LC_ALL setzen.
 */
const umgebung = () => (process.platform === "darwin" ? { ...process.env, LC_ALL: "en_US.UTF-8" } : process.env);

/** Führt ein Programm von Postgres aus. Die Ausgabe von `pg_ctl` erbt auch Postgres selbst, darum liest sie niemand. */
function ausfuehren(ort: Ort, name: string, argumente: string[], ausgabe: "lesen" | "keine"): Promise<void> {
  return new Promise((fertig, scheitern) => {
    const prozess = spawn(programm(ort, name), argumente, { windowsHide: true, env: umgebung(), stdio: ["ignore", "ignore", ausgabe === "lesen" ? "pipe" : "ignore"] });
    let fehler = "";
    prozess.stderr?.on("data", (stueck: Buffer) => (fehler += stueck.toString("utf8")));
    prozess.once("error", scheitern);
    prozess.once("close", (code) => {
      if (code === 0) fertig();
      else scheitern(new Error(`${name} endete mit ${String(code)}. ${fehler.trim()}`));
    });
  });
}

/** Legt die Datenbank an. Erst fertig bekommt sie ihren Namen, ein Abbruch hinterlässt also keine halbe. */
export async function datenbankAnlegen(ort: Ort, passwort: string): Promise<void> {
  const neu = `${datenbank(ort)}.neu`;
  const passwortdatei = join(ort.daten, "initdb.tmp");
  await rm(neu, { recursive: true, force: true });
  await writeFile(passwortdatei, passwort, { mode: 0o600 });
  try {
    // UTF-8 und eine Sprache ausdrücklich: Windows gäbe sonst seine eigene Kodierung vor, und mit "C" zählte die Suche
    // Umlaute nicht als Buchstaben.
    const sprache = { win32: "en-US", darwin: "en_US.UTF-8" }[process.platform as string] ?? "C.UTF-8";
    await ausfuehren(
      ort,
      "initdb",
      [`--pgdata=${neu}`, "--username=postgres", `--pwfile=${passwortdatei}`, "--auth=scram-sha-256", "--encoding=UTF8", `--locale=${sprache}`, "--lc-messages=C"],
      "lesen",
    );
  } finally {
    await rm(passwortdatei, { force: true });
  }
  await rename(neu, datenbank(ort));
}

/** Startet Postgres, erreichbar nur von diesem Rechner. Nach einem Absturz stellt Postgres dabei den letzten Stand her. */
export async function datenbankStarten(ort: Ort, port: number): Promise<void> {
  const protokoll = join(ort.daten, "protokoll", "datenbank.log");
  // Ohne `await`: So läuft `pg_ctl` schon, wenn der Aufrufer danach etwas anderes rechnet (Ticket 754).
  rmSync(protokoll, { force: true });
  try {
    await ausfuehren(
      ort,
      "pg_ctl",
      ["start", "-D", datenbank(ort), "-w", "-t", "300", "-l", protokoll, "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=`],
      "keine",
    );
  } catch (fehler) {
    const ende = await readFile(protokoll, "utf8").then((text) => text.trim().split("\n").slice(-5).join("\n"), () => "");
    throw new Startfehler("datenbank", ende, fehler);
  }
}

/**
 * Stoppt Postgres und wartet darauf. Läuft er nicht, geschieht nichts. Ohne `await`, damit es auch noch geht, wenn der
 * Prozess schon endet.
 */
export function datenbankStoppen(ort: Ort): void {
  if (!existsSync(join(datenbank(ort), "postmaster.pid"))) return;
  spawnSync(programm(ort, "pg_ctl"), ["stop", "-D", datenbank(ort), "-m", "fast", "-w", "-t", "60"], { windowsHide: true, env: umgebung(), stdio: "ignore" });
}

/** Eine laufende Datenbank darf niemand kopieren, die Kopie wäre unbrauchbar. */
export function datenbankSteht(ort: Ort): boolean {
  return spawnSync(programm(ort, "pg_ctl"), ["status", "-D", datenbank(ort)], { windowsHide: true, env: umgebung(), stdio: "ignore" }).status !== 0;
}

/** Die jüngste Migration, als Zeitpunkt aus dem Verzeichnis `drizzle/`. */
export async function juengsteMigration(migrationen: string): Promise<number> {
  const { entries } = JSON.parse(await readFile(join(migrationen, "meta", "_journal.json"), "utf8")) as { entries: { when: number }[] };
  return Math.max(0, ...entries.map((e) => e.when));
}

/**
 * Prüft vor dem Start, ob diese Fassung zu den Daten passt. Bringt sie neue Migrationen mit, kopiert die Funktion zuerst
 * die gestoppte Datenbank nach `sicherungen/`. Scheitert die Kopie, wirft sie, und die Datenbank bleibt, wie sie war.
 * Behält die letzten drei Sicherungen.
 */
export async function vorMigrationSichern(ort: Ort, migration: number, jetzt = new Date()): Promise<string | null> {
  const fassung = (await readFile(join(datenbank(ort), "PG_VERSION"), "utf8")).trim();
  if (fassung !== POSTGRES) throw new Startfehler(Number(fassung) > Number(POSTGRES) ? "neuereDaten" : "datenbank", `Postgres ${fassung}`);
  const stand = existsSync(standdatei(ort)) ? (JSON.parse(await readFile(standdatei(ort), "utf8")) as { migration: number }).migration : null;
  if (stand !== null && stand > migration) throw new Startfehler("neuereDaten", "");
  if (stand === migration) return null;

  const ordner = join(ort.daten, "sicherungen");
  const name = jetzt.toISOString().slice(0, 19).replaceAll(":", "-");
  await mkdir(ordner, { recursive: true });
  for (const rest of await readdir(ordner)) if (rest.endsWith(".unfertig")) await rm(join(ordner, rest), { recursive: true });
  await cp(datenbank(ort), join(ordner, `${name}.unfertig`), { recursive: true });
  await rename(join(ordner, `${name}.unfertig`), join(ordner, name));
  const alte = (await readdir(ordner)).filter((n) => /^\d{4}-\d\d-\d\dT[\d-]+$/.test(n)).sort().slice(0, -SICHERUNGEN_MAX);
  for (const alt of alte) await rm(join(ordner, alt), { recursive: true });
  return join(ordner, name);
}

/** Hält nach dem Migrieren fest, welchen Stand die Datenbank hat. */
export function standMerken(ort: Ort, migration: number): Promise<void> {
  return writeFile(standdatei(ort), JSON.stringify({ migration }));
}
