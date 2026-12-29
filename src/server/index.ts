import { dirname, join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { appErstellen } from "./app";
import { einbettenNachholenErstellen } from "./einbetten-nachholen";
import { authErstellen } from "./auth";
import { datenbankVerbinden } from "./db/client";
import { ablageImOrdner } from "./dokumente/ablage";
import { einleserErstellen, textseitenNachholen } from "./dokumente/einleser";
import { warteschlangeStarten } from "./dokumente/warteschlange";
import { handyfotosErstellen } from "./handyfoto";
import { handyAppErstellen, wegPerTunnel } from "./handytunnel";
import { gatewayMitWahl, KeinSchluessel, kostenlimitAusDatenbank, verbrauchInDatenbank } from "./gateway";
import { katalogStarten } from "./gateway/katalog";
import { migrieren } from "./db/migrieren";
import { rollenFreischalten } from "./db/rollen";
import { betreiberAus, jevSchwelle, konfigurationLesen, modelleNennen } from "./konfiguration";
import { cohereErstellen, EMBEDDING_MODELL, embeddingsNachholen, RERANK_MODELL } from "./bedeutung";
import { diensteVonTurnedErstellen } from "./dienste-von-turned";
import { entscheiderJeNachJev, entscheiderMitJev, entscheiderMitLehrmodell } from "./entscheider";
import { jevErstellen } from "./jev";
import { dienstschluesselErstellen } from "./dienstschluessel";
import { deepgramErstellen } from "./deepgram";
import { websucheErstellen } from "./websuche";
import { modellwahlErstellen } from "./modellwahl";
import { schluesselPruefen } from "./schluesselpruefung";
import { mistralEingeschaltet, mistralLeserErstellen } from "./dokumente/mistral-ocr";
import { meldungAnhaengeAufraeumen } from "./meldungen";
import { aufraeumenStarten, papierkorbAufraeumen } from "./papierkorb";
import { chatgptZugangErstellen, lokalerRuecksprung } from "./chatgpt-zugang";
import { lokalerZugangErstellen } from "./lokaler-zugang";
import { lokaleUmschriftErstellen } from "./umschrift-lokal";
import { aktualisierungPlanen, claudeCodeDesktopErstellen } from "./claude-code-desktop";
import { desktopApp } from "./desktop";
import { claudeCodeZugangErstellen } from "./claude-code-zugang";
import { eigenerSchluesselErstellen, schluesselZaehlen, zugangNachModus } from "./eigener-schluessel";

const k = konfigurationLesen();
const betreiber = betreiberAus(k);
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
// Eigene API-Schlüssel der Personen (Ticket 51, ADR 0007), verschlüsselt mit SCHLUESSEL_GEHEIMNIS. Es
// entsteht seit Ticket 590 beim ersten Start. Ohne Geheimnis bieten die Einstellungen sie nicht an. Sind schon Schlüssel gespeichert, antwortet Turny diesen Personen mit einem Fehler,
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
// Ticket 466, ADR 0012: Ein Administrator kann Turny über die Claude Code CLI auf diesem Rechner laufen lassen.
// Ticket 618: In der Desktop-App holt Turned es auf Klick, aber nur, wenn der Server allein auf diesem Rechner antwortet.
// Ticket 684: Dann darf auch jedes Konto Claude Code nutzen, nicht nur ein Administrator.
const nurDieserRechner = k.HOST === "127.0.0.1" && lokalerRuecksprung(k.BASE_URL, k.vertrauteUrspruenge) !== null;
const claudeCodeDesktop = desktopApp.claudeCodeOrdner !== null && nurDieserRechner ? claudeCodeDesktopErstellen({ ordner: desktopApp.claudeCodeOrdner }) : null;
if (claudeCodeDesktop) aktualisierungPlanen(claudeCodeDesktop, k.DATABASE_URL);
const claudeCode = claudeCodeZugangErstellen({ db, desktop: claudeCodeDesktop });
// Ticket 584, ADR 0014: "Sign in with ChatGPT", nur wenn BASE_URL und VERTRAUTE_URSPRUENGE auf diesen Rechner zeigen.
const chatgpt = chatgptZugangErstellen({ db, geheimnis: k.BETTER_AUTH_SECRET, ruecksprung: lokalerRuecksprung(k.BASE_URL, k.vertrauteUrspruenge) });
// Ticket 634: ein Modellserver unter eigener Adresse, unter derselben Bedingung.
const laeuftLokal = lokalerRuecksprung(k.BASE_URL, k.vertrauteUrspruenge) !== null;
const lokal = lokalerZugangErstellen({ db, geheimnis: k.BETTER_AUTH_SECRET, nutzbar: laeuftLokal });
// Beide Gateways lesen vor jedem Aufruf den Modus der Person und die Wahl, so gilt eine neue Wahl ohne Neustart.
const gateway = gatewayMitWahl({
  zugang: zugangNachModus(eigenerSchluessel, "gut", () => modellwahl.zugang("gut"), claudeCode, chatgpt, lokal),
  katalog,
  protokoll,
  kostenlimit,
});
// Bildbeschreibungen beim Upload und Kurzbeschreibungen schreibt das günstige Modell (Tickets 08, 11 und 48). Im Modus
// "Modell von turned" zählt es ins selbe Kostenlimit.
const guenstigesGateway = gatewayMitWahl({
  zugang: zugangNachModus(eigenerSchluessel, "guenstig", () => modellwahl.zugang("guenstig"), claudeCode, chatgpt, lokal),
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
// Server nicht von selbst ein: Ältere gingen sonst ohne Zutun an einen neuen Anbieter. Das macht `npm run embeddings:nachholen`
// oder, seit Ticket 279, die Zustimmung des Administrators auf der Seite "Modelle".
// Ticket 261: Die Schlüssel von turned für Cohere, Jev und Deepgram kommen aus der Umgebung oder von der Seite "Modelle".
// Jeder Aufruf fragt nach dem geltenden Schlüssel, so gilt einer, den der Administrator einträgt, ohne Neustart.
const dienste = diensteVonTurnedErstellen({
  db,
  umgebung: process.env,
  pruefen: schluesselPruefen,
});
// Jeder Aufruf zählt zum Kostenlimit der Person, bei erreichtem Limit geht keiner an Cohere (Ticket 158).
// Ticket 332: Mit eigenem Cohere-Schlüssel laufen die Aufrufe der Person darüber und zählen nicht zum Kostenlimit.
const bedeutung = cohereErstellen({
  schluessel: () => dienste.schluessel("cohere"),
  eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "cohere"),
  protokoll,
  kostenlimit,
});
if (await bedeutung.eingerichtet()) {
  console.log(`Suche nach Bedeutung: ${EMBEDDING_MODELL} und ${RERANK_MODELL} von Cohere`);
  const { offen } = await embeddingsNachholen({ db, bedeutung, verwaltungUrl: k.DATABASE_URL }, { nurZaehlen: true });
  if (offen > 0) console.log(`${String(offen)} Dokumente ohne Embeddings. Nachholen mit: npm run embeddings:nachholen`);
} else {
  console.log("Suche nur nach Wortlaut, bis ein Cohere-Schlüssel eingetragen ist (Seite Modelle oder COHERE_API_KEY)");
}
// Ticket 99: Was länger als 30 Tage im Papierkorb liegt, löscht ein Auftrag in pg-boss endgültig.
const aufraeumen = await aufraeumenStarten(verbindungen.app, () => Promise.all([papierkorbAufraeumen({ db, ablage }), meldungAnhaengeAufraeumen({ db })]).then(() => undefined));
// Jev entscheidet, sobald turned einen Jev-Schlüssel hat, unter der Schwelle das Lehrmodell (Ticket 20).
const jevAn = async () => (await dienste.schluessel("typesafe")) !== null;
// Tickets 202 und 203: Eine Person kann eigene Schlüssel für Jev und Deepgram speichern, sobald SCHLUESSEL_GEHEIMNIS
// gesetzt ist, seit Ticket 683 auch für ein Entscheidungsmodell bei OpenRouter. Ihre Aufrufe laufen dann darüber und zählen nicht zum Kostenlimit,
// unabhängig vom Modus.
const dienstschluessel = dienstschluesselErstellen({
  db,
  geheimnis: k.SCHLUESSEL_GEHEIMNIS,
  angeboten: { typesafe: true, deepgram: true, tavily: true, mistral: true, cohere: true },
  // Ticket 344: Die Vorgabe für Mistral OCR ist der Schlüssel des Anbieters Mistral, aus MISTRAL_API_KEY oder von der Seite "Verwaltung".
  vorgabe: async (dienst) => (dienst === "mistral" ? await modellwahl.anbieterSchluessel("mistral") : await dienste.schluessel(dienst)) !== null,
  pruefaufruf: (dienst, schluessel, modell) => schluesselPruefen(dienst, schluessel, undefined, modell),
});
// Ticket 344: Mistral OCR liest die Seiten mit Wahl "mistral", mit dem Schlüssel der Person oder dem von turned.
const mistral = mistralLeserErstellen({
  eingeschaltet: mistralEingeschaltet(db),
  schluessel: () => modellwahl.anbieterSchluessel("mistral"),
  eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "mistral"),
  protokoll,
  kostenlimit,
});
// Ticket 291: Websuche über einen eigenen Suchdienst, mit dem Schlüssel von turned oder dem der Person. Ohne Schlüssel
// gibt es keine Websuche.
const websuche = websucheErstellen({
  guenstig: guenstigesGateway,
  schluessel: (dienst) => dienste.schluessel(dienst),
  eigenerSchluessel: (personId, dienst) => dienstschluessel.schluessel(personId, dienst),
  protokoll,
  kostenlimit,
});
// Ticket 203: Das Mikrofon schreibt über Deepgram um, mit dem Schlüssel von turned oder dem der Person. Fehlt der von
// turned, nimmt der Server keinen anderen Anbieter: Personen ohne eigenen sehen beim Mikrofon einen Fehler.
if (!(await dienste.schluessel("deepgram"))) console.error("Kein Deepgram-Schlüssel: Das Mikrofon schreibt nur für Personen mit eigenem um");
const umschreiber = deepgramErstellen({
  schluessel: () => dienste.schluessel("deepgram"),
  eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "deepgram"),
  protokoll,
  kostenlimit,
});
// Ticket 662: Modelle für die Umschrift auf diesem Rechner liegen neben der Ablage, damit die Sicherung sie nicht mitnimmt.
const lokaleUmschrift = laeuftLokal ? lokaleUmschriftErstellen({ ordner: join(dirname(k.ABLAGE_ORDNER), "umschrift-modelle") }) : null;
const schwelle = jevSchwelle(process.env);
const jev = jevErstellen({
  schluessel: () => dienste.schluessel("typesafe"),
  eigenerSchluessel: (personId) => dienstschluessel.entscheider(personId),
  protokoll,
  kostenlimit,
});
// Ticket 343: Jev wählt beim Einlesen den Leser jeder gemeldeten Seite, über den Schlüssel von turned im Kostenlimit.
const warteschlange = await warteschlangeStarten(
  verbindungen.app,
  einleserErstellen({ db, ablage, guenstig: guenstigesGateway, bedeutung, leser: { jev, kostenlimit, mistral } }),
);
// Ticket 584: Mit ChatGPT angemeldet entscheidet das Lehrmodell über das Abo, mit eigener Adresse (Ticket 634) das Modell dort, ausser die Person hat einen eigenen Jev-Schlüssel.
const entscheider = entscheiderJeNachJev({
  // Ticket 683: Der eigene Schlüssel genügt, auch ohne Jev-Schlüssel von turned.
  jevAn: async (personId) => ((await jevAn()) && !((await chatgpt.aktiv(personId)) || (await lokal.aktiv(personId)))) || (await dienstschluessel.hat(personId, "typesafe")),
  mitJev: entscheiderMitJev({ jev, lehrmodell: entscheiderMitLehrmodell(gateway), schwelle }),
  lehrmodell: entscheiderMitLehrmodell(gateway),
});
console.log((await jevAn()) ? `Entscheider: Jev, unter Schwelle ${String(schwelle)} das Lehrmodell` : "Entscheider: Lehrmodell, bis ein Jev-Schlüssel eingetragen ist");
const handyfotos = handyfotosErstellen();
const handyweg = k.HANDY_TUNNEL ? wegPerTunnel(k.HANDY_TUNNEL) : () => Promise.resolve({ adresse: k.HANDY_ADRESSE ?? null, ueberCloudflare: false });
const app = appErstellen({ db, auth, gateway, guenstig: guenstigesGateway, dokumente: { ablage, warteschlange }, modellwahl, eigenerSchluessel, claudeCode, chatgpt, lokal, dienstschluessel, diensteVonTurned: dienste, einbettenNachholen: einbettenNachholenErstellen({ db, bedeutung, verwaltungUrl: k.DATABASE_URL }), umschreiber, lokaleUmschrift, websuche, entscheider, bedeutung, handyfotos, handyweg, vertrauterVermittler: k.VERTRAUTER_VERMITTLER, betreiber, zeitzone: k.KOSTENLIMIT_ZEITZONE, wochenkosten: kostenlimit.woche, jev, kostenlimit });

