// Anstehen für Prüfläufe: Über alle Worktrees hinweg rechnen höchstens N Prüfläufe gleichzeitig, weitere
// warten, bis ein Platz frei wird (Ticket 128). Ohne sie starten mehrere Sitzungen mehr Prozesse, als der Rechner
// Kerne hat, und jeder Lauf wird langsamer, als wenn er angestanden wäre. Nicht zu verwechseln mit der Warteschlange
// der Einleseaufträge in src/server/dokumente/warteschlange.ts.
//
// Als Startskript: `node scripts/prueflauf.ts <befehl> [argumente…]` nimmt einen Platz, startet den Befehl
// und gibt den Platz danach frei. Vorgabe sind 3 Plätze, änderbar mit TURNED_PRUEFLAEUFE.
//
// Ein Platz ist eine Sperre auf einer Datei unter ~/.cache/turned-prueflaeufe (änderbar mit
// TURNED_PRUEFLAUF_PLAETZE), gehalten vom Programm `flock`. Der Ort liegt bewusst ausserhalb der Worktrees und der
// Testablage, damit alle Sitzungen dieselben Plätze sehen. Die Sperre hängt an einem Hilfsprozess, der endet,
// sobald dieses Skript endet, auch nach einem Absturz oder `kill -9`. Niemand muss aufräumen.
//
// Läuft ohne tsx direkt in Node (Typen werden nur entfernt), darum keine Imports aus dem Projekt.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Gemessen am 13.12.2026 auf 8 Kernen: 3 gleichzeitige Läufe von `npm run pruefen` bestehen und sind zusammen am
 * schnellsten. 5 gleichzeitige scheitern alle an Zeitgrenzen in test/rls.test.ts. 2 Plätze mit 3 Arbeitsprozessen
 * bestehen, brauchen für dieselbe Arbeit aber mehr als doppelt so lang, weil Kerne leer bleiben.
 */
const VORGABE_PLAETZE = 3;
/** So antwortet `flock`, wenn die Sperre schon vergeben ist. */
const CODE_BELEGT = 222;
const PAUSE_MS = 1000;
/** Gesetzt für alles, was innerhalb eines Platzes läuft. Ein Aufruf darin nimmt keinen zweiten Platz. */
const IM_PLATZ = "TURNED_IM_PRUEFLAUF";

/**
 * Meldung für einen Testlauf, der nicht über dieses Skript gestartet wurde, sonst null. Ein direkter Aufruf von
 * Playwright oder Vitest überspringt die Plätze hier und den Ablageort aus scripts/testablage.ts, die Testdaten
 * füllen dann /tmp. Bei Playwright fehlt zusätzlich der Bau der Oberfläche: Ein alter Bau prüft alten Code und
 * meldet falsch grün (Ticket 162).
 */
export function direktaufrufMeldung(lauf: "browser" | "test", env: NodeJS.ProcessEnv = process.env): string | null {
  if (env[IM_PLATZ] !== undefined) return null;
  if (lauf === "browser") {
    return (
      "Browser-Tests starten über npm run browser, einzelne Dateien mit: npm run browser -- <datei>\n" +
      "Der Befehl baut die Oberfläche vorher neu. Ein direkter Aufruf von Playwright prüft einen alten oder fehlenden Bau."
    );
  }
  return (
    "Tests starten über npm run test, einzelne Dateien mit: npm run test -- <datei>\n" +
    "Der Befehl reiht den Lauf in die Plätze für Prüfläufe ein und legt die Testdaten auf die Festplatte statt nach /tmp."
  );
}

function ganzzahlAb1(wert: string | undefined): number | null {
  if (wert === undefined || !/^\d+$/.test(wert)) return null;
  const zahl = Number.parseInt(wert, 10);
  return zahl >= 1 ? zahl : null;
}

/** Wie viele Prüfläufe gleichzeitig rechnen dürfen. */
export function plaetze(env: NodeJS.ProcessEnv = process.env): number {
  return ganzzahlAb1(env.TURNED_PRUEFLAEUFE) ?? VORGABE_PLAETZE;
}

export function plaetzeOrt(env: NodeJS.ProcessEnv = process.env): string {
  return env.TURNED_PRUEFLAUF_PLAETZE ?? join(homedir(), ".cache", "turned-prueflaeufe");
}

