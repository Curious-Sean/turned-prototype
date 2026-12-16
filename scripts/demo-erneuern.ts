// Ticket 41: Erneuert die Demo, das Mockup als eigene Seite unter /demo/ (entschieden vom Gründer am 14.12.2026).
// Aufruf: npm run demo:erneuern [Pfad zum Mockup]
// Kopiert index.html des Mockups nach src/web/public/demo/. Einzige Änderung: Die Zeile, die eine Verbindung zu Google
// Fonts vorbereitet, fällt weg. Das Mockup bringt seine Schriften selbst mit, und so geht keine Verbindung an einen
// fremden Server.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const quelle = process.argv[2] ?? "/workspace/turned/Turned Mockup/index.html";
const ziel = new URL("../src/web/public/demo/index.html", import.meta.url);
const VORVERBINDUNG = String.raw`<link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n`;

const text = readFileSync(quelle, "utf8");
if (!text.includes(VORVERBINDUNG)) {
  console.error(`Demo nicht erneuert: ${quelle} enthält die erwartete Zeile zu Google Fonts nicht. Prüf das Mockup von Hand.`);
  process.exit(1);
}
mkdirSync(new URL(".", ziel), { recursive: true });
writeFileSync(ziel, text.replace(VORVERBINDUNG, ""));
console.log(`Demo erneuert: ${ziel.pathname}`);
