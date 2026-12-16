// Setzt das Kostenlimit einer Person in Dollar pro Woche. Nur für den Gründer.
// Aufruf: npm run kostenlimit:setzen -- <benutzername> <dollar>
//         npm run kostenlimit:setzen -- <benutzername> start
// "start" löscht das eigene Limit. Dann gilt wieder der Startwert KOSTENLIMIT_DOLLAR_WOCHE aus der Konfiguration.
import { mitDatenbank } from "./db/dev-datenbank";
import { authErstellen } from "../src/server/auth";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { konfigurationLesen } from "../src/server/konfiguration";
import { kostenlimitSetzen } from "../src/server/konto";

const [benutzername, wert] = process.argv.slice(2);
const dollar = wert === "start" ? null : Number(wert);
if (!benutzername || wert === undefined || (dollar !== null && !(Number.isFinite(dollar) && dollar >= 0))) {
  console.error("Aufruf: npm run kostenlimit:setzen -- <benutzername> <dollar ab 0 | start>");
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
    await kostenlimitSetzen(auth, benutzername, dollar);
    console.log(
      dollar === null
        ? `Kostenlimit von ${benutzername}: Startwert, zurzeit ${String(k.KOSTENLIMIT_DOLLAR_WOCHE)} USD pro Woche.`
        : `Kostenlimit von ${benutzername}: ${String(dollar)} USD pro Woche.`,
    );
  } catch (fehler) {
    console.error("Kostenlimit nicht gesetzt:", fehler instanceof Error ? fehler.message : fehler);
    process.exitCode = 1;
  } finally {
    await schliessen();
  }
});
