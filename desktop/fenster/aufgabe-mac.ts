// Ticket 611: launchd, der Dienst des Mac für geplante Starte, startet Turned zur gewählten Zeit kurz, dazwischen läuft
// nichts. Belege von Apple im Ticket. Die Aufgabe ist eine Datei im Benutzerordner und braucht keine Administratorrechte.
// Ein Mac hat kein Deinstallieren: Bleibt die Datei nach dem Löschen von Turned liegen, findet `open` nichts und endet.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { alsXmlText, ERINNERN, type Aufgabe } from "./erinnerung";

const NAME = "ch.turned.app.erinnerung";

/** Aus Turned.app/Contents/MacOS/Turned wird Turned.app. */
const paketAlsXml = (programm: string) => alsXmlText(dirname(dirname(dirname(programm))));

/**
 * Jeden Tag um `uhrzeit`. Schläft der Mac dann, holt launchd den Start beim Aufwachen nach. War er aus, holt launchd nichts
 * nach, darum startet `RunAtLoad` Turned auch bei jedem Anmelden, und `istFaellig` prüft, ob die Uhrzeit vorbeikam.
 * `open` macht Turned unabhängig von der Aufgabe, sonst beendete eine Änderung der Uhrzeit ein per Klick geöffnetes Turned.
 * `-n` übergibt das Argument auch einem laufenden Turned, `-g` lässt das Fenster der Person vorn.
 */
export function agentAlsPlist(programm: string, uhrzeit: string): string {
  const [stunde, minute] = uhrzeit.split(":").map(Number);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${NAME}</string>
  <key>AssociatedBundleIdentifiers</key>
  <string>ch.turned.app</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/open</string>
    <string>-n</string>
    <string>-g</string>
    <string>${paketAlsXml(programm)}</string>
    <string>--args</string>
    <string>${ERINNERN}</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${String(stunde)}</integer>
    <key>Minute</key>
    <integer>${String(minute)}</integer>
  </dict>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
`;
}

/** `zuhause`: Benutzerordner. `programm`: Pfad der ausführbaren Datei in Turned.app. */
export function macAufgabe(zuhause: string, programm: string): Aufgabe {
  const datei = join(zuhause, "Library", "LaunchAgents", `${NAME}.plist`);
  const bereich = `gui/${String(process.getuid?.() ?? "")}`;
  // Voller Pfad und Argumente als Liste, wie bei Windows.
  const launchctl = (...argumente: string[]) => promisify(execFile)("/bin/launchctl", argumente, { timeout: 30_000 });
  const entladen = async () => {
    // Scheitert, wenn launchd die Aufgabe nicht kennt. Dann ist nichts zu entladen.
    await launchctl("bootout", `${bereich}/${NAME}`).catch(() => undefined);
    rmSync(datei, { force: true });
  };
  return {
    setzen: async (uhrzeit) => {
      await entladen();
      mkdirSync(dirname(datei), { recursive: true });
      writeFileSync(datei, agentAlsPlist(programm, uhrzeit));
      try {
        await launchctl("bootstrap", bereich, datei);
      } catch (fehler) {
        rmSync(datei, { force: true });
        throw fehler;
      }
    },
    entfernen: entladen,
    vorhanden: () => Promise.resolve(existsSync(datei)),
    zeigtWoanders: () => existsSync(datei) && !readFileSync(datei, "utf8").includes(`<string>${paketAlsXml(programm)}</string>`),
  };
}
