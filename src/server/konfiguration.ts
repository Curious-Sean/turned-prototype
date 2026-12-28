import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { z } from "zod";
import { anbieterSchema, type Anbieter } from "../shared/schemas";
import { KeinSchluessel, SCHLUESSEL_VARIABLE, STANDARD_MODELL } from "./gateway/anbieter";
import type { Modellkatalog } from "./gateway/katalog";
import type { Betreiber } from "../shared/betreiber";

const umgebungSchema = z.object({
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET braucht mindestens 32 Zeichen"),
  BASE_URL: z.url().default("http://localhost:3000"),
  VERTRAUTE_URSPRUENGE: z.string().default("http://localhost:5173"),
  PORT: z.coerce.number().int().positive().default(3000),
  /**
   * Adresse, auf der der Server Verbindungen annimmt (Ticket 417). Vorgabe: nur dieser Rechner. Im Container setzt das
   * Dockerfile `0.0.0.0`, sonst erreicht der veröffentlichte Port den Server nicht.
   */
  HOST: z.string().min(1).default("127.0.0.1"),
  /**
   * Ticket 541: Name oder Adresse des einen Vermittlers (Reverse Proxy) vor dem Server, etwa `caddy`. Nur in Verbindungen
   * von ihm zählt die Login-Bremse die Adresse aus `x-forwarded-for`. Ohne Angabe glaubt der Server diesem Kopf nie.
   */
  VERTRAUTER_VERMITTLER: z.string().optional(),
  /**
   * Adresse, unter der ein Handy den Server erreicht, für den QR-Code von "Foto vom Handy" (Ticket 505). Im WLAN etwa
   * `http://192.168.1.20:3000`. Ohne Angabe gilt die Adresse, unter der die Person Turned am Computer geöffnet hat.
   */
  HANDY_ADRESSE: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Ticket 508: Anzeige-Port von `cloudflared`, etwa `http://tunnel:2000`. Ist er gesetzt, öffnet der Server HANDY_PORT nur
   * mit der Seite für das Handy, und der QR-Code nimmt die Adresse des Tunnels statt HANDY_ADRESSE.
   */
  HANDY_TUNNEL: z.url({ protocol: /^http$/ }).optional(),
  /** Ticket 542: Wer diese Instanz betreibt, für das Impressum. Geprüft in `betreiberAus`. */
  BETREIBER_NAME: z.string().optional(),
  BETREIBER_KONTAKT: z.string().optional(),
  HANDY_PORT: z.coerce.number().int().positive().default(3001),
  /**
   * Schlüssel von turned je Anbieter (ADR 0006, Ticket 43). Nur der Webserver braucht den des gewählten
   * Anbieters, nicht `konto:anlegen`. Namen siehe `SCHLUESSEL_VARIABLE`.
   */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  MISTRAL_API_KEY: z.string().min(1).optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  /**
   * Geheimnis, mit dem der Server die eigenen API-Schlüssel der Personen verschlüsselt (ADR 0007, Ticket 51). Liegt nie in
   * der Datenbank. Ohne Angabe bieten die Einstellungen den eigenen Schlüssel nicht an. Wer es ändert, macht gespeicherte
   * Schlüssel unlesbar; die Personen müssen sie neu eintragen.
   */
  SCHLUESSEL_GEHEIMNIS: z.string().min(32, "SCHLUESSEL_GEHEIMNIS braucht mindestens 32 Zeichen").optional(),
  /** Schlüssel von turned für Jev, den Entscheider (Ticket 20). Ohne ihn entscheidet das Lehrmodell allein. Geprüft in `jevEinstellung`. */
  TYPESAFE_API_KEY: z.string().optional(),
  /**
   * Schlüssel von turned für Cohere, Embeddings und Reranker der Suche nach Bedeutung (Ticket 30). Ohne ihn sucht die
   * Suche nur nach Wortlaut. Geprüft in `cohereSchluessel`.
   */
  COHERE_API_KEY: z.string().optional(),
  /**
   * Schlüssel von turned für Deepgram, die Umschrift des Mikrofons (Ticket 203). Ohne ihn meldet der Server das beim Start,
   * und das Mikrofon zeigt Personen ohne eigenen Deepgram-Schlüssel einen Fehler. Gelesen in `dienste-von-turned.ts`, wie der Schlüssel von der Seite "Modelle" (Ticket 261).
   */
  DEEPGRAM_API_KEY: z.string().optional(),
  /** Schwelle für Jev, siehe `jevEinstellung`. */
  JEV_SCHWELLE: z.string().optional(),
  /** Wer Turny antworten lässt. Standard bleibt Anthropic. Geprüft erst in `turnyZugang`, nur der Webserver braucht es. */
  TURNY_ANBIETER: z.string().optional(),
  /**
   * Modell für Turny, im Namen des Anbieters, bei OpenRouter etwa "anthropic/…". Ohne Angabe nur bei Anthropic
   * `STANDARD_MODELL`. Das Lehrmodell ist offen bis nach den ersten Tests, siehe 01-architektur.md, "Modelle".
   */
  TURNY_MODELL: z.string().min(1).optional(),
  /**
   * Günstiges Modell für Hilfsaufgaben, heute Bildbeschreibungen beim Upload und Kurzbeschreibungen (Tickets 08, 11 und 48). Geprüft erst in
   * `guenstigZugang`. Ohne eigenen Anbieter gilt TURNY_ANBIETER, ohne Modell übernimmt das gute Modell.
   */
  TURNY_ANBIETER_GUENSTIG: z.string().optional(),
  TURNY_MODELL_GUENSTIG: z.string().optional(),
  /**
   * Startwert des Kostenlimits in Dollar pro Woche, für jede Person ohne eigenes Limit (Ticket 05).
   * 5 Dollar ist ein Wert ohne Evidenz. Festlegen nach den ersten Sessions des Gründers, siehe 01-architektur.md.
   */
  KOSTENLIMIT_DOLLAR_WOCHE: z.coerce.number().nonnegative().default(5),
  /**
   * Ordner für hochgeladene Dateien, die Ablage aus 01-architektur.md ("Objektspeicher"). Relativ zum Arbeitsordner
   * des Servers. Enthält Dokumente der Personen, gehört also nicht ins Repo und muss mit gesichert und gelöscht werden.
   */
  ABLAGE_ORDNER: z.string().min(1).default("daten/ablage"),
  /** Zeitzone, in der die Woche des Kostenlimits Montag 00:00 beginnt. Annahme aus Ticket 05. */
  KOSTENLIMIT_ZEITZONE: z
    .string()
    .default("Europe/Zurich")
    .refine(zeitzoneGueltig, { error: "KOSTENLIMIT_ZEITZONE ist keine IANA-Zeitzone wie Europe/Zurich" }),
});

