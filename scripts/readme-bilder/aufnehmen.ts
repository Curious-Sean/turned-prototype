// Macht die Bilder für das README. Startet dafür eine eigene Datenbank und den Server, legt ein erfundenes Konto mit
// Beispieldaten an, führt mit Turny ein kurzes Gespräch und fotografiert fünf Ansichten nach docs/.
// Turny und die Antworten der Beispielperson laufen über die Claude Code CLI dieses Rechners.
//
// Aufruf: npm run build && npx tsx scripts/readme-bilder/aufnehmen.ts [--neu]
//
// Konto und Daten bleiben in ~/.turned-readme-bilder. Ein zweiter Lauf fotografiert nur neu und ruft kaum ein Modell auf.
// --neu verwirft den Stand und beginnt von vorne. Deine Lerndaten berührt das Skript nicht.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { text as alsText } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { z } from "zod";
import { authErstellen } from "../../src/server/auth";
import { verbindungenAbleiten } from "../../src/server/db/rollen";
import { STANDARD_MODELL } from "../../src/server/gateway/anbieter";
import { kontoAnlegen } from "../../src/server/konto";
import { gespraechSchema, turnyEreignisSchema } from "../../src/shared/schemas";
import { sseLesen } from "../../src/shared/sse";
import { en } from "../../src/shared/woerterbuch/en";
import { freienPortHolen, postgresStarten } from "../db/embedded";
import { HAUPTTHEMA, STAENDE_HAUPTTHEMA, TERMINE, THEMEN, TODOS } from "./beispieldaten";

const HTML = resolve("scripts/readme-bilder/material/heart-failure.html");
const ordner = join(homedir(), ".turned-readme-bilder");
if (process.argv.includes("--neu")) rmSync(ordner, { recursive: true, force: true });
mkdirSync(ordner, { recursive: true, mode: 0o700 });

/** Was zwischen zwei Läufen bleibt. `fertig` nennt die erledigten Schritte. */
interface Lauf {
  geheimnis: string;
  cookie: string;
  themen: Record<string, string>;
  sessionId: string;
  fertig: string[];
}
const laufDatei = join(ordner, "lauf.json");
const lauf: Lauf = existsSync(laufDatei)
  ? (JSON.parse(readFileSync(laufDatei, "utf8")) as Lauf)
  : { geheimnis: randomBytes(32).toString("hex"), cookie: "", themen: {}, sessionId: "", fertig: [] };

const mitId = z.object({ id: z.string() });
const TAG = 86_400_000;
const inTagen = (n: number): string => new Date(Date.now() + n * TAG).toISOString().slice(0, 10);

const datenbank = await postgresStarten({ verzeichnis: join(ordner, "pg"), persistent: true });
const port = await freienPortHolen();
const adresse = `http://127.0.0.1:${String(port)}`;
const server = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    // Bewusst keine .env: Der Lauf darf keinen Schlüssel kennen.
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
const db = new pg.Client({ connectionString: datenbank.url });
let browser: Browser | null = null;

