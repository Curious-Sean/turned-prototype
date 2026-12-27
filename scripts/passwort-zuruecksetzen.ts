// Setzt das Passwort eines Kontos zurück, wenn die Person es vergessen hat (Ticket 538).
// Aufruf: npm run passwort:zuruecksetzen -- <benutzername>
// Das Skript zeigt einmal ein neues Startpasswort. Beim nächsten Login wählt die Person ein eigenes. Ihre Daten bleiben.
import { mitDatenbank } from "./db/dev-datenbank";
import { authErstellen } from "../src/server/auth";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { konfigurationLesen } from "../src/server/konfiguration";
import { passwortZuruecksetzen } from "../src/server/konto";

const namen = process.argv.slice(2);
const benutzername = namen[0];
if (!benutzername || namen.length > 1) {
  console.error("Aufruf: npm run passwort:zuruecksetzen -- <benutzername>");
  process.exit(1);
}

const k = konfigurationLesen();
await mitDatenbank(k.DATABASE_URL, async () => {
  await migrieren(k.DATABASE_URL);
  const verbindungen = await rollenFreischalten(k.DATABASE_URL, k.BETTER_AUTH_SECRET);
  const { auth, schliessen } = authErstellen(verbindungen.auth, {
    secret: k.BETTER_AUTH_SECRET,
    baseURL: k.BASE_URL,
    vertrauteUrspruenge: [],
  });
  try {
    const { name, startpasswort } = await passwortZuruecksetzen(auth, benutzername);
    console.log(`Passwort zurückgesetzt.\n  Benutzername: ${name}\n  Startpasswort: ${startpasswort}`);
  } catch (fehler) {
    console.error("Passwort nicht zurückgesetzt:", fehler instanceof Error ? fehler.message : fehler);
    process.exitCode = 1;
  } finally {
    await schliessen();
  }
});
