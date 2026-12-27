// Eigener Prozess für `browser/global-setup.ts`: startet einen leeren Postgres und den echten Webserver aus
// `src/server/index.ts` darauf, auf freien Ports. Meldet Adresse, Datenbank und Geheimnis als eine Zeile JSON.
// Räumt auf, sobald der Elternprozess SIGTERM schickt oder die Eingabe schliesst, also auch nach einem Absturz.
// Eigener Prozess, weil embedded-postgres sich in den Prozess einhakt, der es lädt, und beim Beenden des
// Testlaufs sonst eine Warnung schreibt.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, rmSync } from "node:fs";
import path from "node:path";
import { freienPortHolen, postgresStarten } from "../scripts/db/embedded";
import { STANDARD_MODELL } from "../src/server/gateway/anbieter";
import { URHEBER } from "../src/shared/betreiber";
import { testordnerAnlegen } from "../scripts/testablage";

export interface BrowserUmgebung {
  adresse: string;
  datenbank: string;
  geheimnis: string;
}

const verzeichnis = testordnerAnlegen("turned-browser-pg-");
const ablage = testordnerAnlegen("turned-browser-ablage-");
// Ticket 466: Eine nachgestellte Claude Code CLI vorn im PATH, damit kein Test das Abo dieses Rechners verbraucht.
const cli = testordnerAnlegen("turned-browser-cli-");
copyFileSync("test/claude-code-attrappe.js", path.join(cli, "claude"));
chmodSync(path.join(cli, "claude"), 0o755);
const pg = await postgresStarten({ verzeichnis, persistent: false });
const port = await freienPortHolen();
const adresse = `http://127.0.0.1:${String(port)}`;
const geheimnis = randomBytes(32).toString("hex");

// Turny wird nicht aufgerufen. Der Schlüssel ist nur ein Platzhalter, damit der Server startet.
const server = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], {
  env: {
    ...process.env,
    PATH: [cli, process.env.PATH ?? ""].join(path.delimiter),
    DATABASE_URL: pg.url,
    BETTER_AUTH_SECRET: geheimnis,
    BASE_URL: adresse,
    VERTRAUTE_URSPRUENGE: adresse,
    PORT: String(port),
    TURNY_ANBIETER: "anthropic",
    TURNY_MODELL: STANDARD_MODELL.anthropic,
    ANTHROPIC_API_KEY: "nur-fuer-browser-tests",
    // Ticket 51: Die Einstellungen bieten den eigenen Schlüssel nur mit Geheimnis an.
    SCHLUESSEL_GEHEIMNIS: randomBytes(32).toString("hex"),
    ABLAGE_ORDNER: ablage,
    // Ticket 542: Das Impressum zeigt so den Gründer, wie auf seiner eigenen Instanz.
    BETREIBER_NAME: URHEBER.name,
    BETREIBER_KONTAKT: URHEBER.kontakt,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
// Die Ausgabe des Servers erscheint nur, wenn er nicht startet.
let ausgabe = "";
server.stdout.on("data", (d: Buffer) => (ausgabe += d.toString()));
server.stderr.on("data", (d: Buffer) => (ausgabe += d.toString()));
const beendet = new Promise<void>((aufloesen) => server.once("exit", () => { aufloesen(); }));

let aufgeraeumt: Promise<void> | null = null;
function aufraeumen(): Promise<void> {
  aufgeraeumt ??= (async () => {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await beendet;
    }
    await pg.stoppen();
    rmSync(verzeichnis, { recursive: true, force: true });
    rmSync(ablage, { recursive: true, force: true });
    rmSync(cli, { recursive: true, force: true });
  })();
  return aufgeraeumt;
}

function aufraeumenUndEnden(): void {
  void aufraeumen().then(() => process.exit(0));
}
process.once("SIGTERM", aufraeumenUndEnden);
process.stdin.resume();
process.stdin.once("close", aufraeumenUndEnden);

try {
  await bereit();
} catch (fehler) {
  console.error(`Webserver nicht gestartet: ${fehler instanceof Error ? fehler.message : String(fehler)}\n${ausgabe}`);
  await aufraeumen();
  process.exit(1);
}
const umgebung: BrowserUmgebung = { adresse, datenbank: pg.url, geheimnis };
console.log(JSON.stringify(umgebung));

/**
 * Wartet, bis GET /api/ich antwortet. Ohne Anmeldung ist das 401.
 * Bis zu 240 s: Im Haupt-Checkout auf dem Windows-Mount übersetzt tsx den Server deutlich langsamer
 * (gemessen 10.12.2026: über 60 s, im Worktree auf ext4 2 s).
 */
async function bereit(): Promise<void> {
  const ende = Date.now() + 240_000;
  while (Date.now() < ende) {
    if (server.exitCode !== null) throw new Error("Prozess beendet");
    try {
      const antwort = await fetch(`${adresse}/api/ich`);
      if (antwort.status === 401) return;
    } catch {
      // Noch nicht erreichbar.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Zeitüberschreitung nach 240 s");
}