try {
  await bereit();
  await db.connect();
  browser = await chromium.launch();
  await schritt("konto", konto);
  await schritt("hauptthema", () => hauptthema(browser as Browser));
  await schritt("themen", weitereThemen);
  await schritt("session", session);
  await schritt("gespraech", gespraech);
  await bilder(browser);
} catch (fehler) {
  console.error(fehler, `\nServer:\n${ausgabe.slice(-3000)}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await db.end().catch(() => undefined);
  if (server.exitCode === null) {
    const beendet = new Promise((r) => server.once("exit", r));
    server.kill("SIGTERM");
    await beendet;
  }
  await datenbank.stoppen();
}

async function schritt(name: string, arbeit: () => Promise<void>): Promise<void> {
  if (lauf.fertig.includes(name)) return;
  console.log(`Schritt: ${name}`);
  await arbeit();
  lauf.fertig.push(name);
  writeFileSync(laufDatei, JSON.stringify(lauf), { mode: 0o600 });
}

async function bereit(): Promise<void> {
  const ende = Date.now() + 240_000;
  while (Date.now() < ende) {
    if (server.exitCode !== null) throw new Error("Server beendet");
    if ((await fetch(`${adresse}/api/ich`).catch(() => null))?.status === 401) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server antwortet nach 240 s nicht");
}

async function rufen(methode: string, pfad: string, inhalt?: unknown): Promise<Response> {
  const formular = inhalt instanceof FormData;
  const antwort = await fetch(adresse + pfad, {
    method: methode,
    headers: { origin: adresse, cookie: lauf.cookie, ...(formular ? {} : { "content-type": "application/json" }) },
    ...(inhalt === undefined ? {} : { body: formular ? inhalt : JSON.stringify(inhalt) }),
  });
  const neu = antwort.headers.getSetCookie();
  if (neu.length > 0) lauf.cookie = neu.map((c) => c.split(";")[0]).join("; ");
  if (!antwort.ok) throw new Error(`${methode} ${pfad} gab ${String(antwort.status)}: ${(await antwort.text()).slice(0, 500)}`);
  return antwort;
}

async function json<T>(schema: z.ZodType<T>, methode: string, pfad: string, inhalt?: unknown): Promise<T> {
  return schema.parse(await (await rufen(methode, pfad, inhalt)).json());
}

async function konto(): Promise<void> {
  const verbindungen = verbindungenAbleiten(datenbank.url, lauf.geheimnis);
  const { auth, schliessen } = authErstellen(verbindungen.auth, { secret: lauf.geheimnis, baseURL: adresse, vertrauteUrspruenge: [] });
  const start = randomBytes(12).toString("base64url");
  // Nur ein Administrator darf Claude Code einschalten.
  await kontoAnlegen(auth, { benutzername: "lea", startpasswort: start, administrator: true });
  await schliessen();
  await rufen("POST", "/api/auth/sign-in/username", { username: "lea", password: start });
  await rufen("POST", "/api/erster-login", { neuesPasswort: randomBytes(12).toString("base64url"), sprache: "en", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } });
  await rufen("PATCH", "/api/ich", { begruessungGesehen: true });
  await rufen("PUT", "/api/modellzugang/claude-code", { gut: "sonnet", guenstig: "sonnet" });
  // Gelernte Minuten der letzten Tage, für den Streak.
  await db.query(
    `INSERT INTO aktivitaet (person_id, minute, lernen)
     SELECT person.id, date_trunc('minute', now()) - make_interval(days => tag, mins => m), true
     FROM person, generate_series(1, 11) tag, generate_series(0, 24) m ON CONFLICT DO NOTHING`,
  );
}

async function themaAnlegen(name: string, pruefungIn?: number): Promise<string> {
  const { id } = await json(mitId, "POST", "/api/themen", { name, zweck: "beides" });
  lauf.themen[name] = id;
  if (pruefungIn !== undefined) await rufen("POST", "/api/termine", { themaId: id, name: `${name} exam`, art: "pruefung", prioritaet: "hoch", datum: inTagen(pruefungIn) });
  return id;
}

async function hauptthema(b: Browser): Promise<void> {
  const seite = await b.newPage();
  await seite.goto(pathToFileURL(HTML).href);
  const pdf = await seite.pdf({ format: "A4", preferCSSPageSize: true });
  await seite.close();

  const id = await themaAnlegen(HAUPTTHEMA.name, HAUPTTHEMA.pruefungIn);
  const formular = new FormData();
  formular.set("datei", new File([new Uint8Array(pdf)], "Heart failure basics.pdf", { type: "application/pdf" }));
  formular.set("nichtVertraulich", "true");
  await rufen("POST", `/api/themen/${id}/dokumente`, formular);
  const stand = z.array(z.object({ status: z.string() }));
  for (let i = 0; (await json(stand, "GET", `/api/themen/${id}/dokumente`)).some((d) => d.status !== "bereit"); i++) {
    if (i > 120) throw new Error("Das PDF ist nach 2 Minuten nicht eingelesen");
    await new Promise((r) => setTimeout(r, 1000));
  }
  const vorschlag = await json(z.array(z.unknown()), "POST", `/api/themen/${id}/lernziele/vorschlag`, {});
  const ziele = await json(z.array(mitId), "POST", `/api/themen/${id}/lernziele`, { lernziele: vorschlag });
  await rufen("POST", `/api/themen/${id}/kurzbeschreibung`, {});
  // Die ersten drei Lernziele kommen in die Session und bleiben offen.
  for (const [i, ziel] of ziele.slice(3).entries()) {
    const [neu, prioritaet] = STAENDE_HAUPTTHEMA[i % STAENDE_HAUPTTHEMA.length] ?? ["open", "normal"];
    await db.query("UPDATE lernziel SET stand = $1, prioritaet = $2 WHERE id = $3", [neu, prioritaet, ziel.id]);
  }
  const karten = await json(z.array(mitId), "POST", `/api/themen/${id}/karten`, { lernzielIds: ziele.slice(3, 9).map((l) => l.id) });
  for (const [i, k] of karten.entries()) await karteFaellig(k.id, [-3, -1, 7, -5, 4, 0][i % 6] ?? 0);
}

/** Setzt die Karte so, als wäre sie dreimal wiederholt und in `tage` Tagen wieder fällig. */
async function karteFaellig(id: string, tage: number): Promise<void> {
  const fsrs = { stability: 12, difficulty: 5, scheduled_days: 14, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: new Date(Date.now() + (tage - 14) * TAG).toISOString() };
  // Eine Stunde früher, damit eine heute fällige Karte schon fällig ist.
  await db.query("UPDATE karteikarte SET faellig = $1, fsrs = $2, gesperrt = false, angelegt_am = now() - interval '30 days' WHERE id = $3", [new Date(Date.now() + tage * TAG - 3_600_000), fsrs, id]);
}

async function weitereThemen(): Promise<void> {
  for (const t of THEMEN) {
    const id = await themaAnlegen(t.name, t.pruefungIn);
    const ziele = await json(z.array(mitId), "POST", `/api/themen/${id}/lernziele`, { lernziele: t.ziele.map(({ wortlaut, denkstufe }) => ({ wortlaut, denkstufe, erkennbarAn: "", grundlagen: [] })) });
    for (const [i, ziel] of t.ziele.entries()) {
      const lernzielId = ziele[i]?.id;
      if (lernzielId === undefined) throw new Error(`Lernziel fehlt: ${ziel.wortlaut}`);
      await db.query("UPDATE lernziel SET stand = $1, prioritaet = $2 WHERE id = $3", [ziel.stand, ziel.prioritaet ?? "normal", lernzielId]);
      if (!ziel.karte) continue;
      const [frage, antwort, faelligIn] = ziel.karte;
      const karte = await json(mitId, "POST", `/api/themen/${id}/karten/eigene`, { frage, antwort, lernziel: { id: lernzielId } });
      await karteFaellig(karte.id, faelligIn);
    }
    if (t.abgeschlossen) {
      const fertig = new Date(Date.now() - 9 * TAG);
      await db.query(
        `INSERT INTO session (person_id, thema_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler, status, abschliessen_am, angelegt_am, nacherzaehlung_faellig)
         SELECT person_id, id, $2, 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}', 'abgeschlossen', $3, $3, $4 FROM thema WHERE id = $1`,
        [id, t.abgeschlossen.name, fertig, new Date(Date.now() + t.abgeschlossen.faelligIn * TAG)],
      );
    }
  }
  for (const t of TERMINE) await rufen("POST", "/api/termine", { themaId: lauf.themen[t.thema], name: t.name, art: t.art, datum: inTagen(t.in), ...(t.uhrzeit ? { uhrzeit: t.uhrzeit } : {}), ...(t.prioritaet ? { prioritaet: t.prioritaet } : {}) });
  for (const t of TODOS) await rufen("POST", "/api/todos", { titel: t.titel, faellig: inTagen(t.in), ...(t.thema ? { themaId: lauf.themen[t.thema] } : {}), ...(t.prioritaet ? { todoPrioritaet: t.prioritaet } : {}) });
}

