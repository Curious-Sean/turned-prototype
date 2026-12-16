import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { postgresStarten } from "../scripts/db/embedded";
import { testablageOrt, testordnerAnlegen, verwaisteResteRaeumen } from "../scripts/testablage";

const ZWEI_STUNDEN = 2 * 60 * 60 * 1000;

let wurzel: string | undefined;
afterEach(() => {
  if (wurzel !== undefined) rmSync(wurzel, { recursive: true, force: true });
  wurzel = undefined;
});

/** Ein eigener Ablageort für einen Test, damit das Aufräumen keine Ordner laufender Testläufe sieht. */
function eigeneWurzel(): string {
  wurzel = testordnerAnlegen("turned-ablagetest-");
  return wurzel;
}

function ordner(ort: string, name: string, alterMs = 0): string {
  const pfad = join(ort, name);
  mkdirSync(pfad);
  if (alterMs > 0) altern(pfad, alterMs);
  return pfad;
}

function altern(pfad: string, alterMs: number): void {
  const zeit = new Date(Date.now() - alterMs);
  utimesSync(pfad, zeit, zeit);
}

/** Eine Prozessnummer, die sicher zu keinem laufenden Prozess gehört: die eines beendeten Kindprozesses. */
async function totePid(): Promise<number> {
  const kind = spawn(process.execPath, ["-e", ""]);
  await new Promise((aufloesen) => kind.once("exit", aufloesen));
  if (kind.pid === undefined) throw new Error("Kindprozess ohne Prozessnummer");
  return kind.pid;
}

describe("Ablageort der Testdaten", () => {
  it("liegt ohne Umgebungsvariable im Home-Verzeichnis, also auf der Festplatte und ausserhalb von /tmp und /workspace", () => {
    const ort = testablageOrt({});
    expect(ort.startsWith(homedir() + "/")).toBe(true);
    expect(ort.startsWith("/tmp")).toBe(false);
    expect(ort.startsWith("/workspace")).toBe(false);
  });

  it("folgt der Umgebungsvariable TURNED_TESTABLAGE", () => {
    expect(testablageOrt({ TURNED_TESTABLAGE: "/irgendwo/anders" })).toBe("/irgendwo/anders");
  });

  it("legt Testordner am Ablageort an", () => {
    const pfad = eigeneWurzel();
    expect(pfad.startsWith(testablageOrt() + "/turned-ablagetest-")).toBe(true);
    expect(existsSync(pfad)).toBe(true);
  });
});

describe("Aufräumen verwaister Reste", () => {
  it("entfernt alte leere Ordner und lässt junge leere Ordner stehen, weil ein laufender Lauf sie gerade angelegt haben kann", () => {
    const ort = eigeneWurzel();
    const alt = ordner(ort, "turned-test-ablage-alt", ZWEI_STUNDEN);
    const jung = ordner(ort, "turned-test-ablage-jung");

    verwaisteResteRaeumen(ort);

    expect(existsSync(alt)).toBe(false);
    expect(existsSync(jung)).toBe(true);
  });

  it("entfernt einen Datenbankordner, dessen Postgres-Prozess nicht mehr läuft", async () => {
    const ort = eigeneWurzel();
    const tot = ordner(ort, "turned-test-pg-tot");
    writeFileSync(join(tot, "PG_VERSION"), "17\n");
    writeFileSync(join(tot, "postmaster.pid"), `${String(await totePid())}\n${tot}\n`);

    verwaisteResteRaeumen(ort);

    expect(existsSync(tot)).toBe(false);
  });

  it("lässt den Datenbankordner eines laufenden Postgres stehen, auch wenn er alt ist", async () => {
    const ort = eigeneWurzel();
    const verzeichnis = join(ort, "turned-test-pg-laufend");
    const laufend = await postgresStarten({ verzeichnis, persistent: false });
    try {
      altern(verzeichnis, ZWEI_STUNDEN);

      verwaisteResteRaeumen(ort);

      expect(existsSync(join(verzeichnis, "PG_VERSION"))).toBe(true);
    } finally {
      await laufend.stoppen();
    }
  });

  it("lässt Ordner mit Inhalt stehen, die keine Datenbank sind, und fremde Ordner am Ablageort", () => {
    const ort = eigeneWurzel();
    const mitInhalt = ordner(ort, "turned-test-ablage-voll");
    writeFileSync(join(mitInhalt, "datei.pdf"), "x");
    altern(mitInhalt, ZWEI_STUNDEN);
    const fremd = ordner(ort, "node-compile-cache", ZWEI_STUNDEN);

    verwaisteResteRaeumen(ort);

    expect(existsSync(mitInhalt)).toBe(true);
    expect(existsSync(fremd)).toBe(true);
  });
});

describe("Startskript scripts/testablage.ts", () => {
  function starten(argumente: string[], env: Record<string, string>) {
    return spawnSync(process.execPath, ["scripts/testablage.ts", ...argumente], {
      env: { ...process.env, ...env },
      encoding: "utf8",
    });
  }

  it("lenkt Zwischenspeicher und temporäre Ordner von Node auf den Ablageort", () => {
    const ort = eigeneWurzel();
    const lauf = starten(
      [process.execPath, "-e", "console.log(JSON.stringify([require('os').tmpdir(), process.env.NODE_COMPILE_CACHE]))"],
      { TURNED_TESTABLAGE: ort },
    );
    expect(lauf.status).toBe(0);
    expect(JSON.parse(lauf.stdout)).toEqual([ort, join(ort, "node-compile-cache")]);
  });

  it("bricht mit --vorbereiten bei zu wenig freiem Platz mit einer klaren Meldung ab, ohne den Befehl zu starten", () => {
    const ort = eigeneWurzel();
    const lauf = starten(["--vorbereiten", process.execPath, "-e", "console.log('gestartet')"], {
      TURNED_TESTABLAGE: ort,
      TURNED_TESTABLAGE_MINDESTPLATZ_MB: String(1024 * 1024 * 1024),
    });
    expect(lauf.status).toBe(1);
    expect(lauf.stdout).not.toContain("gestartet");
    expect(lauf.stderr).toContain(`Zu wenig freier Platz in ${ort}`);
  });

  it("räumt mit --vorbereiten verwaiste Reste weg und startet danach den Befehl", () => {
    const ort = eigeneWurzel();
    const alt = ordner(ort, "turned-test-ablage-alt", ZWEI_STUNDEN);
    const lauf = starten(["--vorbereiten", process.execPath, "-e", "console.log('gestartet')"], { TURNED_TESTABLAGE: ort });
    expect(lauf.status).toBe(0);
    expect(lauf.stdout).toContain("gestartet");
    expect(existsSync(alt)).toBe(false);
  });

  it("gibt den Exit-Code des Befehls weiter", () => {
    const ort = eigeneWurzel();
    const lauf = starten([process.execPath, "-e", "process.exit(3)"], { TURNED_TESTABLAGE: ort });
    expect(lauf.status).toBe(3);
  });
});
