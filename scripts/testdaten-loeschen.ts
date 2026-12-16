// Löscht, was beim Testen von Hand entstanden ist: Themen, Dokumente, Sessions, Notizen und alles andere aller Konten.
// Konten, Einstellungen, Modellwahl und Tokenverbrauch bleiben. Nur für die Datenbank für die Entwicklung.
// Aufruf: npm run testdaten:loeschen           zeigt nur, was es löschen würde
//         npm run testdaten:loeschen -- --ja   löscht
import { mitDatenbank } from "./db/dev-datenbank";
import { testdaten } from "./db/testdaten";
import { ablageImOrdner } from "../src/server/dokumente/ablage";
import { konfigurationLesen } from "../src/server/konfiguration";

const argumente = process.argv.slice(2);
if (argumente.some((a) => a !== "--ja")) {
  console.error("Aufruf: npm run testdaten:loeschen [-- --ja]");
  process.exit(1);
}
const loeschen = argumente.includes("--ja");

const k = konfigurationLesen();
try {
  const { tabellen, konten } = await mitDatenbank(k.DATABASE_URL, () =>
    testdaten({ url: k.DATABASE_URL, ablage: ablageImOrdner(k.ABLAGE_ORDNER), loeschen }),
  );
  for (const { name, anzahl } of tabellen) console.log(`${String(anzahl).padStart(6)}  ${name}`);
  if (tabellen.length === 0) console.log("Keine Testdaten da.");
  else if (loeschen) console.log("Gelöscht, samt den hochgeladenen Dateien.");
  else console.log("Nichts gelöscht. Zum Löschen: npm run testdaten:loeschen -- --ja");
  console.log(`Diese Konten bleiben: ${konten.join(", ")}`);
} catch (fehler) {
  console.error(fehler instanceof Error ? fehler.message : fehler);
  process.exitCode = 1;
}
