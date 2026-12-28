// Setzt das Passwort eines Kontos zurück, wenn die Person es vergessen hat (Ticket 538).
// Aufruf: npm run passwort:zuruecksetzen -- <benutzername>
// Das Skript zeigt einmal ein neues Startpasswort. Beim nächsten Login wählt die Person ein eigenes. Ihre Daten bleiben.
import { befehlAusfuehren, passwortZuruecksetzenBefehl } from "./konto-befehl";

const namen = process.argv.slice(2);
const benutzername = namen[0];
if (!benutzername || namen.length > 1) {
  console.error("Aufruf: npm run passwort:zuruecksetzen -- <benutzername>");
  process.exit(1);
}

await befehlAusfuehren((auth) => passwortZuruecksetzenBefehl(auth, benutzername), "Passwort nicht zurückgesetzt:");
