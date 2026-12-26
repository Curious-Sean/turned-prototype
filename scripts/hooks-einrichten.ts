// Schaltet die Git-Hooks aus .githooks ein. Läuft als Skript "prepare" nach `npm ci` und `npm install` (Ticket 415).
// Wer Turned als ZIP lädt, hat keinen Ordner .git und oft kein Git: Dann gibt es nichts einzurichten, und das Skript
// endet still mit Erfolg. Ein Fehler hier liesse `npm ci` rot enden, obwohl alle Pakete installiert sind.
// Als Node-Skript statt als Shell-Zeile, weil npm Skripte unter Windows mit cmd.exe ausführt.
import { spawnSync } from "node:child_process";

const imArbeitsordner = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { stdio: "ignore" }).status === 0;
if (imArbeitsordner) {
  const ergebnis = spawnSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "inherit" });
  process.exit(ergebnis.status ?? 1);
}
