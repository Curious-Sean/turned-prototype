// Legt ein Konto an. Nur für den Gründer.
// Aufruf: npm run konto:anlegen -- <benutzername> [--administrator]
// Das Startpasswort erzeugt das Skript selbst und zeigt es einmal an. Beim ersten Login wählt die Person ein eigenes.
// Mit --administrator hat das Konto die Rolle Administrator (ADR 0007, Ticket 50). Gibt es das Konto schon, bekommt es
// nur die Rolle, Passwort und Daten bleiben.
import { randomBytes } from "node:crypto";
import { mitDatenbank } from "./db/dev-datenbank";
import { authErstellen } from "../src/server/auth";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { konfigurationLesen } from "../src/server/konfiguration";
import { administratorMachen, kontoAnlegen } from "../src/server/konto";

const argumente = process.argv.slice(2);
const administrator = argumente.includes("--administrator");
const namen = argumente.filter((a) => a !== "--administrator");
const benutzername = namen[0];
if (!benutzername || namen.length > 1) {
  console.error("Aufruf: npm run konto:anlegen -- <benutzername> [--administrator]");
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
  const name = benutzername.trim().toLowerCase();
  try {
    const ctx = await auth.$context;
    const bestehend = await ctx.adapter.findOne({ model: "user", where: [{ field: "username", value: name }] });
    if (administrator && bestehend) {
      await administratorMachen(auth, name);
      console.log(`${name} ist jetzt Administrator.`);
    } else {
      const startpasswort = randomBytes(12).toString("base64url");
      await kontoAnlegen(auth, { benutzername, startpasswort, administrator });
      const rolle = administrator ? "\n  Rolle: Administrator" : "";
      console.log(`Konto angelegt.\n  Benutzername: ${name}\n  Startpasswort: ${startpasswort}${rolle}`);
    }
  } catch (fehler) {
    console.error("Konto nicht angelegt:", fehler instanceof Error ? fehler.message : fehler);
    process.exitCode = 1;
  } finally {
    await schliessen();
  }
});
