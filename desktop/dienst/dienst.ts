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
import pg from "pg";
import { authErstellen } from "../../src/server/auth";
import { migrieren } from "../../src/server/db/migrieren";
import { verbindungenAbleiten } from "../../src/server/db/rollen";
import { desktopApp } from "../../src/server/desktop";
import { EINSTELLUNGEN, umgebungLaden } from "../../src/server/konfiguration";
import { kontoAnlegen, passwortZuruecksetzen, startpasswortErzeugen } from "../../src/server/konto";
import { benutzernameSchema } from "../../src/shared/schemas";
import { datenbankAnlegen, datenbankStarten, datenbankSteht, datenbankStoppen, datenbankVorhanden, juengsteMigration, standMerken, vorMigrationSichern, type Ort } from "./datenbank";
import { lernstandHinterlegen } from "./lernstand";
import { Startfehler, type Ablehnung, type AnDienst, type VomDienst } from "./nachrichten";
import { aufraeumen } from "./wiederherstellen";

/**
 * Turned bleibt möglichst auf demselben Port: Der Browser-Speicher des Fensters und die Anmeldung bei ChatGPT hängen an
 * der Adresse. 3000 und 5173 nutzen `npm run dev` und Docker.
 */
const ERSTER_PORT = 47600;
const PORTS = 50;
/** So oft hinterlegt der Dienst den Stand des Lernzeitziels für die Erinnerung (Ticket 611). */
const LERNSTAND_MS = 60_000;
/** So lange dürfen laufende Aufträge beim Beenden fertig werden. Ein abgebrochener läuft beim nächsten Start erneut. */
const GEDULD_MS = 15_000;

const MIGRATIONEN = fileURLToPath(new URL("../../drizzle", import.meta.url));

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
    if (EINSTELLUNGEN.includes(name) || name === "TAVILY_API_KEY" || /^PG[A-Z]+$/.test(name)) Reflect.deleteProperty(process.env, name);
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
  await datenbankStarten(ort, datenbankPort);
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
  await import("../../src/server/index");
  while (!(await fetch(adresse).then((r) => r.ok, () => false))) await new Promise((weiter) => setTimeout(weiter, 100));

  const verwaltung = new pg.Client({ connectionString: url });
  await verwaltung.connect();
  const { rows } = await verwaltung.query<{ da: boolean; startpasswort: boolean }>("SELECT count(*) > 0 AS da, coalesce(bool_and(muss_passwort_wechseln), false) AS startpasswort FROM person");
  await verwaltung.end();

  const { auth } = authErstellen(verbindungenAbleiten(url, ausUmgebung("BETTER_AUTH_SECRET")).auth, {
    secret: ausUmgebung("BETTER_AUTH_SECRET"),
    baseURL: adresse,
    vertrauteUrspruenge: [],
  });
  process.on("message", (nachricht: AnDienst) => {
    if (nachricht.art === "konto" || nachricht.art === "passwort") void kontoWunsch(auth, nachricht).then(senden);
    // Ohne Antwort erinnert Turned nicht.
    else if (nachricht.art === "lernstand") void lernstand().then((stand) => (stand ? senden({ art: "lernstand", ...stand }) : undefined));
  });
  lernstand = () => lernstandHinterlegen(url, ort.daten).catch((fehler: unknown) => {
    console.error(fehler);
    return null;
  });
  void lernstand();
  setInterval(() => void lernstand(), LERNSTAND_MS).unref();
  await senden({ art: "bereit", adresse, kontoFehlt: !rows[0]?.da, startpasswortGilt: rows[0]?.startpasswort ?? false });
}

/** Das erste Konto und das vergessene Passwort, wie im Startskript für Docker. Weitere Konten legt die Verwaltung an. */
async function kontoWunsch(auth: Parameters<typeof kontoAnlegen>[0], wunsch: { art: "konto" | "passwort"; benutzername: string }): Promise<VomDienst> {
  const abgelehnt = (grund: Ablehnung): VomDienst => ({ art: "abgelehnt", grund });
  const name = benutzernameSchema.safeParse(wunsch.benutzername.trim().toLowerCase());
  if (!name.success) return abgelehnt("ungueltig");
  const benutzername = name.data;
  try {
    const vorhanden = await (await auth.$context).adapter.findOne({ model: "user", where: [{ field: "username", value: benutzername }] });
    if (wunsch.art === "passwort") {
      if (!vorhanden) return abgelehnt("unbekannt");
      return { art: "startpasswort", benutzername, startpasswort: (await passwortZuruecksetzen(auth, benutzername)).startpasswort };
    }
    if (vorhanden) return abgelehnt("vergeben");
    const startpasswort = startpasswortErzeugen();
    await kontoAnlegen(auth, { benutzername, startpasswort, administrator: true });
    return { art: "startpasswort", benutzername, startpasswort };
  } catch (fehler) {
    console.error(fehler);
    return abgelehnt("fehler");
  }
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
