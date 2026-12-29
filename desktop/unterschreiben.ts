// Ticket 659: der Schritt nach dem Bauen. Unterschreibt die Angaben zu allen Dateien in desktop/ergebnis mit dem Schlüssel
// des Gründers. Nur er führt es aus, nie ein Agent.
//
// node unterschreiben.ts <Schlüsseldatei>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { angabenDatei, SCHLUESSEL } from "./fenster/unterschrift.ts";
import { befehl, passwortFragen } from "./passwort.ts";
import { schluesselOeffnen } from "./schluesseldatei.ts";
import { SYSTEME, versionUnterschreiben } from "./version-unterschreiben.ts";

befehl(async () => {
  const [datei] = process.argv.slice(2);
  if (datei === undefined) throw new Error("So geht es: node unterschreiben.ts <Schlüsseldatei>");
  const ergebnis = join(import.meta.dirname, "ergebnis");
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as { version: string };
  const geheim = await schluesselOeffnen(datei, await passwortFragen(`Passwort des Schlüssels für Version ${version} (es bleibt unsichtbar): `));
  const fertig = await versionUnterschreiben({ ergebnis, version, geheim, schluessel: SCHLUESSEL });
  for (const a of fertig) console.log(`Unterschrieben: ${a.datei}, Angaben in ${join(ergebnis, angabenDatei(a.system))}`);
  for (const system of SYSTEME) if (!fertig.some((a) => a.system === system)) console.log(`Nicht gebaut und darum nicht unterschrieben: ${system}`);
});
