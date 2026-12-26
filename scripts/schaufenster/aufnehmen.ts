// Ticket 497: nimmt für das Schaufenster auf, was der echte Server antwortet. Startet dafür eine eigene Datenbank und den
// Server aus src/server, legt ein erfundenes Konto an und geht den Ablauf der Demo durch: Thema mit den Probe-PDFs,
// Session zu "Brot lagern", zwei Antworten nach `WEGE`, Abschliessen. Turny antwortet über die Claude Code CLI dieses
// Rechners (ADR 0012), dafür braucht das Skript keinen API-Schlüssel. Jeder Lauf ruft das Modell auf.
//
// Aufruf: npm run schaufenster:aufnehmen -- <de|en> [--neu]
//
// Vor jeder Antwort sichert das Skript die Datenbank und stellt sie für die nächste Antwort wieder her. So gehen alle
// Wege vom selben Stand aus. Die vorbereiteten Antworten der Person stehen in src/schaufenster/antworten.<sprache>.json.
// Bricht das Skript ab, macht der nächste Lauf dort weiter. Nach einer Änderung an einer Antwort nimmt er nur auf, was auf
// sie folgt. --neu verwirft den bisherigen Stand.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { z } from "zod";
import { authErstellen } from "../../src/server/auth";
import { verbindungenAbleiten } from "../../src/server/db/rollen";
import { STANDARD_MODELL } from "../../src/server/gateway/anbieter";
import { kontoAnlegen } from "../../src/server/konto";
import { sseLesen } from "../../src/shared/sse";
import { AUSZUEGE } from "../../src/shared/probe-pdfs";
import {
  dokumentSchema,
  inhaltArtSchema,
  lernzielListeSchema,
  lernzielVorschlagListeSchema,
  sessionSchema,
  spracheSchema,
  themaSchema,
  themenplanSchema,
  turnyEreignisSchema,
  type TurnyEreignis,
} from "../../src/shared/schemas";
import { uebersetzen } from "../../src/shared/woerterbuch";
import { packen, SICHERHEIT, WEGE, type Antworten, type Aufnahme, type Stand } from "../../src/schaufenster/aufnahme";
import { freienPortHolen, postgresStarten } from "../db/embedded";

const sprache = spracheSchema.parse(process.argv[2]);
const ordner = join(homedir(), ".turned-schaufenster", sprache);
if (process.argv.includes("--neu")) rmSync(ordner, { recursive: true, force: true });
mkdirSync(ordner, { recursive: true, mode: 0o700 });

/** Was zwischen zwei Läufen bleibt: Zugang zum erfundenen Konto und das bisher Aufgenommene. Liegt nie im Repo. */
interface Lauf {
  geheimnis: string;
  cookie: string;
  personId: string;
  themaId: string;
  sessionId: string;
  aufnahme: Aufnahme;
  /** Mit welchem Text eine Antwort aufgenommen ist. */
  texte: Record<string, string>;
}
const laufDatei = join(ordner, "lauf.json");
const lauf: Lauf = existsSync(laufDatei)
  ? (JSON.parse(readFileSync(laufDatei, "utf8")) as Lauf)
  : { geheimnis: randomBytes(32).toString("hex"), cookie: "", personId: "", themaId: "", sessionId: "", aufnahme: { zeit: "", staende: {}, schritte: {} }, texte: {} };
const merken = () => {
  writeFileSync(laufDatei, JSON.stringify(lauf), { mode: 0o600 });
};

const antwortenDatei = `src/schaufenster/antworten.${sprache}.json`;
const antworten = JSON.parse(readFileSync(antwortenDatei, "utf8")) as Antworten;

