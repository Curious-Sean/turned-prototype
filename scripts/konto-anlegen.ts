// Legt ein Konto an. Nur für den Gründer.
// Aufruf: npm run konto:anlegen -- <benutzername> [--administrator]
// Das Startpasswort erzeugt das Skript selbst und zeigt es einmal an. Beim ersten Login wählt die Person ein eigenes.
// Mit --administrator hat das Konto die Rolle Administrator (ADR 0007, Ticket 50). Gibt es das Konto schon, bekommt es
// nur die Rolle, Passwort und Daten bleiben.
import { befehlAusfuehren, kontoAnlegenBefehl } from "./konto-befehl";

const argumente = process.argv.slice(2);
const administrator = argumente.includes("--administrator");
const namen = argumente.filter((a) => a !== "--administrator");
const benutzername = namen[0];
if (!benutzername || namen.length > 1) {
  console.error("Aufruf: npm run konto:anlegen -- <benutzername> [--administrator]");
  process.exit(1);
}

await befehlAusfuehren((auth) => kontoAnlegenBefehl(auth, benutzername, administrator), "Konto nicht angelegt:");
