// Ticket 659: erzeugt einen Schlüssel, mit dem der Gründer neue Versionen unterschreibt. Nur er führt es aus, nie ein Agent.
// Der Weg Schritt für Schritt steht in docs/release.md, "Creating the signing keys".
//
// node schluessel-erzeugen.ts haupt <Ordner>
// node schluessel-erzeugen.ts reserve <Ordner>
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { OEFFENTLICHE } from "./fenster/unterschrift.ts";
import { befehl, passwortFragen } from "./passwort.ts";
import { ordnerPruefen, schluesselErzeugen, schluesselOeffnen } from "./schluesseldatei.ts";

const LAENGE_MIN = 15;

befehl(async () => {
  const [rolle, ordner] = process.argv.slice(2);
  if ((rolle !== "haupt" && rolle !== "reserve") || ordner === undefined) throw new Error("So geht es: node schluessel-erzeugen.ts haupt <Ordner>, danach node schluessel-erzeugen.ts reserve <anderer Ordner>");
  if (OEFFENTLICHE[rolle] !== null) throw new Error(`In desktop/fenster/oeffentliche-schluessel.json steht schon ein Schlüssel "${rolle}". Ein neuer würde ihn ersetzen, das macht dieses Skript nicht.`);
  ordnerPruefen(ordner);
  const passwort = await passwortFragen(`Neues Passwort, mindestens ${LAENGE_MIN} Zeichen (es bleibt unsichtbar): `);
  if (Array.from(passwort).length < LAENGE_MIN) throw new Error("Das Passwort ist zu kurz. Es ist nichts entstanden.");
  if ((await passwortFragen("Dasselbe Passwort noch einmal: ")) !== passwort) throw new Error("Die Passwörter sind verschieden. Es ist nichts entstanden.");
  const { pfad, oeffentlich } = await schluesselErzeugen(rolle, ordner, passwort);
  await schluesselOeffnen(pfad, passwort);
  const code = join(import.meta.dirname, "fenster", "oeffentliche-schluessel.json");
  writeFileSync(code, `${JSON.stringify({ ...OEFFENTLICHE, [rolle]: oeffentlich }, null, 2)}\n`);
  console.log(`Geheimer Schlüssel, verschlüsselt: ${pfad}`);
  console.log(`Öffentlicher Schlüssel, eingetragen in ${code}: ${oeffentlich}`);
});
