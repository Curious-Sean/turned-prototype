import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { appErstellen } from "./app";
import { authErstellen } from "./auth";
import { datenbankVerbinden } from "./db/client";
import { ablageImOrdner, ablageUmziehen } from "./dokumente/ablage";
import { einleserErstellen, textseitenNachholen } from "./dokumente/einleser";
import { warteschlangeStarten } from "./dokumente/warteschlange";
import { gatewayMitWahl, KeinSchluessel, kostenlimitAusDatenbank, verbrauchInDatenbank } from "./gateway";
import { katalogStarten } from "./gateway/katalog";
import { migrieren } from "./db/migrieren";
import { rollenFreischalten } from "./db/rollen";
import { cohereSchluessel, deepgramSchluessel, jevEinstellung, konfigurationLesen, modelleNennen } from "./konfiguration";
import { cohereErstellen, EMBEDDING_MODELL, embeddingsNachholen, RERANK_MODELL } from "./bedeutung";
import { entscheiderMitJev, entscheiderMitLehrmodell } from "./entscheider";
import { jevErstellen, jevPruefen } from "./jev";
import { dienstschluesselErstellen } from "./dienstschluessel";
import { deepgramErstellen, deepgramPruefen } from "./deepgram";
import { modellwahlErstellen } from "./modellwahl";
import { aufraeumenStarten, papierkorbAufraeumen } from "./papierkorb";
import { eigenerSchluesselErstellen, schluesselZaehlen, zugangNachModus } from "./eigener-schluessel";