const datenbank = await postgresStarten({ verzeichnis: join(ordner, "pg"), persistent: true });
const port = await freienPortHolen();
const adresse = `http://127.0.0.1:${String(port)}`;
const server = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    // Bewusst keine .env: Die Aufnahme darf keinen Schlüssel kennen.
    ENV_DATEI: join(ordner, "keine.env"),
    DATABASE_URL: datenbank.url,
    BETTER_AUTH_SECRET: lauf.geheimnis,
    BASE_URL: adresse,
    VERTRAUTE_URSPRUENGE: adresse,
    PORT: String(port),
    TURNY_ANBIETER: "anthropic",
    TURNY_MODELL: STANDARD_MODELL.anthropic,
    ANTHROPIC_API_KEY: "platzhalter-die-cli-braucht-keinen",
    ABLAGE_ORDNER: join(ordner, "ablage"),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let ausgabe = "";
server.stdout.on("data", (d: Buffer) => (ausgabe += d.toString()));
server.stderr.on("data", (d: Buffer) => (ausgabe += d.toString()));
const verbindung = new pg.Client({ connectionString: datenbank.url });

try {
  await bereit();
  await verbindung.connect();
  await aufnehmen();
} catch (fehler) {
  console.error(fehler, `\nServer:\n${ausgabe.slice(-3000)}`);
  process.exitCode = 1;
} finally {
  await verbindung.end().catch(() => undefined);
  if (server.exitCode === null) {
    const beendet = new Promise((r) => server.once("exit", r));
    server.kill("SIGTERM");
    await beendet;
  }
  await datenbank.stoppen();
}

