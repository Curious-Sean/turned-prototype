// Bettet jedes eingelesene Dokument ohne Embeddings ein (Ticket 30): Dokumente von vor Ticket 30 und solche, bei denen
// Cohere beim Upload ausfiel. Schickt deren Seitentext und Bildbeschreibungen an Cohere. Darum startet der Server das
// nicht von selbst. Aufruf: npm run embeddings:nachholen. Ein zweiter Lauf findet nichts mehr. Die Aufrufe zählen zum
// Wochenlimit der Person, der das Dokument gehört; hat sie es erreicht, bleibt ihr Dokument offen (Ticket 158).
import { mitDatenbank } from "./db/dev-datenbank";
import { datenbankVerbinden } from "../src/server/db/client";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { cohereErstellen, embeddingsNachholen } from "../src/server/bedeutung";
import { kostenlimitAusDatenbank, verbrauchInDatenbank } from "../src/server/gateway";
import { dienstschluesselErstellen } from "../src/server/dienstschluessel";
import { schluesselPruefen } from "../src/server/schluesselpruefung";
import { konfigurationLesen } from "../src/server/konfiguration";

const k = konfigurationLesen();
await mitDatenbank(k.DATABASE_URL, async () => {
  await migrieren(k.DATABASE_URL);
  const verbindungen = await rollenFreischalten(k.DATABASE_URL, k.BETTER_AUTH_SECRET);
  const db = datenbankVerbinden(verbindungen.app);
  try {
    // Wie der Server: der eigene Cohere-Schlüssel aus den Einstellungen. Ohne ihn bleiben die Dokumente offen.
    const dienste = dienstschluesselErstellen({ db, geheimnis: k.SCHLUESSEL_GEHEIMNIS, pruefaufruf: schluesselPruefen });
    const { eingebettet, offen } = await embeddingsNachholen({
      db,
      bedeutung: cohereErstellen({
        schluessel: (personId) => dienste.schluessel(personId, "cohere"),
        protokoll: verbrauchInDatenbank(db),
        kostenlimit: kostenlimitAusDatenbank(db, { zeitzone: k.KOSTENLIMIT_ZEITZONE }),
      }),
      verwaltungUrl: k.DATABASE_URL,
    });
    console.log(`${String(eingebettet)} Dokumente eingebettet, ${String(offen)} noch ohne Embeddings.`);
    if (offen > 0) process.exitCode = 1;
  } finally {
    await db.schliessen();
  }
});