/**
 * Obergrenze für parallele Arbeitsprozesse von Vitest in einem Lauf, änderbar mit TURNED_ARBEITER: alle Kerne
 * bis auf einen, der für Postgres bleibt. Bei 8 Kernen sind das 7. Eine engere Grenze (Kerne geteilt durch Plätze)
 * war in der Messung vom 13.12.2026 deutlich langsamer, weil die Tests viel auf Postgres warten und die Kerne
 * dabei nicht auslasten. Die Zahl gleichzeitiger Läufe begrenzen die Plätze.
 */
export function arbeiterJeLauf(env: NodeJS.ProcessEnv = process.env, kerne: number = availableParallelism()): number {
  return ganzzahlAb1(env.TURNED_ARBEITER) ?? Math.max(1, kerne - 1);
}

/**
 * Obergrenze für Playwright, änderbar mit TURNED_ARBEITER: die Hälfte der Kerne. Jeder Arbeitsprozess startet einen
 * eigenen Browser, der selbst mehrere Prozesse braucht. Bei 8 Kernen sind das 4.
 */
export function browserJeLauf(env: NodeJS.ProcessEnv = process.env, kerne: number = availableParallelism()): number {
  return ganzzahlAb1(env.TURNED_ARBEITER) ?? Math.max(1, Math.floor(kerne / 2));
}

/**
 * Versucht, einen Platz zu nehmen, ohne zu warten. Gibt den Hilfsprozess zurück, der die Sperre hält, oder null,
 * wenn der Platz belegt ist. Der Hilfsprozess liest von einer Leitung zu diesem Skript und endet, sobald sie
 * schliesst, also auch wenn dieses Skript ohne Aufräumen stirbt.
 */
function platzNehmen(datei: string): Promise<ChildProcess | null> {
  return new Promise((aufloesen, ablehnen) => {
    const halter = spawn(
      "flock",
      ["--nonblock", "--conflict-exit-code", String(CODE_BELEGT), datei, "sh", "-c", "echo belegt; exec cat"],
      { stdio: ["pipe", "pipe", "ignore"] },
    );
    halter.once("error", ablehnen);
    halter.stdout.once("data", () => {
      aufloesen(halter);
    });
    halter.once("exit", () => {
      aufloesen(null);
    });
  });
}

function pause(ms: number): Promise<void> {
  return new Promise((aufloesen) => setTimeout(aufloesen, ms));
}

/** Wartet, bis ein Platz frei ist, und nimmt ihn. Gibt null zurück, wenn `flock` fehlt: Dann läuft der Befehl ohne Anstehen. */
async function anstehen(env: NodeJS.ProcessEnv): Promise<ChildProcess | null> {
  const ort = plaetzeOrt(env);
  const anzahl = plaetze(env);
  mkdirSync(ort, { recursive: true });
  const beginn = Date.now();
  let gemeldet = false;
  for (;;) {
    for (let nummer = 1; nummer <= anzahl; nummer++) {
      let halter: ChildProcess | null;
      try {
        halter = await platzNehmen(join(ort, `platz-${String(nummer)}.lock`));
      } catch {
        console.error("Anstehen für Prüfläufe ausgelassen: Das Programm flock fehlt. Der Lauf startet sofort.");
        return null;
      }
      if (halter !== null) {
        if (gemeldet) {
          const sekunden = Math.round((Date.now() - beginn) / 1000);
          console.error(`Platz frei nach ${String(sekunden)} s, der Prüflauf startet.`);
        }
        return halter;
      }
    }
    if (!gemeldet) {
      console.error(
        `Warte auf einen freien Platz: Alle Plätze für Prüfläufe sind belegt (${String(anzahl)}). Mehr laufen nicht ` +
          `gleichzeitig, damit sie sich nicht bremsen (TURNED_PRUEFLAEUFE, Ticket 128).`,
      );
      gemeldet = true;
    }
    await pause(PAUSE_MS);
  }
}

async function starten(argumente: string[]): Promise<void> {
  const [befehl, ...rest] = argumente;
  if (befehl === undefined) {
    console.error("Aufruf: node scripts/prueflauf.ts <befehl> [argumente…]");
    process.exit(2);
  }
  const halter = process.env[IM_PLATZ] === undefined ? await anstehen(process.env) : null;
  const kind = spawn(befehl, rest, { stdio: "inherit", env: { ...process.env, [IM_PLATZ]: "1" } });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => kind.kill(signal));
  kind.on("error", (fehler) => {
    console.error(`${befehl} nicht gestartet: ${fehler.message}`);
    process.exit(1);
  });
  kind.on("exit", (code, signal) => {
    halter?.stdin?.end();
    process.exit(code ?? (signal === null ? 1 : 128));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await starten(process.argv.slice(2));
