// Startet nur Postgres für die Entwicklung und spielt die Migrationen ein. Den Ordner bestimmt devVerzeichnis.
// Aufruf: npm run dev:db. Läuft, bis du Ctrl+C drückst. Für die ganze App: npm run dev.
import { beiAbbruch, devDatenbankStarten } from "./dev-datenbank";

const pg = await devDatenbankStarten();
beiAbbruch(pg.stoppen);
console.log(`Postgres läuft. DATABASE_URL=${pg.url}`);
