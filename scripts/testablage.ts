// Ablageort für Testdaten: Datenbanken, Ablageordner und Zwischenspeicher von Vitest, Playwright und RLS-Prüfung.
// Liegt auf der Festplatte statt in /tmp, weil /tmp im Container ein tmpfs mit 512 MB ist und parallele
// Testläufe es füllen (Ticket 125). Standard: ~/.cache/turned-test, änderbar mit TURNED_TESTABLAGE.
//
// Als Startskript: `node scripts/testablage.ts [--vorbereiten] <befehl> [argumente…]`
// setzt TMPDIR und NODE_COMPILE_CACHE auf den Ablageort und startet den Befehl. So landen auch die
// Zwischenspeicher von Node, tsx und Playwright auf der Festplatte. Mit --vorbereiten räumt es vorher
// verwaiste Reste weg und bricht ab, wenn zu wenig Platz frei ist.
//
// Läuft ohne tsx direkt in Node (Typen werden nur entfernt), darum keine Imports aus dem Projekt.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Nur Einträge mit diesem Anfang gehören den Testläufen. Andere Ordner am Ablageort fasst das Aufräumen nicht an. */
const PRAEFIX = "turned-";
/** Jünger als das kann ein Ordner einem Lauf gehören, der ihn gerade angelegt hat und noch füllt. */
const MINDESTALTER_MS = 60 * 60 * 1000;
/** Ein Testlauf braucht pro Postgres etwa 100 bis 170 MB, die Browser-Tests einen weiteren. */
const MINDESTPLATZ_MB = 1024;

export function testablageOrt(env: NodeJS.ProcessEnv = process.env): string {
  return env.TURNED_TESTABLAGE ?? join(homedir(), ".cache", "turned-test");
}

/** Legt einen neuen, leeren Ordner am Ablageort an. Der Präfix sollte mit "turned-" beginnen. */
export function testordnerAnlegen(praefix: string): string {
  const ort = testablageOrt();
  mkdirSync(ort, { recursive: true });
  return mkdtempSync(join(ort, praefix));
}

function prozessLaeuft(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (fehler) {
    // EPERM: Der Prozess läuft, gehört aber jemand anderem.
    return (fehler as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Die Prozessnummer in der ersten Zeile von postmaster.pid, oder null ohne lesbare Datei. */
function postmasterPid(ordner: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(join(ordner, "postmaster.pid"), "utf8").split("\n")[0] ?? "", 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

/**
 * Entfernt am Ablageort nur sicher verwaiste Reste früherer Läufe:
 * - Datenbankordner, deren postmaster.pid auf einen beendeten Prozess zeigt;
 * - Datenbankordner ohne postmaster.pid und leere Ordner, wenn sie älter als eine Stunde sind.
 * Ein Datenbankordner mit laufendem Postgres bleibt immer stehen, ebenso Ordner mit anderem Inhalt.
 * Gibt die entfernten Pfade zurück.
 */
export function verwaisteResteRaeumen(ort: string = testablageOrt(), jetzt: number = Date.now()): string[] {
  let eintraege;
  try {
    eintraege = readdirSync(ort, { withFileTypes: true });
  } catch {
    return [];
  }
  const entfernt: string[] = [];
  for (const eintrag of eintraege) {
    if (!eintrag.isDirectory() || !eintrag.name.startsWith(PRAEFIX)) continue;
    const pfad = join(ort, eintrag.name);
    try {
      const inhalt = readdirSync(pfad);
      const alt = jetzt - statSync(pfad).mtimeMs > MINDESTALTER_MS;
      let verwaist: boolean;
      if (inhalt.includes("PG_VERSION")) {
        const pid = postmasterPid(pfad);
        verwaist = pid === null ? alt : !prozessLaeuft(pid);
      } else {
        verwaist = inhalt.length === 0 && alt;
      }
      if (verwaist) {
        rmSync(pfad, { recursive: true, force: true });
        entfernt.push(pfad);
      }
    } catch {
      // Ein anderer Lauf hat den Ordner gerade selbst entfernt.
    }
  }
  return entfernt;
}

/** Gibt eine Meldung zurück, wenn am Ablageort weniger als der Mindestplatz frei ist, sonst null. */
function platzFehlt(ort: string, env: NodeJS.ProcessEnv): string | null {
  const mindestMb = Number(env.TURNED_TESTABLAGE_MINDESTPLATZ_MB ?? MINDESTPLATZ_MB);
  const { bavail, bsize } = statfsSync(ort);
  const freiMb = Math.floor((bavail * bsize) / (1024 * 1024));
  if (freiMb >= mindestMb) return null;
  return (
    `Zu wenig freier Platz in ${ort}: ${String(freiMb)} MB frei, mindestens ${String(mindestMb)} MB nötig.\n` +
    `Platz schaffen oder mit TURNED_TESTABLAGE einen anderen Ablageort wählen. Testlauf nicht gestartet.`
  );
}

function starten(argumente: string[]): void {
  const vorbereiten = argumente[0] === "--vorbereiten";
  const [befehl, ...rest] = vorbereiten ? argumente.slice(1) : argumente;
  const ort = testablageOrt();
  mkdirSync(ort, { recursive: true });
  if (vorbereiten) {
    verwaisteResteRaeumen(ort);
    const meldung = platzFehlt(ort, process.env);
    if (meldung !== null) {
      console.error(meldung);
      process.exit(1);
    }
  }
  if (befehl === undefined) return;
  const kind = spawn(befehl, rest, {
    stdio: "inherit",
    env: { ...process.env, TMPDIR: ort, NODE_COMPILE_CACHE: join(ort, "node-compile-cache") },
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => kind.kill(signal));
  kind.on("error", (fehler) => {
    console.error(`${befehl} nicht gestartet: ${fehler.message}`);
    process.exit(1);
  });
  kind.on("exit", (code, signal) => {
    process.exit(code ?? (signal === null ? 1 : 128));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) starten(process.argv.slice(2));
