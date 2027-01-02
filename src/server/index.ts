import { dirname, join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { appErstellen } from "./app";
import { datenbankVerbinden } from "./db/client";
import { poolOeffnen } from "./db/pool";
import { ablageImOrdner } from "./dokumente/ablage";
import { einleserErstellen, textseitenNachholen } from "./dokumente/einleser";
import { warteschlangeStarten } from "./dokumente/warteschlange";
import { handyfotosErstellen } from "./handyfoto";
import { eigenerTunnelErstellen } from "./eigener-tunnel";
import { wlanWegErstellen } from "./wlan-weg";
import { gatewayMitWahl, kostenlimitAusDatenbank, verbrauchInDatenbank } from "./gateway";
import { katalogStarten } from "./gateway/katalog";
import { migrieren } from "./db/migrieren";
import { rollenFreischalten } from "./db/rollen";
import { betreiberAus, konfigurationLesen } from "./konfiguration";
import { cohereErstellen } from "./bedeutung";
import { entscheiderMitLehrmodell } from "./entscheider";
import { dienstschluesselErstellen } from "./dienstschluessel";
import { deepgramErstellen } from "./deepgram";
import { websucheErstellen } from "./websuche";
import { jinaLeser } from "./jina";
import { OhneGeheimnis } from "./eigener-schluessel";
import { schluesselPruefen } from "./schluesselpruefung";
import { mistralEingeschaltet, mistralLeserErstellen } from "./dokumente/mistral-ocr";
import { meldungAnhaengeAufraeumen } from "./meldungen";
import { aufraeumenStarten, papierkorbAufraeumen } from "./papierkorb";
import { chatgptZugangErstellen, lokalerRuecksprung } from "./chatgpt-zugang";
import { lokalerZugangErstellen } from "./lokaler-zugang";
import { lokaleUmschriftErstellen } from "./umschrift-lokal";
import { aktualisierungPlanen, claudeCodeDesktopErstellen } from "./claude-code-desktop";
import { desktopApp } from "./desktop";
import { kontoOeffnen } from "./konto";
import { schluesselUmziehen } from "./umzug";
import { claudeCodeZugangErstellen } from "./claude-code-zugang";
import { eigenerSchluesselErstellen, schluesselZaehlen, zugangNachModus } from "./eigener-schluessel";

const k = konfigurationLesen();
const betreiber = betreiberAus(k);
const merkmal = desktopApp.merkmal ?? k.APP_MERKMAL;
if (merkmal === undefined) throw new Error("APP_MERKMAL fehlt. Ohne die Desktop-App erkennt der Server daran seine Oberfläche: mindestens 32 zufällige Zeichen.");
// Als Superuser nur migrieren und die Rollen freischalten. Danach arbeitet der Server als turned_app und turned_auth.
await migrieren(k.DATABASE_URL);
// Ticket 696: nach dem Update von 0.7.0 die Schlüssel der Verwaltung zu denen der Person machen, bevor jemand den Server erreicht.
if (k.SCHLUESSEL_GEHEIMNIS) {
  const { umgezogen, geblieben } = await schluesselUmziehen(k.DATABASE_URL, { verwaltung: k.BETTER_AUTH_SECRET, person: k.SCHLUESSEL_GEHEIMNIS });
  if (umgezogen.length > 0) console.log(`Schlüssel aus der Verwaltung in die Einstellungen umgezogen: ${umgezogen.join(", ")}`);
  if (geblieben.length > 0) console.log(`Schlüssel aus der Verwaltung ohne Platz in den Einstellungen, sie bleiben in der Datenbank: ${geblieben.join(", ")}`);
}
const verbindungen = await rollenFreischalten(k.DATABASE_URL, k.BETTER_AUTH_SECRET);
const db = datenbankVerbinden(verbindungen.app);
// Modellkatalog von models.dev, beim Start im Hintergrund und danach einmal am Tag (Tickets 56 und 743). Bis er da ist, gilt die letzte Fassung.
const { katalog } = await katalogStarten({ db });
const { pool: personen } = poolOeffnen(verbindungen.auth);
const protokoll = verbrauchInDatenbank(db);
const kostenlimit = kostenlimitAusDatenbank(db, { zeitzone: k.KOSTENLIMIT_ZEITZONE });
// Eigene API-Schlüssel der Personen (Ticket 51, ADR 0007), verschlüsselt mit SCHLUESSEL_GEHEIMNIS. Es
// entsteht seit Ticket 590 beim ersten Start. Ohne Geheimnis bieten die Einstellungen sie nicht an. Sind schon Schlüssel gespeichert, antwortet Turny mit einem Fehler.
const eigenerSchluessel = eigenerSchluesselErstellen({ db, geheimnis: k.SCHLUESSEL_GEHEIMNIS, katalog });
if (!eigenerSchluessel.verfuegbar) {
  const gespeichert = await schluesselZaehlen(k.DATABASE_URL);
  if (gespeichert > 0) {
    console.error(`SCHLUESSEL_GEHEIMNIS fehlt in .env: ${String(gespeichert)} Personen mit eigenem Schlüssel bekommen keine Antwort von Turny`);
  } else {
    console.log("Eigener API-Schlüssel nicht angeboten, SCHLUESSEL_GEHEIMNIS fehlt");
  }
}
// Tickets 466 und 684: Jedes Konto kann Turny über die Claude Code CLI auf diesem Rechner laufen lassen.
// Ticket 618: In der Desktop-App holt Turned es auf Klick, aber nur, wenn der Server allein auf diesem Rechner antwortet.
const laeuftLokal = lokalerRuecksprung(k.BASE_URL, k.vertrauteUrspruenge) !== null;
const nurDieserRechner = k.HOST === "127.0.0.1" && laeuftLokal;
const claudeCodeDesktop = desktopApp.claudeCodeOrdner !== null && nurDieserRechner ? claudeCodeDesktopErstellen({ ordner: desktopApp.claudeCodeOrdner }) : null;
if (claudeCodeDesktop) aktualisierungPlanen(claudeCodeDesktop, k.DATABASE_URL);
const claudeCode = claudeCodeZugangErstellen({ db, nutzbar: laeuftLokal, desktop: claudeCodeDesktop });
// Ticket 584, ADR 0014: "Sign in with ChatGPT", nur wenn BASE_URL und VERTRAUTE_URSPRUENGE auf diesen Rechner zeigen.
const chatgpt = chatgptZugangErstellen({ db, geheimnis: k.BETTER_AUTH_SECRET, ruecksprung: lokalerRuecksprung(k.BASE_URL, k.vertrauteUrspruenge) });
// Ticket 634: ein Modellserver unter eigener Adresse, unter derselben Bedingung.
const lokal = lokalerZugangErstellen({ db, geheimnis: k.BETTER_AUTH_SECRET, nutzbar: laeuftLokal });
// Beide Gateways lesen vor jedem Aufruf die Verbindung der Person, so gilt eine neue ohne Neustart.
const gateway = gatewayMitWahl({
  zugang: zugangNachModus(eigenerSchluessel, "gut", { claudeCode, chatgpt, lokal }),
  katalog,
  protokoll,
  kostenlimit,
});
// Bildbeschreibungen beim Upload und Kurzbeschreibungen schreibt das günstige Modell (Tickets 08, 11 und 48). Es zählt
// ins selbe Wochenlimit.
const guenstigesGateway = gatewayMitWahl({
  zugang: zugangNachModus(eigenerSchluessel, "guenstig", { claudeCode, chatgpt, lokal }),
  katalog,
  protokoll,
  kostenlimit,
});
// Der Worker läuft im selben Prozess wie der Webserver. pg-boss hält die Aufträge in Postgres, ein Absturz verliert keinen.
const ablage = ablageImOrdner(k.ABLAGE_ORDNER);
// Texte und Transkripte, deren Seiten nach älteren Regeln geteilt sind, bekommen die neuen, ohne Skript (Ticket 62).
const erneuert = await textseitenNachholen({ db, ablage, verwaltungUrl: k.DATABASE_URL });
if (erneuert > 0) console.log(`Seiten von ${String(erneuert)} Texten und Transkripten nach den aktuellen Regeln neu geteilt`);
// Suche nach Bedeutung über Cohere, sobald die Person einen Schlüssel dafür einträgt (Tickets 30 und 332). Dokumente ohne
// Embeddings bettet der Server nicht von selbst ein: Ältere gingen sonst ohne Zutun an einen neuen Anbieter. Das macht
// `npm run embeddings:nachholen`.
const bedeutung = cohereErstellen({
  schluessel: (personId) => dienstschluessel.schluessel(personId, "cohere"),
  protokoll,
  kostenlimit,
});
// Ticket 99: Was länger als 30 Tage im Papierkorb liegt, löscht ein Auftrag in pg-boss endgültig.
const aufraeumen = await aufraeumenStarten(verbindungen.app, () => Promise.all([papierkorbAufraeumen({ db, ablage }), meldungAnhaengeAufraeumen({ db })]).then(() => undefined));
// Ticket 203: Eine Person kann eigene Schlüssel für Deepgram, Tavily, Mistral OCR und Cohere speichern, sobald
// SCHLUESSEL_GEHEIMNIS gesetzt ist, unabhängig davon, womit sie Turny verbunden hat.
const dienstschluessel = dienstschluesselErstellen({
  db,
  geheimnis: k.SCHLUESSEL_GEHEIMNIS,
  pruefaufruf: schluesselPruefen,
});
// Tickets 344 und 693: Mistral OCR liest die Bildseiten von Personen, die es mit eigenem Schlüssel eingeschaltet haben.
const mistral = mistralLeserErstellen({
  eingeschaltet: mistralEingeschaltet(db),
  eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "mistral"),
  protokoll,
  kostenlimit,
});
// Ticket 291: Websuche über einen eigenen Suchdienst, mit dem Schlüssel der Person. Ohne gibt es keine
// Websuche.
const websuche = websucheErstellen({
  guenstig: guenstigesGateway,
  schluessel: (personId, dienst) => dienstschluessel.schluessel(personId, dienst),
  protokoll,
  kostenlimit,
});
// Ticket 724: Jina Reader liest Seiten, die Turned sonst nicht lesen kann, nur mit dem Schlüssel der Person.
const jina = async (personId: string) => {
  const schluessel = await dienstschluessel.schluessel(personId, "jina").catch((fehler: unknown) => {
    if (fehler instanceof OhneGeheimnis) return null;
    throw fehler;
  });
  return schluessel === null ? null : jinaLeser(schluessel);
};
// Ticket 203: Das Mikrofon schreibt über Deepgram um, mit dem Schlüssel der Person. Ohne sieht sie dort einen Fehler.
const umschreiber = deepgramErstellen({
  schluessel: (personId) => dienstschluessel.schluessel(personId, "deepgram"),
  protokoll,
  kostenlimit,
});
// Ticket 662: Modelle für die Umschrift auf diesem Rechner liegen neben der Ablage, damit die Sicherung sie nicht mitnimmt.
const lokaleUmschrift = laeuftLokal ? lokaleUmschriftErstellen({ ordner: join(dirname(k.ABLAGE_ORDNER), "umschrift-modelle") }) : null;
const warteschlange = await warteschlangeStarten(
  verbindungen.app,
  einleserErstellen({ db, ablage, guenstig: guenstigesGateway, bedeutung, mistral }),
);
const entscheider = entscheiderMitLehrmodell(gateway);
const handyfotos = handyfotosErstellen();
// Ticket 694: Die Desktop-App startet den Tunnel selbst, solange ein QR-Code offen ist.
const eigenerTunnel = desktopApp.cloudflared !== null && nurDieserRechner ? eigenerTunnelErstellen({ ...desktopApp.cloudflared, fotos: handyfotos }) : null;
const app = appErstellen({ db, personen, merkmal, konto: desktopApp.konto ?? (() => kontoOeffnen(personen)), vertrauteUrspruenge: [new URL(k.BASE_URL).origin, ...k.vertrauteUrspruenge], gateway, guenstig: guenstigesGateway, dokumente: { ablage, warteschlange }, eigenerSchluessel, claudeCode, chatgpt, lokal, dienstschluessel, umschreiber, lokaleUmschrift, websuche, jina, entscheider, bedeutung, handyfotos, ...(eigenerTunnel ? { handyweg: eigenerTunnel.weg, wlanweg: wlanWegErstellen(handyfotos) } : {}), betreiber, zeitzone: k.KOSTENLIMIT_ZEITZONE, wochenkosten: kostenlimit.woche });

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

// Beim Beenden erst keine Anfragen mehr annehmen, dann laufende Aufträge des Workers fertig machen.
// Ein abgebrochener Auftrag ginge nicht verloren, pg-boss gäbe ihn nach Ablauf der Frist erneut aus.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close();
    eigenerTunnel?.beenden();
    lokaleUmschrift?.beenden();
    void Promise.all([warteschlange.stoppen(), aufraeumen.stoppen()]).finally(() => process.exit(0));
  });
}
