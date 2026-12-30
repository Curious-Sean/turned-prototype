import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { direktaufrufMeldung } from "../scripts/prueflauf";
import type { BrowserUmgebung } from "./umgebung";

/**
 * Startet `browser/umgebung.ts`: pro Lauf eine eigene Datenbank und den Webserver mit der gebauten Oberfläche.
 * `npm run browser` baut die Oberfläche vorher, ein Lauf ohne diesen Befehl bricht hier ab (Ticket 162). Die Tests finden Server und Datenbank über die Umgebungsvariablen,
 * die diese Funktion setzt. Gibt das Aufräumen zurück.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const meldung = direktaufrufMeldung("browser");
  if (meldung !== null) throw new Error(meldung);
  const kind = spawn(process.execPath, ["--import", "tsx", "browser/umgebung.ts"], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const beendet = new Promise<void>((aufloesen) => kind.once("exit", () => { aufloesen(); }));
  const zeilen = createInterface({ input: kind.stdout });
  const erste = await new Promise<string | null>((aufloesen) => {
    zeilen.once("line", aufloesen);
    zeilen.once("close", () => { aufloesen(null); });
  });
  if (erste === null) throw new Error("Testumgebung nicht gestartet, siehe Meldung oben");
  const umgebung = JSON.parse(erste) as BrowserUmgebung;
  process.env.TURNED_BROWSER_URL = umgebung.adresse;
  process.env.TURNED_BROWSER_DATENBANK = umgebung.datenbank;
  process.env.TURNED_BROWSER_GEHEIMNIS = umgebung.geheimnis;
  process.env.TURNED_BROWSER_MERKMAL = umgebung.merkmal;
  return async () => {
    if (kind.exitCode === null) kind.kill("SIGTERM");
    await beendet;
  };
}
