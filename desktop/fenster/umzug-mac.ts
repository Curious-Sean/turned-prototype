// Ticket 795: Auf dem Mac soll nach dem Aktualisieren nur ein Turned bleiben. Ausserhalb von "Programme" geöffnet, kopiert
// es sich dorthin und legt das alte in den Papierkorb. Electrons `moveToApplicationsFolder` behält den Dateinamen: Aus
// "Turned 2.app" in "Downloads" würde ein zweites Programm neben "Turned.app".
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, readlinkSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { neuerAls } from "./aktualisierung";

export const ZIEL = "/Applications/Turned.app";
const ausfuehren = promisify(execFile);

/** Ob `version` das Turned unter `paket` ersetzen darf: Es fehlt, ist älter oder unlesbar. */
export function darfErsetzen(paket: string, version: string): boolean {
  const datei = join(paket, "Contents", "Info.plist");
  if (!existsSync(datei)) return true;
  const vorhandene = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(datei, "utf8"))?.[1];
  return vorhandene === undefined || neuerAls(version, vorhandene);
}

/**
 * Ob schon ein Turned mit diesen Daten läuft. Liest die Sperre von Chromium, ein Verweis auf "<Computer>-<Prozess>".
 * `requestSingleInstanceLock` taugt zum Nachsehen nicht: Es meldet sich beim anderen, und das startet sich dann nach dem
 * Beenden selbst wieder.
 */
export function laeuftSchon(fensterdaten: string): boolean {
  try {
    const prozess = readlinkSync(join(fensterdaten, "SingletonLock")).split("-").at(-1) ?? "";
    return execFileSync("/bin/ps", ["-o", "comm=", "-p", prozess], { encoding: "utf8" }).includes("Turned");
  } catch {
    return false;
  }
}

/** Erst kopieren, dann das alte weglegen: Scheitert das Kopieren, bleibt es. `programm`: die ausführbare Datei in Turned.app. */
export async function verschieben(programm: string, inPapierkorb: (pfad: string) => Promise<void>): Promise<void> {
  const quelle = dirname(dirname(dirname(programm)));
  const kopie = `${ZIEL}.neu`;
  rmSync(kopie, { recursive: true, force: true });
  // Ohne das Merkmal "aus dem Internet geladen", sonst fragte macOS nach der Freigabe der Person gleich noch einmal.
  await ausfuehren("/usr/bin/ditto", ["--noqtn", quelle, kopie]);
  if (existsSync(ZIEL)) await inPapierkorb(ZIEL);
  renameSync(kopie, ZIEL);
  // macOS startet geladene Programme oft aus einem schreibgeschützten Abbild. Dann bleibt die geladene Datei liegen.
  await inPapierkorb(quelle).catch(() => undefined);
}

/** `-n`, weil dieses Turned noch läuft und `open` sonst nur dieses nach vorn holte. */
export const zielOeffnen = () => ausfuehren("/usr/bin/open", ["-n", ZIEL]);
