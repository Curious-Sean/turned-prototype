// Was die Skripte konto:anlegen und passwort:zuruecksetzen tun, ohne den Start als eigener Prozess. Tests rufen die
// Funktionen direkt auf: Ein Start lädt den ganzen Server und dauert unter Last Sekunden (Ticket 136).
import { authErstellen, type Auth } from "../src/server/auth";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { konfigurationLesen } from "../src/server/konfiguration";
import { administratorMachen, kontoAnlegen, passwortZuruecksetzen, startpasswortErzeugen } from "../src/server/konto";
import { mitDatenbank } from "./db/dev-datenbank";

/** Legt ein Konto an. Gibt es den Benutzernamen schon, vergibt `administrator` nur die Rolle. Ergibt die Ausgabe. */
export async function kontoAnlegenBefehl(auth: Auth, benutzername: string, administrator: boolean): Promise<string> {
  const name = benutzername.trim().toLowerCase();
  const ctx = await auth.$context;
  const bestehend = await ctx.adapter.findOne({ model: "user", where: [{ field: "username", value: name }] });
  if (administrator && bestehend) {
    await administratorMachen(auth, name);
    return `${name} ist jetzt Administrator.`;
  }
  const startpasswort = startpasswortErzeugen();
  await kontoAnlegen(auth, { benutzername, startpasswort, administrator });
  const rolle = administrator ? "\n  Rolle: Administrator" : "";
  return `Konto angelegt.\n  Benutzername: ${name}\n  Startpasswort: ${startpasswort}${rolle}`;
}

export async function passwortZuruecksetzenBefehl(auth: Auth, benutzername: string): Promise<string> {
  const { name, startpasswort } = await passwortZuruecksetzen(auth, benutzername);
  return `Passwort zurückgesetzt.\n  Benutzername: ${name}\n  Startpasswort: ${startpasswort}`;
}

/** Führt einen Befehl mit der Datenbank aus `.env` aus. Ein Fehler steht auf stderr, der Exit-Code ist dann 1. */
export async function befehlAusfuehren(befehl: (auth: Auth) => Promise<string>, fehlertext: string): Promise<void> {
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
      console.log(await befehl(auth));
    } catch (fehler) {
      console.error(fehlertext, fehler instanceof Error ? fehler.message : fehler);
      process.exitCode = 1;
    } finally {
      await schliessen();
    }
  });
}
