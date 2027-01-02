// Ticket 585: Server und Datenbank der Windows-App in einem eigenen Prozess. Das Fenster (desktop/fenster/haupt.ts)
// startet ihn mit dem Node aus Electron und spricht mit ihm über Nachrichten (nachrichten.ts). Endet das Fenster, auch
// durch einen Absturz, bricht die Verbindung ab, und der Dienst beendet Server und Datenbank.
//
// TURNED_DATEN: Ordner der Person. TURNED_PROGRAMME: Ordner mit Postgres. Der Arbeitsordner enthält `dist/web`.
// Mit dem Argument `--aufraeumen` stoppt er nur eine Datenbank, die ein abgestürzter Dienst zurückgelassen hat.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { migrieren } from "../../src/server/db/migrieren";
import { desktopApp } from "../../src/server/desktop";
import { EINSTELLUNGEN, umgebungLaden } from "../../src/server/konfiguration";
import { datenbankAnlegen, datenbankStarten, datenbankSteht, datenbankStoppen, datenbankVorhanden, juengsteMigration, standMerken, vorMigrationSichern, type Ort } from "./datenbank";
import { lernstandHinterlegen } from "./lernstand";
import { Startfehler, type AnDienst, type VomDienst } from "./nachrichten";
import { aufraeumen } from "./wiederherstellen";

/**
 * Turned bleibt möglichst auf demselben Port: Der Browser-Speicher des Fensters und die Anmeldung bei ChatGPT hängen an
 * der Adresse. 3000 und 5173 nutzt `npm run dev`.
 */
const ERSTER_PORT = 47600;
const PORTS = 50;
/** So oft hinterlegt der Dienst den Stand des Lernzeitziels für die Erinnerung (Ticket 611). */
const LERNSTAND_MS = 60_000;
/** So lange dürfen laufende Aufträge beim Beenden fertig werden. Ein abgebrochener läuft beim nächsten Start erneut. */
const GEDULD_MS = 15_000;

const MIGRATIONEN = fileURLToPath(new URL("../../drizzle", import.meta.url));
/** Von desktop/cloudflared.ts beigelegt (Ticket 694). */
const CLOUDFLARED = fileURLToPath(new URL("../../cloudflared", import.meta.url));

function ausUmgebung(name: string): string {
  const wert = process.env[name];
  if (!wert) throw new Error(`${name} fehlt`);
  return wert;
}

const ort: Ort = { daten: ausUmgebung("TURNED_DATEN"), programme: ausUmgebung("TURNED_PROGRAMME") };

function senden(nachricht: VomDienst): Promise<void> {
  return new Promise((fertig) => {
    if (process.send && process.connected) process.send(nachricht, undefined, undefined, () => { fertig(); });
    else fertig();
  });
}

/** Der Port vom letzten Mal, falls er frei ist, sonst der nächste freie. Ohne `bevorzugt` irgendeiner. */
async function freierPort(bevorzugt?: number): Promise<number> {
  const probieren = (port: number) =>
    new Promise<number | null>((fertig) => {
      const server = createServer();
      server.once("error", () => { fertig(null); });
      server.listen(port, "127.0.0.1", () => {
        const adresse = server.address();
        server.close(() => { fertig(typeof adresse === "object" && adresse ? adresse.port : null); });
      });
    });
  const kandidaten = bevorzugt === undefined ? [0] : [bevorzugt, ...Array.from({ length: PORTS }, (_, i) => ERSTER_PORT + i)];
  for (const kandidat of kandidaten) {
    const port = await probieren(kandidat);
    if (port !== null) return port;
  }
  throw new Error("Kein freier Port auf diesem Rechner");
}

