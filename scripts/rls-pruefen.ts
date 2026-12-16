// Startet einen leeren Test-Postgres, spielt alle Migrationen ein und prüft die Row-Level Security.
// Aufruf: npm run rls. Exit-Code 0 heisst bestanden, 1 durchgefallen.
import { rmSync } from "node:fs";
import { postgresStarten } from "./db/embedded";
import { randomBytes } from "node:crypto";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { rlsPruefen } from "./rls/pruefung";
import { testordnerAnlegen } from "./testablage";

const verzeichnis = testordnerAnlegen("turned-rls-pg-");
const pg = await postgresStarten({ verzeichnis, persistent: false });
let probleme: string[];
try {
  await migrieren(pg.url);
  const verbindungen = await rollenFreischalten(pg.url, randomBytes(32).toString("hex"));
  probleme = await rlsPruefen(pg.url, verbindungen);
} finally {
  await pg.stoppen();
  rmSync(verzeichnis, { recursive: true, force: true });
}

if (probleme.length === 0) {
  console.log("RLS-Prüfung bestanden: Keine Person sieht, ändert oder schreibt Zeilen einer anderen Person.");
} else {
  console.error("RLS-Prüfung durchgefallen:");
  for (const p of probleme) console.error(`  - ${p}`);
  process.exitCode = 1;
}