const k = konfigurationLesen();
// Dateien aus der Zeit vor Ticket 75 ziehen zu ihren Dokumenten um. Das muss vor den Migrationen laufen, denn 0035
// löscht den Fingerabdruck, unter dem sie liegen. Scheitert der Umzug, startet der Server nicht und migriert nicht.
const umgezogen = await ablageUmziehen({ ordner: k.ABLAGE_ORDNER, verwaltungUrl: k.DATABASE_URL });
if (umgezogen > 0) console.log(`${String(umgezogen)} Dateien der Ablage zu ihren Dokumenten umgezogen`);
// Als Superuser nur migrieren und die Rollen freischalten. Danach arbeitet der Server als turned_app und turned_auth.
await migrieren(k.DATABASE_URL);
const verbindungen = await rollenFreischalten(k.DATABASE_URL, k.BETTER_AUTH_SECRET);
const db = datenbankVerbinden(verbindungen.app);
// Modellkatalog von models.dev, beim Start und danach einmal am Tag (Ticket 56). Ohne Netz gilt die letzte Fassung.
const katalog = await katalogStarten({ db });
// Das gute und das günstige Modell wählt der Administrator auf der Seite "Modelle" (Ticket 50). Ohne gespeicherte Wahl
// gelten TURNY_* aus .env. Nennt der Katalog keinen Preis, startet der Server nicht (Tickets 43, 05, 48 und 56). Ohne
// Schlüssel startet er, und Turny meldet "Kein Schlüssel eingerichtet", bis der Administrator einen einträgt (Ticket 70).
const modellwahl = modellwahlErstellen({ db, umgebung: process.env, katalog });
const modelle = await modellwahl.geltend().then(
  ({ gut, guenstig }) => modelleNennen(gut, guenstig),
  (fehler: unknown) => {
    if (fehler instanceof KeinSchluessel) return `${fehler.message} Bis dahin antwortet Turny mit "Kein Schlüssel eingerichtet".`;
    throw fehler;
  },
);
const { auth } = authErstellen(verbindungen.auth, {
  secret: k.BETTER_AUTH_SECRET,
  baseURL: k.BASE_URL,
  vertrauteUrspruenge: k.vertrauteUrspruenge,
});
const protokoll = verbrauchInDatenbank(db);
const kostenlimit = kostenlimitAusDatenbank(db, { startwert: k.KOSTENLIMIT_DOLLAR_WOCHE, zeitzone: k.KOSTENLIMIT_ZEITZONE });
// Eigene API-Schlüssel der Personen (Ticket 51, ADR 0007), verschlüsselt mit SCHLUESSEL_GEHEIMNIS. Ohne Geheimnis bieten
// die Einstellungen sie nicht an. Sind schon Schlüssel gespeichert, antwortet Turny diesen Personen mit einem Fehler,
// statt still über den Schlüssel von turned zu laufen.
const eigenerSchluessel = eigenerSchluesselErstellen({ db, geheimnis: k.SCHLUESSEL_GEHEIMNIS, katalog });
if (!eigenerSchluessel.verfuegbar) {
  const gespeichert = await schluesselZaehlen(k.DATABASE_URL);
  if (gespeichert > 0) {
    console.error(`SCHLUESSEL_GEHEIMNIS fehlt in .env: ${String(gespeichert)} Personen mit eigenem Schlüssel bekommen keine Antwort von Turny`);
  } else {
    console.log("Eigener API-Schlüssel nicht angeboten, SCHLUESSEL_GEHEIMNIS fehlt");
  }
}
// Beide Gateways lesen vor jedem Aufruf den Modus der Person und die Wahl, so gilt eine neue Wahl ohne Neustart.
const gateway = gatewayMitWahl({
  zugang: zugangNachModus(eigenerSchluessel, "gut", () => modellwahl.zugang("gut")),
  katalog,
  protokoll,
  kostenlimit,
});
// Bildbeschreibungen beim Upload und Kurzbeschreibungen schreibt das günstige Modell (Tickets 08, 11 und 48). Im Modus
// "Modell von turned" zählt es ins selbe Kostenlimit.
const guenstigesGateway = gatewayMitWahl({
  zugang: zugangNachModus(eigenerSchluessel, "guenstig", () => modellwahl.zugang("guenstig")),
  katalog,
  protokoll,
  kostenlimit,
});
console.log(modelle);
console.log(`Kostenlimit: ${String(k.KOSTENLIMIT_DOLLAR_WOCHE)} USD pro Woche ab Montag 00:00 ${k.KOSTENLIMIT_ZEITZONE}, wo die Person kein eigenes hat`);
// Der Worker läuft im selben Prozess wie der Webserver. pg-boss hält die Aufträge in Postgres, ein Absturz verliert keinen.
const ablage = ablageImOrdner(k.ABLAGE_ORDNER);
// Texte und Transkripte, deren Seiten nach älteren Regeln geteilt sind, bekommen die neuen, ohne Skript (Ticket 62).
const erneuert = await textseitenNachholen({ db, ablage, verwaltungUrl: k.DATABASE_URL });
if (erneuert > 0) console.log(`Seiten von ${String(erneuert)} Texten und Transkripten nach den aktuellen Regeln neu geteilt`);
// Suche nach Bedeutung über Cohere, sobald COHERE_API_KEY gesetzt ist (Ticket 30). Dokumente ohne Embeddings bettet der
// Server nicht von selbst ein: Ältere gingen sonst ohne Zutun an einen neuen Anbieter. Das macht `npm run embeddings:nachholen`.
const cohere = cohereSchluessel(process.env);
// Jeder Aufruf zählt zum Kostenlimit der Person, bei erreichtem Limit geht keiner an Cohere (Ticket 158).
const bedeutung = cohere ? cohereErstellen({ schluessel: cohere, protokoll, kostenlimit }) : null;
if (bedeutung) {
  console.log(`Suche nach Bedeutung: ${EMBEDDING_MODELL} und ${RERANK_MODELL} von Cohere`);
  const { offen } = await embeddingsNachholen({ db, bedeutung, verwaltungUrl: k.DATABASE_URL }, { nurZaehlen: true });
  if (offen > 0) console.log(`${String(offen)} Dokumente ohne Embeddings. Nachholen mit: npm run embeddings:nachholen`);
} else {
  console.log("Suche nur nach Wortlaut, COHERE_API_KEY fehlt");
}
const warteschlange = await warteschlangeStarten(
  verbindungen.app,
  einleserErstellen({ db, ablage, guenstig: guenstigesGateway, bedeutung }),
);
// Ticket 99: Was länger als 30 Tage im Papierkorb liegt, löscht ein Auftrag in pg-boss endgültig.
const aufraeumen = await aufraeumenStarten(verbindungen.app, () => papierkorbAufraeumen({ db, ablage }));
// Jev entscheidet, sobald TYPESAFE_API_KEY gesetzt ist, unter der Schwelle das Lehrmodell (Ticket 20).
const jev = jevEinstellung(process.env);
// Tickets 202 und 203: Eine Person kann eigene Schlüssel für Jev und Deepgram speichern, sobald SCHLUESSEL_GEHEIMNIS
// gesetzt ist, für Jev nur, wenn turned Jev nutzt. Ihre Aufrufe laufen dann darüber und zählen nicht zum Kostenlimit,
// unabhängig vom Modus.
const dienstschluessel = dienstschluesselErstellen({
  db,
  geheimnis: k.SCHLUESSEL_GEHEIMNIS,
  angeboten: { typesafe: jev !== null, deepgram: true },
  pruefaufruf: (dienst, schluessel) => (dienst === "deepgram" ? deepgramPruefen(schluessel) : jevPruefen(schluessel)),
});
// Ticket 203: Das Mikrofon schreibt über Deepgram um, mit DEEPGRAM_API_KEY von turned oder dem Schlüssel der Person. Fehlt
// der Schlüssel von turned, nimmt der Server keinen anderen Anbieter: Personen ohne eigenen sehen beim Mikrofon einen Fehler.
const deepgram = deepgramSchluessel(process.env);
if (!deepgram) console.error("DEEPGRAM_API_KEY fehlt in .env: Das Mikrofon schreibt nur für Personen mit eigenem Deepgram-Schlüssel um");
const umschreiber = deepgramErstellen({
  schluessel: deepgram,
  eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "deepgram"),
  protokoll,
  kostenlimit,
});
const entscheider = jev
  ? entscheiderMitJev({
      jev: jevErstellen({
        schluessel: jev.schluessel,
        eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "typesafe"),
        protokoll,
      }),
      lehrmodell: entscheiderMitLehrmodell(gateway),
      schwelle: jev.schwelle,
    })
  : entscheiderMitLehrmodell(gateway);