// Gebaute Oberfläche aus `npm run build`. In der Entwicklung liefert Vite sie aus.
// Ticket 621: Ohne diese Angabe hält der Browser die Seite eine Weile für aktuell und zeigt nach einer neuen Version die alte.
// Die Namen unter /assets/ ändern sich mit dem Inhalt.
app.use("/*", async (c, next) => {
  if (!c.req.path.startsWith("/assets/")) c.header("cache-control", "no-cache");
  await next();
});
app.use("/*", serveStatic({ root: "./dist/web" }));
app.get("/foto", serveStatic({ path: "./dist/web/handy.html" }));
app.get("*", serveStatic({ path: "./dist/web/index.html" }));

const server = serve({ fetch: app.fetch, port: k.PORT, hostname: k.HOST }, (info) => {
  console.log(`turned läuft auf http://${k.HOST}:${String(info.port)}`);
});

// Ticket 508: ein eigener Port für den Tunnel. Aus dem Internet ist so nur die Seite zum Hochladen erreichbar.
const handyServer = k.HANDY_TUNNEL ? serve({ fetch: handyAppErstellen(handyfotos).fetch, port: k.HANDY_PORT, hostname: k.HOST }) : null;

// Beim Beenden erst keine Anfragen mehr annehmen, dann laufende Aufträge des Workers fertig machen.
// Ein abgebrochener Auftrag ginge nicht verloren, pg-boss gäbe ihn nach Ablauf der Frist erneut aus.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close();
    handyServer?.close();
    lokaleUmschrift?.beenden();
    void Promise.all([warteschlange.stoppen(), aufraeumen.stoppen()]).finally(() => process.exit(0));
  });
}
