// Erneuert die Kopie des Modellkatalogs im Repo aus https://models.dev/api.json (Ticket 56).
// Aufruf: npm run katalog:kopie
// Die Kopie gilt, solange der Server keine geladene Fassung in der Datenbank hat. Der Abruf sendet keine Daten über Personen.
import { writeFileSync } from "node:fs";
import { KATALOG_URL, KOPIE_PFAD, kopieAus } from "../src/server/gateway/katalog";

const antwort = await fetch(KATALOG_URL, { signal: AbortSignal.timeout(30_000) });
if (!antwort.ok) {
  console.error(`Kopie nicht erneuert: ${KATALOG_URL} antwortet ${String(antwort.status)}`);
  process.exit(1);
}
const text = kopieAus(await antwort.json());
if (text === undefined) {
  console.error(`Kopie nicht erneuert: Die Antwort von ${KATALOG_URL} besteht das Schema nicht.`);
  process.exit(1);
}
writeFileSync(KOPIE_PFAD, text);
console.log(`Kopie des Modellkatalogs erneuert: ${KOPIE_PFAD.pathname}`);
