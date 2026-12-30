// Startet die ganze App für die Entwicklung: Datenbank, Server und Oberfläche (Ticket 178).
// Aufruf: npm run dev. Ctrl+C beendet alle drei. Endet einer der drei, enden die anderen auch.
// Angaben nach `--` gehen an die Oberfläche: `npm run dev -- --host` macht sie von ausserhalb des Containers erreichbar.
// Läuft die Datenbank schon, etwa durch `npm run dev:db`, nutzt das Skript sie und lässt sie am Ende laufen.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { beiAbbruch, devDatenbankStarten, devOrt, erreichbar } from "./db/dev-datenbank";

/** So lange darf ein Prozess nach SIGTERM aufräumen, danach beendet ihn SIGKILL. */
const GEDULD_MS = 5000;

const eigeneDatenbank = (await erreichbar(devOrt().port)) ? null : await devDatenbankStarten();
console.log(eigeneDatenbank ? "Datenbank gestartet." : "Datenbank läuft schon, sie bleibt am Ende offen.");

// Ticket 696: Der Server nimmt nur Anfragen mit diesem Merkmal an. Vite setzt es beim Weiterleiten (vite.config.ts).
const env = { ...process.env, APP_MERKMAL: randomBytes(32).toString("hex") };
const kinder: ChildProcess[] = [
  spawn("tsx", ["watch", "src/server/index.ts"], { stdio: "inherit", env }),
  spawn("vite", process.argv.slice(2), { stdio: "inherit", env }),
];

function beendet(kind: ChildProcess): Promise<void> {
  if (kind.exitCode !== null || kind.signalCode !== null) return Promise.resolve();
  return new Promise((aufloesen) => {
    const notbremse = setTimeout(() => kind.kill("SIGKILL"), GEDULD_MS);
    kind.once("exit", () => {
      clearTimeout(notbremse);
      aufloesen();
    });
    kind.kill("SIGTERM");
  });
}

async function allesBeenden(): Promise<void> {
  await Promise.all(kinder.map(beendet));
  await eigeneDatenbank?.stoppen();
}

let endet = false;
function wegenKind(grund: string): void {
  if (endet) return;
  endet = true;
  console.error(`${grund} Die App wird beendet.`);
  void allesBeenden().finally(() => process.exit(1));
}

beiAbbruch(() => {
  endet = true;
  return allesBeenden();
});
for (const kind of kinder) {
  const name = kind.spawnargs.join(" ");
  kind.once("error", (fehler) => {
    wegenKind(`"${name}" liess sich nicht starten: ${fehler.message}.`);
  });
  kind.once("exit", () => {
    wegenKind(`"${name}" hat geendet.`);
  });
}
console.log("Oberfläche: http://localhost:5173. Ctrl+C beendet Datenbank, Server und Oberfläche.");