/** Die Namen aller Einstellungen, die `konfigurationPruefen` kennt. */
export const EINSTELLUNGEN = Object.keys(umgebungSchema.shape);

function zeitzoneGueltig(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("de", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export type Konfiguration = z.infer<typeof umgebungSchema> & { vertrauteUrspruenge: string[] };

/**
 * Anbieter, Modell und Schlüssel für Turny, so wie das Gateway sie braucht. Den Preis liest das Gateway bei jedem
 * Aufruf aus dem Modellkatalog, damit ein neuer Katalog ohne Neustart gilt (Ticket 56).
 */
export interface TurnyZugang {
  anbieter: Anbieter;
  modell: string;
  schluessel: string;
}

/** Die zwei Orte in `.env`, an denen ein Modell eingestellt ist. */
interface Einstellung {
  anbieterVariable: "TURNY_ANBIETER" | "TURNY_ANBIETER_GUENSTIG";
  modellVariable: "TURNY_MODELL" | "TURNY_MODELL_GUENSTIG";
}

/**
 * Anbieter, Modell und Schlüssel des guten Modells, das als Turny lehrt. Fehlt der Schlüssel des gewählten Anbieters
 * oder das Modell, wirft die Funktion mit einer Meldung, die sagt, was in `.env` fehlt.
 * Nennt der Modellkatalog keinen Preis des Modells, wirft sie ebenfalls: Ohne Preis kann das Gateway das Kostenlimit
 * nicht prüfen.
 */
export function turnyZugang(umgebung: Partial<Record<string, string>>, katalog: Pick<Modellkatalog, "preis">): TurnyZugang {
  const anbieter = anbieterLesen(umgebung, "TURNY_ANBIETER") ?? "anthropic";
  const modell =
    leerAlsFehlend(umgebung.TURNY_MODELL) ?? (anbieter === "anthropic" ? STANDARD_MODELL.anthropic : undefined);
  return zugangPruefen(umgebung, { anbieterVariable: "TURNY_ANBIETER", modellVariable: "TURNY_MODELL" }, anbieter, modell, katalog);
}

/**
 * Zugang zum günstigen Modell für Hilfsaufgaben, heute Bildbeschreibungen beim Upload und Kurzbeschreibungen (Tickets 08, 11 und 48).
 * Ohne `TURNY_ANBIETER_GUENSTIG` gilt der Anbieter des guten Modells. Ist keine der beiden Variablen gesetzt,
 * gibt die Funktion `turny` selbst zurück: Das gute Modell übernimmt die Hilfsaufgaben. Das kostet mehr, aber keine
 * fällt weg. Sonst gelten dieselben Prüfungen wie in `turnyZugang`. Ein eigener Anbieter ohne Modell bricht den Start ab.
 */
export function guenstigZugang(
  umgebung: Partial<Record<string, string>>,
  turny: TurnyZugang,
  katalog: Pick<Modellkatalog, "preis">,
): TurnyZugang {
  const einstellung = { anbieterVariable: "TURNY_ANBIETER_GUENSTIG", modellVariable: "TURNY_MODELL_GUENSTIG" } as const;
  const eigenerAnbieter = anbieterLesen(umgebung, "TURNY_ANBIETER_GUENSTIG");
  const modell = leerAlsFehlend(umgebung.TURNY_MODELL_GUENSTIG);
  if (eigenerAnbieter === undefined && modell === undefined) return turny;
  return zugangPruefen(umgebung, einstellung, eigenerAnbieter ?? turny.anbieter, modell, katalog);
}

/**
 * Der Betreiber der Instanz (Ticket 542). null ohne Angabe: Dann sagt das Impressum, dass niemand eingetragen ist. Ein
 * Kontakt ohne Namen oder einer, der weder E-Mail-Adresse noch Webadresse ist, hält den Start an.
 */
export function betreiberAus(umgebung: { BETREIBER_NAME?: string | undefined; BETREIBER_KONTAKT?: string | undefined }): Betreiber | null {
  const name = leerAlsFehlend(umgebung.BETREIBER_NAME)?.trim();
  const kontakt = leerAlsFehlend(umgebung.BETREIBER_KONTAKT)?.trim();
  if (kontakt !== undefined && !z.union([z.email(), z.url({ protocol: /^https?$/ })]).safeParse(kontakt).success) {
    throw new Error(`BETREIBER_KONTAKT=${kontakt} ist weder eine E-Mail-Adresse noch eine Webadresse mit https://.`);
  }
  if (name === undefined) {
    if (kontakt !== undefined) throw new Error("BETREIBER_NAME fehlt. Trage ihn zu BETREIBER_KONTAKT ein.");
    return null;
  }
  return { name, kontakt: kontakt ?? null };
}

/** Zeile für den Start des Servers. Ist `guenstig` derselbe Zugang wie `turny`, ist kein günstiges Modell gesetzt. */
export function modelleNennen(turny: TurnyZugang, guenstig: TurnyZugang): string {
  const hilfe =
    guenstig === turny ? "keines gesetzt, das gute Modell übernimmt" : `${guenstig.modell} über ${guenstig.anbieter}`;
  return `Gutes Modell (Turny): ${turny.modell} über ${turny.anbieter}. Günstiges Modell (Hilfsaufgaben): ${hilfe}.`;
}

function anbieterLesen(umgebung: Partial<Record<string, string>>, variable: Einstellung["anbieterVariable"]): Anbieter | undefined {
  const gewaehlt = leerAlsFehlend(umgebung[variable]);
  if (gewaehlt === undefined) return undefined;
  const geprueft = anbieterSchema.safeParse(gewaehlt);
  if (!geprueft.success) {
    throw new Error(`${variable}=${gewaehlt} ist unbekannt. Möglich sind: ${anbieterSchema.options.join(", ")}.`);
  }
  return geprueft.data;
}

function zugangPruefen(
  umgebung: Partial<Record<string, string>>,
  { anbieterVariable, modellVariable }: Einstellung,
  anbieter: Anbieter,
  modell: string | undefined,
  katalog: Pick<Modellkatalog, "preis">,
): TurnyZugang {
  if (modell === undefined) {
    throw new Error(`${modellVariable} fehlt für ${anbieterVariable}=${anbieter}. Trage die Modell-ID des Anbieters in .env ein.`);
  }
  const variable = SCHLUESSEL_VARIABLE[anbieter];
  const schluessel = leerAlsFehlend(umgebung[variable]);
  // Ohne Schlüssel startet der Server trotzdem (Ticket 70). Die Wahl gilt, sobald der Schlüssel eingerichtet ist.
  if (schluessel === undefined) throw new KeinSchluessel(anbieter, modell, variable);
  if (katalog.preis(anbieter, modell) === undefined) {
    throw new Error(
      `Für ${modell} von ${anbieter} nennt der Modellkatalog keinen Preis. Ohne Preis prüft das Gateway das Kostenlimit nicht. Wähle in ${modellVariable} ein Modell mit Preis von https://models.dev.`,
    );
  }
  return { anbieter, modell, schluessel };
}

/** Schlüssel und Schwelle für Jev als Entscheider (Ticket 20). */
export interface JevEinstellung {
  schluessel: string;
  /** Unter dieser Wahrscheinlichkeit der gewählten Option entscheidet das Lehrmodell. */
  schwelle: number;
}

/**
 * Startwert der Schwelle. Der Hersteller nennt keine festen Werte und rät, vorsichtig zu beginnen (01-architektur.md).
 * 0.7, entschieden vom Nutzer am 13.12.2026: In der Eval traf das Lehrmodell die Art seltener als Jev, bei 0.7 behält
 * Jev mehr Fälle. Einstellen an der Eval, siehe `npm run eval:entscheider`.
 */
const JEV_SCHWELLE_START = 0.7;

/**
 * Jev entscheidet, sobald `TYPESAFE_API_KEY` gesetzt ist, unter `JEV_SCHWELLE` das Lehrmodell. Ohne Schlüssel
 * null: Das Lehrmodell entscheidet allein. Eine Schwelle ausserhalb von 0 bis 1 hält den Start an.
 */
export function jevEinstellung(umgebung: Partial<Record<string, string>>): JevEinstellung | null {
  const schluessel = leerAlsFehlend(umgebung.TYPESAFE_API_KEY);
  if (schluessel === undefined) return null;
  return { schluessel, schwelle: jevSchwelle(umgebung) };
}

/**
 * `JEV_SCHWELLE`, ohne Angabe 0.7. Gilt auch für einen Jev-Schlüssel, den der Administrator erst später auf der Seite
 * "Modelle" einträgt (Ticket 261), darum geprüft beim Start, mit oder ohne Schlüssel.
 */
export function jevSchwelle(umgebung: Partial<Record<string, string>>): number {
  const roh = leerAlsFehlend(umgebung.JEV_SCHWELLE);
  const schwelle = roh === undefined ? JEV_SCHWELLE_START : Number(roh);
  if (!Number.isFinite(schwelle) || schwelle < 0 || schwelle > 1) {
    throw new Error(`JEV_SCHWELLE=${roh ?? ""} ist keine Zahl von 0 bis 1, etwa 0.7.`);
  }
  return schwelle;
}

/**
 * Schlüssel für Cohere aus `COHERE_API_KEY` (Ticket 30). null ohne Schlüssel: Dann bettet turned nichts ein, und die
 * Suche findet nur Wortlaut. Nur für Skripte, der Server liest auch den Schlüssel von der Seite "Modelle" (Ticket 261).
 */
export function cohereSchluessel(umgebung: Partial<Record<string, string>>): string | null {
  return leerAlsFehlend(umgebung.COHERE_API_KEY) ?? null;
}

/** Geheimnisse, die turned beim ersten Start selbst erzeugt, mit dem, was ohne sie nicht mehr lesbar ist. */
const GEHEIMNISSE = {
  BETTER_AUTH_SECRET: "die in der Verwaltung eingetragenen API-Schlüssel",
  SCHLUESSEL_GEHEIMNIS: "die eigenen API-Schlüssel der Personen",
} as const;

/**
 * Lädt `datei` in `umgebung`, ohne die übrigen Werte zu prüfen. Ein Wert aus der Umgebung gilt vor dem aus der Datei.
 * Fehlt eines der `GEHEIMNISSE` in beiden, erzeugt turned ein zufälliges und hängt es an `datei` an, so bleibt es nach
 * einem Neustart gleich (Ticket 70, für `SCHLUESSEL_GEHEIMNIS` Ticket 590). Es liegt also nur in `.env` oder in der
 * Umgebung, nie in der Datenbank: Aus ihm leitet turned den Schlüssel ab, mit dem die API-Schlüssel in der Datenbank
 * verschlüsselt sind.
 * `ENV_DATEI` nennt einen anderen Ort der Datei (Ticket 417): Im Container liegt sie im Volume der Daten, sonst ginge
 * das erzeugte Geheimnis mit dem Container verloren.
 */
export function umgebungLaden(datei = process.env.ENV_DATEI ?? ".env", umgebung: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ausDatei: NodeJS.Dict<string> = existsSync(datei) ? parseEnv(readFileSync(datei, "utf8")) : {};
  for (const [name, wert] of Object.entries(ausDatei)) umgebung[name] ??= wert;
  for (const [name, brauchtEs] of Object.entries(GEHEIMNISSE)) {
    if (leerAlsFehlend(umgebung[name]) !== undefined) continue;
    // Eine leere Zeile in der .env neben compose.yaml verdeckte sonst das Geheimnis im Volume, und jeder Start erzeugte ein neues.
    const gespeichert = leerAlsFehlend(ausDatei[name]);
    if (gespeichert !== undefined) {
      umgebung[name] = gespeichert;
      continue;
    }
    // 32 zufällige Byte, als base64url 43 Zeichen ohne Sonderzeichen, die in .env eine Bedeutung hätten.
    const geheimnis = randomBytes(32).toString("base64url");
    const vorhanden = existsSync(datei) ? readFileSync(datei, "utf8") : "";
    const trenner = vorhanden === "" || vorhanden.endsWith("\n") ? "" : "\n";
    appendFileSync(datei, `${trenner}${name}=${geheimnis}\n`, { mode: 0o600 });
    umgebung[name] = geheimnis;
    console.log(
      `${name} fehlte: neu erzeugt und in ${datei} gespeichert. Sichere diese Datei, ohne das Geheimnis sind ${brauchtEs} nicht mehr lesbar. War vorher eines gesetzt, trag es dort wieder ein.`,
    );
  }
  return umgebung;
}

function leerAlsFehlend(wert: string | undefined): string | undefined {
  return wert === undefined || wert.trim() === "" ? undefined : wert;
}

/** Port der Datenbank für die Entwicklung aus `npm run dev:db` und `npm run dev` (scripts/db/dev-datenbank.ts). */
export const DEV_DATENBANK_PORT = 5433;

/**
 * Adresse der Datenbank für die Entwicklung, wie sie `npm run dev:db` startet (Ticket 70). Gilt nur ausserhalb von
 * production und nur, wenn `DATABASE_URL` fehlt.
 */
export const DEV_DATENBANK_URL = `postgres://postgres:postgres@127.0.0.1:${String(DEV_DATENBANK_PORT)}/postgres`;

/**
 * Prüft die Einstellungen mit zod. Fehlt `DATABASE_URL`, gilt in der Entwicklung die lokale Datenbank. In production,
 * erkennbar an `NODE_ENV=production`, bricht der Start mit einer Meldung ab (Ticket 70).
 */
export function konfigurationPruefen(umgebung: Partial<Record<string, string>>): Konfiguration {
  let datenbank = leerAlsFehlend(umgebung.DATABASE_URL);
  if (datenbank === undefined) {
    if (umgebung.NODE_ENV === "production") {
      throw new Error(
        "DATABASE_URL fehlt. In production ist sie Pflicht: Setze die Adresse der Datenbank als Umgebungsvariable oder trage sie in .env ein.",
      );
    }
    datenbank = DEV_DATENBANK_URL;
  }
  const k = umgebungSchema.parse({ ...umgebung, DATABASE_URL: datenbank });
  return {
    ...k,
    vertrauteUrspruenge: k.VERTRAUTE_URSPRUENGE.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** Liest die Einstellungen aus `.env` und der Umgebung und prüft sie, siehe `umgebungLaden` und `konfigurationPruefen`. */
export function konfigurationLesen(): Konfiguration {
  return konfigurationPruefen(umgebungLaden());
}