console.log(jev ? `Entscheider: Jev, unter Schwelle ${String(jev.schwelle)} das Lehrmodell` : "Entscheider: Lehrmodell, TYPESAFE_API_KEY fehlt");
const app = appErstellen({ db, auth, gateway, guenstig: guenstigesGateway, dokumente: { ablage, warteschlange }, modellwahl, eigenerSchluessel, dienstschluessel, umschreiber, entscheider, bedeutung, zeitzone: k.KOSTENLIMIT_ZEITZONE, wochenkosten: kostenlimit.woche });

// Gebaute Oberfläche aus `npm run build`. In der Entwicklung liefert Vite sie aus.
app.use("/*", serveStatic({ root: "./dist/web" }));
app.get("*", serveStatic({ path: "./dist/web/index.html" }));

const server = serve({ fetch: app.fetch, port: k.PORT, hostname: "127.0.0.1" }, (info) => {
  console.log(`turned läuft auf http://127.0.0.1:${String(info.port)}`);
});

// Beim Beenden erst keine Anfragen mehr annehmen, dann laufende Aufträge des Workers fertig machen.
// Ein abgebrochener Auftrag ginge nicht verloren, pg-boss gäbe ihn nach Ablauf der Frist erneut aus.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close();
    void Promise.all([warteschlange.stoppen(), aufraeumen.stoppen()]).finally(() => process.exit(0));
  });
}