async function session(): Promise<void> {
  const themaId = lauf.themen[HAUPTTHEMA.name] ?? "";
  const dokumente = await json(z.array(mitId), "GET", `/api/themen/${themaId}/dokumente`);
  const ziele = await json(z.array(mitId), "GET", `/api/themen/${themaId}/lernziele`);
  const { id } = await json(mitId, "POST", "/api/sessions", {
    themaId,
    dokumentIds: dokumente.map((d) => d.id),
    lernzielIds: ziele.slice(0, 5).map((l) => l.id),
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
  await rufen("POST", `/api/sessions/${id}/plan`, {});
  lauf.sessionId = id;
}

/** Antwortet, bis Turny eine Antwort bewertet hat und eine Frage offen ist, höchstens zwölfmal. */
async function gespraech(): Promise<void> {
  const s = `/api/sessions/${lauf.sessionId}`;
  for (let i = 0; i < 12; i++) {
    const stand = gespraechSchema.parse(await (await rufen("GET", `${s}/gespraech`)).json());
    if (stand.bewertungen.length >= 1 && stand.offen) return;
    const verlauf = [...stand.nachrichten.map((n) => `${n.rolle}: ${n.text}`), `OPEN QUESTION: ${stand.offen?.text ?? "none"}`].join("\n");
    const text = await antwortSchreiben(verlauf);
    console.log(`Frage: ${stand.offen?.text ?? "keine"}\nAntwort: ${text}`);
    const antwort = await rufen("POST", `${s}/turny`, { text, sicherheit: 70 });
    if (!antwort.body) throw new Error("Turny antwortet ohne Inhalt");
    for await (const e of sseLesen(antwort.body)) {
      const ereignis = turnyEreignisSchema.parse(JSON.parse(e.data));
      if (ereignis.art === "fehler" || ereignis.art === "pausiert") throw new Error(`Turny: ${JSON.stringify(ereignis)}`);
    }
  }
}

async function antwortSchreiben(verlauf: string): Promise<string> {
  const auftrag = [
    "You are a medical student learning about heart failure with the AI tutor Turny.",
    "Write your answer to Turny's open question: correct according to the handout, first person where natural, plain sentences, at most 40 words, no lists, no dashes. Output only the answer.",
    `<handout>${readFileSync(HTML, "utf8").replace(/<style>[\s\S]*?<\/style>/, "")}</handout>`,
    `<conversation>${verlauf}</conversation>`,
  ].join("\n");
  // Nicht blockierend: Sonst merkt fetch nicht, dass der Server die Verbindung inzwischen geschlossen hat.
  const cli = spawn("claude", ["-p", "--model", "sonnet", "--no-session-persistence", "--tools", ""], { cwd: ordner, stdio: ["pipe", "pipe", "inherit"] });
  cli.stdin.end(auftrag);
  const [antwort, [code]] = await Promise.all([alsText(cli.stdout), once(cli, "close") as Promise<[number | null]>]);
  if (code !== 0 || antwort.trim() === "") throw new Error(`claude endete mit ${String(code)}`);
  return antwort.trim();
}

async function fundstelleAufklappen(page: Page): Promise<void> {
  await page.locator(".ergebnis button.beleg:not([disabled])").last().click();
}

/** Schiebt die letzte bewertete Antwort nach oben ins Bild, darunter steht Turnys Bewertung. */
async function antwortNachOben(page: Page): Promise<void> {
  await page.locator(".ergebnis").last().evaluate((karte) => {
    const antworten = [...document.querySelectorAll(".schritt-du")];
    const davor = antworten.filter((a) => (a.compareDocumentPosition(karte) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    (davor.at(-1) ?? karte).scrollIntoView({ block: "start" });
    // Nur das Gespräch soll scrollen, nicht die Seite: Sonst verschwindet der Kopf des Viewers.
    window.scrollTo(0, 0);
  });
}

/** Fotografiert die fünf Ansichten, 1440 Pixel breit. Jede beginnt auf der Übersicht. */
async function bilder(b: Browser): Promise<void> {
  const kontext = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-GB", timezoneId: "Europe/Zurich", reducedMotion: "reduce" });
  await kontext.addCookies(lauf.cookie.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: decodeURIComponent(c.slice(c.indexOf("=") + 1)), url: adresse })));
  await kontext.addInitScript(() => {
    localStorage.setItem("turned-hinweise-aus", "1");
    localStorage.setItem("turned-hinweise-zaehler-aus", "1");
  });
  const { name } = await json(z.object({ name: z.string() }), "GET", `/api/sessions/${lauf.sessionId}`);
  const zurSession = async (page: Page) => {
    await page.getByRole("button", { name: en["start.fortsetzen_name"].replace("{name}", name) }).first().click();
    await page.waitForTimeout(5000);
  };
  // Bild, Höhe in Pixeln und Weg von der Übersicht dorthin.
  const ansichten: [string, number, (page: Page) => Promise<void>][] = [
    ["startseite", 1180, () => Promise.resolve()],
    ["thema", 900, async (page) => page.getByRole("region", { name: en["start.themen"] }).getByRole("button", { name: new RegExp(`^${HAUPTTHEMA.name}`) }).first().click()],
    ["session", 900, async (page) => {
      await zurSession(page);
      await fundstelleAufklappen(page);
      await antwortNachOben(page);
    }],
    ["viewer", 900, async (page) => {
      await zurSession(page);
      await fundstelleAufklappen(page);
      await page.locator(".ergebnis button.beleg-ausschnitt").last().click();
      await page.waitForTimeout(6000);
      await antwortNachOben(page);
    }],
    ["lernplan", 560, async (page) => {
      await zurSession(page);
      await page.getByRole("tab", { name: en["schritt.reiter.plan"], exact: true }).click();
      await page.getByRole("button", { name: en["session.plan_vergroessern"], exact: true }).click();
    }],
  ];
  for (const [bild, hoehe, oeffnen] of ansichten) {
    await rufen("POST", `/api/sessions/${lauf.sessionId}/unterbrechen`).catch(() => undefined);
    const page = await kontext.newPage();
    await page.setViewportSize({ width: 1440, height: hoehe });
    page.setDefaultTimeout(20_000);
    await page.goto(adresse);
    await page.waitForLoadState("networkidle");
    try {
      await oeffnen(page);
      await page.waitForTimeout(2500);
      await page.screenshot({ path: `docs/${bild}.png` });
      console.log(`Bild: docs/${bild}.png`);
    } catch (fehler) {
      process.exitCode = 1;
      await page.screenshot({ path: join(ordner, `fehler-${bild}.png`) });
      console.error(`Bild ${bild} fehlt, Stand in ${ordner}/fehler-${bild}.png:`, String(fehler).slice(0, 500));
    }
    await page.close();
  }
  await kontext.close();
}