async function adressePort(): Promise<number> {
  const datei = join(ort.daten, "port.txt");
  const gemerkt = existsSync(datei) ? Number(readFileSync(datei, "utf8")) : NaN;
  const port = await freierPort(Number.isInteger(gemerkt) && gemerkt > 1023 && gemerkt < 65536 ? gemerkt : ERSTER_PORT);
  if (port !== gemerkt) writeFileSync(datei, String(port));
  return port;
}

/**
 * Lädt die Geheimnisse und Einstellungen aus `turned.env` im Ordner der Person. Fehlende Geheimnisse entstehen beim ersten
 * Start (Ticket 590), hier auch das Passwort der Datenbank. Einstellungen aus der Umgebung von Windows gelten nicht:
 * Ein Schlüssel, den ein anderes Programm dort abgelegt hat, liefe sonst ungefragt über Turned.
 */
function geheimnisseLaden(): string {
  for (const name of Object.keys(process.env)) {
    if (EINSTELLUNGEN.includes(name) || /^PG[A-Z]+$/.test(name)) Reflect.deleteProperty(process.env, name);
  }
  const datei = join(ort.daten, "turned.env");
  const gespeichert = existsSync(datei) ? parseEnv(readFileSync(datei, "utf8")) : {};
  let passwort = gespeichert.DATENBANK_PASSWORT;
  if (!passwort) {
    if (datenbankVorhanden(ort)) throw new Startfehler("geheimnisse", datei);
    passwort = randomBytes(32).toString("base64url");
    appendFileSync(datei, `DATENBANK_PASSWORT=${passwort}\n`, { mode: 0o600 });
  }
  umgebungLaden(datei);
  delete process.env.DATENBANK_PASSWORT;
  return passwort;
}

/** Ticket 723: Anfragen an das Fenster, die auf ihre Seite warten. */
const offeneSeiten = new Map<number, (gelesen: { html: string; pdf: Uint8Array } | null) => void>();
let naechsteSeite = 0;
/** Etwas länger als das Fenster für eine Seite braucht (desktop/fenster/seite-als-pdf.ts). */
const SEITE_MS = 45_000;

function seiteImFenster(adresse: string): Promise<{ html: string; pdf: Uint8Array } | null> {
  const nr = naechsteSeite++;
  return new Promise((fertig) => {
    const uhr = setTimeout(() => { ende(null); }, SEITE_MS);
    const ende = (gelesen: { html: string; pdf: Uint8Array } | null) => {
      clearTimeout(uhr);
      offeneSeiten.delete(nr);
      fertig(gelesen);
    };
    offeneSeiten.set(nr, ende);
    void senden({ art: "seite", nr, adresse });
  });
}

/** Steht, sobald Turned läuft. */
let lernstand: () => Promise<{ sessionOffen: boolean } | null> = () => Promise.resolve(null);