async function bereit(): Promise<void> {
  const ende = Date.now() + 240_000;
  while (Date.now() < ende) {
    if (server.exitCode !== null) throw new Error("Server beendet");
    const antwort = await fetch(`${adresse}/api/ich`).catch(() => null);
    if (antwort?.status === 401) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server antwortet nach 240 s nicht");
}

async function rufen(methode: string, pfad: string, inhalt?: unknown): Promise<Response> {
  const antwort = await fetch(adresse + pfad, {
    method: methode,
    headers: { origin: adresse, "content-type": "application/json", cookie: lauf.cookie },
    ...(inhalt === undefined ? {} : { body: JSON.stringify(inhalt) }),
  });
  const neu = antwort.headers.getSetCookie();
  if (neu.length > 0) lauf.cookie = neu.map((c) => c.split(";")[0]).join("; ");
  if (!antwort.ok) throw new Error(`${methode} ${pfad} gab ${String(antwort.status)}: ${(await antwort.text()).slice(0, 500)}`);
  return antwort;
}

async function json<T>(schema: z.ZodType<T>, methode: string, pfad: string, inhalt?: unknown): Promise<T> {
  return schema.parse(await (await rufen(methode, pfad, inhalt)).json());
}

async function aufnehmen(): Promise<void> {
  if (lauf.sessionId === "") await vorbereiten();
  verwerfen((name) => !erreichbar(name));
  await weg("");
  const text = JSON.stringify(packen(lauf.aufnahme), null, 1);
  for (const geheim of [lauf.personId, lauf.geheimnis, lauf.cookie, homedir()]) if (text.includes(geheim)) throw new Error("Die Aufnahme enthält Angaben zum Konto");
  if (/[\w.]+@[\w-]+\.\w+|sk-[\w-]{10}/.test(text)) throw new Error("Die Aufnahme enthält eine E-Mail-Adresse oder einen Schlüssel");
  writeFileSync(`src/schaufenster/aufnahme.${sprache}.json`, `${text}\n`);
  console.log(`Aufnahme fertig: src/schaufenster/aufnahme.${sprache}.json, ${String(Math.round(text.length / 1024))} KB`);
}

/** Konto, Thema mit den Probe-PDFs und Session, mit denselben Anfragen wie die Oberfläche in der Demo. */
async function vorbereiten(): Promise<void> {
  const verbindungen = verbindungenAbleiten(datenbank.url, lauf.geheimnis);
  const { auth, schliessen } = authErstellen(verbindungen.auth, { secret: lauf.geheimnis, baseURL: adresse, vertrauteUrspruenge: [] });
  const start = randomBytes(12).toString("base64url");
  await kontoAnlegen(auth, { benutzername: "gast", startpasswort: start, administrator: true });
  await schliessen();
  await rufen("POST", "/api/auth/sign-in/username", { username: "gast", password: start });
  await rufen("POST", "/api/erster-login", {
    neuesPasswort: randomBytes(12).toString("base64url"),
    sprache,
    zustimmungen: { nutzungsbedingungen: true, datenschutz: true },
  });
  const person = await verbindung.query<{ id: string }>('select id from person limit 1');
  lauf.personId = person.rows[0]?.id ?? "";
  lauf.aufnahme.zeit = new Date().toISOString();
  await rufen("PUT", "/api/modellzugang/claude-code", { gut: "sonnet", guenstig: "sonnet" });
  await standSichern("leer");

  const thema = await json(themaSchema, "POST", "/api/themen", {
    name: uebersetzen(sprache, "probe.thema"),
    ordnerId: null,
    zweck: "beides",
    rahmen: { hintergrund: "", setting: "", weglassen: "", tiefenfilter: "", exaktWerte: "", materialtreue: null },
  });
  lauf.themaId = thema.id;
  const t = `/api/themen/${thema.id}`;
  const schritte = lauf.aufnahme.schritte;
  schritte["thema"] = { json: thema };
  schritte["probe-pdfs"] = { json: await (await rufen("POST", `${t}/probe-pdfs`, {})).json() };
  await new Promise((r) => setTimeout(r, 3000));
  const vorschlag = await json(lernzielVorschlagListeSchema, "POST", `${t}/lernziele/vorschlag`, {});
  schritte["vorschlag"] = { json: vorschlag };
  schritte["lernziele"] = { json: await (await rufen("POST", `${t}/lernziele`, { lernziele: vorschlag })).json() };
  await standSichern("thema");

  const dokumente = await json(dokumentSchema.array(), "GET", `${t}/dokumente`);
  const plan = await json(themenplanSchema, "GET", `${t}/lernzielplan`);
  await json(lernzielListeSchema, "GET", `${t}/lernziele`);
  const auszug = AUSZUEGE.find((a) => a.id === "brot-lagern");
  const titel = auszug?.titel[sprache] ?? "";
  const dokument = dokumente.find((d) => d.dateiname.includes(titel));
  const gruppe = plan.gruppen.find((g) => g.name === titel);
  if (!dokument || !gruppe) throw new Error(`Auszug "${titel}" fehlt im Thema`);
  const session = await json(sessionSchema, "POST", "/api/sessions", {
    themaId: thema.id,
    dokumentIds: [dokument.id],
    lernzielIds: gruppe.lernziele,
    schwerpunkt: "",
    vorwissen: "erstes_lernen",
    fokus: "verstehen",
    tiefe: "standard",
    abfrageAbstand: "schritt",
    weglassen: "",
    tiefenfilter: "",
    materialtreue: "strikt",
    fuerThema: { weglassen: true, tiefenfilter: true, materialtreue: true },
    regler: { remember: "maximal", understand: "maximal", apply: "standard", analyse: "standard", evaluate: "standard", create: "standard", integrativ: "standard", transfer: "standard", freieAntwort: "maximal" },
  });
  schritte["session"] = { json: session };
  schritte["plan"] = { json: await (await rufen("POST", `/api/sessions/${session.id}/plan`, {})).json() };
  lauf.sessionId = session.id;
  await standSichern("s");
  merken();
}

/** Ein Punkt im Gespräch: `pfad` nennt die bisherigen Antworten, etwa "wh" für "Weiss nicht", dann halb richtig. */
async function weg(pfad: string): Promise<void> {
  const name = `s${pfad}`;
  const arten = WEGE[pfad];
  if (!arten) {
    if (!lauf.aufnahme.staende[`${name}!!!!`]) await abschliessen(name);
    return;
  }
  for (const art of arten) {
    const neu = name + art;
    const text = art === "w" ? uebersetzen(sprache, "schritt.weiss_nicht") : antworten[pfad];
    if (!text) throw new Error(`In ${antwortenDatei} fehlt die Antwort zu "${pfad}"`);
    // Eine geänderte Antwort macht alles ungültig, was auf sie folgt.
    if (lauf.texte[neu] !== text) verwerfen((alt) => alt.startsWith(neu));
    if (!lauf.aufnahme.staende[neu]) {
      await standZurueck(name);
      lauf.aufnahme.schritte[neu] = { ereignisse: await turny("turny", { text, sicherheit: SICHERHEIT[art] }) };
      await standSichern(neu);
      lauf.texte[neu] = text;
      merken();
      console.log(`aufgenommen: ${neu}`);
    }
    await weg(pfad + art);
  }
}

function verwerfen(ungueltig: (name: string) => boolean): void {
  for (const liste of [lauf.aufnahme.staende, lauf.aufnahme.schritte, lauf.texte]) {
    for (const name of Object.keys(liste)) if (ungueltig(name)) Reflect.deleteProperty(liste, name);
  }
}

/** Ob ein Gesprächsstand über `WEGE` erreichbar ist. Stände aus früheren Aufnahmen mit anderen Wegen fallen weg. */
function erreichbar(name: string): boolean {
  const pfad = /^s([rhw]*)!*$/.exec(name)?.[1];
  if (pfad === undefined) return true;
  return Array.from(pfad).every((art, i) => WEGE[pfad.slice(0, i)]?.some((a) => a === art));
}

/** Schickt eine Anfrage, die Turny als Stream beantwortet. Bricht bei einem Fehler ab, damit nie einer in der Aufnahme landet. */
async function turny(was: string, inhalt: unknown): Promise<TurnyEreignis[]> {
  const antwort = await rufen("POST", `/api/sessions/${lauf.sessionId}/${was}`, inhalt);
  const ereignisse: TurnyEreignis[] = [];
  if (!antwort.body) throw new Error(`${was} ohne Inhalt`);
  for await (const e of sseLesen(antwort.body)) {
    const ereignis = turnyEreignisSchema.parse(JSON.parse(e.data));
    if (ereignis.art === "fehler" || ereignis.art === "pausiert") throw new Error(`Turny: ${JSON.stringify(ereignis)}`);
    // Was der Code verworfen hat und Turnys Gedanken gehören nicht ins Schaufenster.
    if (ereignis.art === "neu") ereignisse.length = 0;
    else if (ereignis.art === "stueck" || ereignis.art === "fertig") ereignisse.push(ereignis);
  }
  if (!ereignisse.some((e) => e.art === "fertig")) throw new Error(`${was} endete ohne Nachricht`);
  return ereignisse;
}

/** "Abschliessen": Turny stellt eine letzte Frage. Die Aufnahme überspringt sie, dann die Nacherzählung und die Reibungsfrage. */
async function abschliessen(name: string): Promise<void> {
  const s = `/api/sessions/${lauf.sessionId}`;
  await standZurueck(name);
  const schritte = lauf.aufnahme.schritte;
  schritte[`${name}!`] = { ereignisse: await turny("abschliessen", null) };
  await standSichern(`${name}!`);
  schritte[`${name}!!`] = { ereignisse: await turny("ueberspringen", { gruende: ["anderes_wichtiger"] }) };
  await standSichern(`${name}!!`);
  schritte[`${name}!!!`] = { json: await (await rufen("POST", `${s}/nacherzaehlung`, { ueberspringen: true })).json() };
  await standSichern(`${name}!!!`);
  schritte[`${name}!!!!`] = { json: await (await rufen("POST", `${s}/reibung`, { ueberspringen: true })).json() };
  await standSichern(`${name}!!!!`);
  merken();
  console.log(`abgeschlossen: ${name}`);
}

/** Alle Anfragen, die nur lesen und die das Schaufenster beantworten kann. */
function lesepfade(): string[] {
  const themen = lauf.themaId ? [lauf.themaId] : [];
  const sessions = lauf.sessionId ? [lauf.sessionId] : [];
  return [
    ...["ich", "probe-pdfs", "themen", "themenkarten", "weitermachen", "profil", "tages-todos", "termine", "kalender-extern", "sessions", "notizen"],
    ...["skizzen", "ordner/dokumente", "leiste/reihenfolge", "papierkorb", "links/ziele", "e-learnings", "vorbilder", "freunde", "freunde/einladungen"],
    ...["blockiert", "challenges", "fehler", "wiederholen/themen", "wiederholen/karten", "wiederholen/sessions", "bildkriterium/dokumente", "dokumente"],
    ...inhaltArtSchema.options.map((a) => `inhalte/${a}`),
    ...themen.flatMap((id) => ["", "/sessions", "/verlinkt-von", "/e-learning-fassung", "/lernziele", "/dokumente", "/sicherheit", "/lernzielplan", "/karten", "/umfang", "/e-learning-auswahl"].map((p) => `themen/${id}${p}`)),
    ...sessions.flatMap((id) => ["", "/abruf", "/gespraech", "/kontext", "/mitschrift", "/mitschrift/verlinkt-von", "/skizzen", "/lernzielplan", "/zwischenfrage", "/umfang"].map((p) => `sessions/${id}${p}`)),
  ].map((p) => `/api/${p}`);
}

async function lesen(): Promise<Stand> {
  const stand: Stand = {};
  const holen = async (pfad: string) => {
    const antwort = await fetch(adresse + pfad, { headers: { cookie: lauf.cookie } });
    if (antwort.status === 204) stand[pfad] = null;
    else if (antwort.ok) stand[pfad] = await antwort.json();
  };
  for (const pfad of lesepfade()) await holen(pfad);
  const dokumente = lauf.themaId ? dokumentSchema.array().parse(stand[`/api/themen/${lauf.themaId}/dokumente`]) : [];
  for (const d of dokumente) for (const p of ["", "/markierungen", "/verlinkt-von"]) await holen(`/api/dokumente/${d.id}${p}`);
  return stand;
}

/** Wartet, bis der Server im Hintergrund fertig ist, liest alles und sichert die Datenbank unter diesem Namen. */
async function standSichern(name: string): Promise<void> {
  let stand = await lesen();
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const neu = await lesen();
    const gleich = JSON.stringify(neu) === JSON.stringify(stand);
    stand = neu;
    if (gleich) break;
  }
  lauf.aufnahme.staende[name] = stand;
  const schema = pg.escapeIdentifier(`stand_${name}`);
  await verbindung.query(`drop schema if exists ${schema} cascade; create schema ${schema}`);
  for (const t of await tabellen()) await verbindung.query(`create table ${schema}.${pg.escapeIdentifier(t)} as table public.${pg.escapeIdentifier(t)}`);
}

async function tabellen(): Promise<string[]> {
  const r = await verbindung.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public' order by 1");
  return r.rows.map((z) => z.tablename);
}

async function standZurueck(name: string): Promise<void> {
  const schema = pg.escapeIdentifier(`stand_${name}`);
  const namen = await tabellen();
  await verbindung.query("begin; set local session_replication_role = replica");
  await verbindung.query(`truncate ${namen.map((t) => `public.${pg.escapeIdentifier(t)}`).join(", ")} cascade`);
  for (const t of namen) {
    const spalten = await verbindung.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' order by ordinal_position",
      [t],
    );
    const liste = spalten.rows.map((s) => pg.escapeIdentifier(s.column_name)).join(", ");
    await verbindung.query(`insert into public.${pg.escapeIdentifier(t)} (${liste}) overriding system value select ${liste} from ${schema}.${pg.escapeIdentifier(t)}`);
  }
  await verbindung.query("commit");
}