async function starten(): Promise<void> {
  // Nach einem Absturz kann die Datenbank noch laufen.
  datenbankStoppen(ort);
  if (!datenbankSteht(ort)) throw new Startfehler("datenbank", "Postgres");
  // Vor allem anderen: Endete ein Wiederherstellen mittendrin, liegen die bisherigen Daten noch daneben (Ticket 660).
  await aufraeumen(ort);
  for (const ordner of ["ablage", "protokoll"]) mkdirSync(join(ort.daten, ordner), { recursive: true });
  await senden({ art: "schritt", schritt: "datenbank" });
  const passwort = geheimnisseLaden();
  const migration = await juengsteMigration(MIGRATIONEN);
  if (!datenbankVorhanden(ort)) await datenbankAnlegen(ort, passwort);
  else {
    await senden({ art: "schritt", schritt: "sicherung" });
    const sicherung = await vorMigrationSichern(ort, migration);
    if (sicherung) console.log(`Datenbank vor der Migration gesichert: ${sicherung}`);
  }
  const datenbankPort = await freierPort();
  // Ticket 754: Während Postgres startet, lädt Node schon den Code des Servers. Scheitert es, meldet es der Import von index.
  const postgres = datenbankStarten(ort, datenbankPort);
  import("../../src/server/app").catch(() => undefined);
  await postgres;
  const url = `postgres://postgres:${passwort}@127.0.0.1:${datenbankPort}/postgres`;
  await migrieren(url);
  await standMerken(ort, migration);

  await senden({ art: "schritt", schritt: "server" });
  const port = await adressePort();
  const adresse = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    NODE_ENV: "production",
    DATABASE_URL: url,
    HOST: "127.0.0.1",
    PORT: String(port),
    BASE_URL: adresse,
    VERTRAUTE_URSPRUENGE: `${adresse},http://localhost:${port}`,
    ENV_DATEI: join(ort.daten, "turned.env"),
    ABLAGE_ORDNER: join(ort.daten, "ablage"),
  });
  desktopApp.claudeCodeOrdner = join(ort.daten, "claude-code");
  desktopApp.cloudflared = { programm: join(CLOUDFLARED, process.platform === "win32" ? "cloudflared.exe" : "cloudflared"), einstellungen: join(CLOUDFLARED, "einstellungen.yml") };
  // Bei jedem Start neu. Nur das Fenster erfährt es, über die Verbindung zwischen den beiden Prozessen (Ticket 696).
  const merkmal = randomBytes(32).toString("base64url");
  desktopApp.merkmal = merkmal;
  desktopApp.seiteImFenster = seiteImFenster;
  await import("../../src/server/index");
  while (!(await fetch(adresse).then((r) => r.ok, () => false))) await new Promise((weiter) => setTimeout(weiter, 100));

  process.on("message", (nachricht: AnDienst) => {
    // Ohne Antwort erinnert Turned nicht.
    if (nachricht.art === "seite") {
      const { gelesen } = nachricht;
      offeneSeiten.get(nachricht.nr)?.(gelesen && { html: gelesen.html, pdf: new Uint8Array(Buffer.from(gelesen.pdf, "base64")) });
    }
    if (nachricht.art === "lernstand") void lernstand().then((stand) => (stand ? senden({ art: "lernstand", ...stand }) : undefined));
  });
  lernstand = () => lernstandHinterlegen(url, ort.daten).catch((fehler: unknown) => {
    console.error(fehler);
    return null;
  });
  void lernstand();
  setInterval(() => void lernstand(), LERNSTAND_MS).unref();
  await senden({ art: "bereit", adresse, merkmal });
}

let endet = false;
async function beenden(): Promise<void> {
  if (endet) return;
  endet = true;
  setTimeout(() => process.exit(0), GEDULD_MS).unref();
  // Die letzten Minuten zählen mit, sonst erinnerte Turned trotz erreichtem Ziel.
  await lernstand();
  // Der Server hört auf SIGTERM (src/server/index.ts), macht laufende Aufträge fertig und beendet den Prozess. Unter
  // Windows gibt es das Signal nicht, darum löst es der Dienst selbst aus. Läuft der Server noch nicht, endet er gleich.
  if (process.listenerCount("SIGTERM") === 0) process.exit(0);
  process.emit("SIGTERM", "SIGTERM");
}

if (process.argv.includes("--aufraeumen")) datenbankStoppen(ort);
else {
  // Gilt für jedes Ende, auch nach einem Fehler: Die Datenbank stoppt als Letztes.
  process.once("exit", () => { datenbankStoppen(ort); });
  process.once("disconnect", () => void beenden());
  process.on("message", (nachricht: AnDienst) => {
    if (nachricht.art === "beenden") void beenden();
  });
  delete process.env.ELECTRON_RUN_AS_NODE;
  try {
    await starten();
  } catch (fehler) {
    console.error(fehler);
    const { grund, message } = fehler instanceof Startfehler ? fehler : new Startfehler("sonst", fehler instanceof Error ? fehler.message : String(fehler));
    await senden({ art: "fehler", grund, einzelheit: message });
    process.exit(1);
  }
}
