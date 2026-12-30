import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { z } from "zod";
import { anbieterSchema, type Anbieter } from "../shared/schemas";
import { SCHLUESSEL_VARIABLE, STANDARD_MODELL } from "./gateway/anbieter";
import type { Modellkatalog } from "./gateway/katalog";
import type { Betreiber } from "../shared/betreiber";

const umgebungSchema = z.object({
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET braucht mindestens 32 Zeichen"),
  BASE_URL: z.url().default("http://localhost:3000"),
  VERTRAUTE_URSPRUENGE: z.string().default("http://localhost:5173"),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Adresse, auf der der Server Verbindungen annimmt (Ticket 417). Vorgabe: nur dieser Rechner. */
  HOST: z.string().min(1).default("127.0.0.1"),
  /** Ticket 542: Wer diese Instanz betreibt, für das Impressum. Geprüft in `betreiberAus`. */
  BETREIBER_NAME: z.string().optional(),
  BETREIBER_KONTAKT: z.string().optional(),
  /**
   * Geheimnis, mit dem der Server die eigenen API-Schlüssel der Personen verschlüsselt (ADR 0007, Ticket 51). Liegt nie in
   * der Datenbank. Ohne Angabe bieten die Einstellungen den eigenen Schlüssel nicht an. Wer es ändert, macht gespeicherte
   * Schlüssel unlesbar; die Personen müssen sie neu eintragen.
   */
  SCHLUESSEL_GEHEIMNIS: z.string().min(32, "SCHLUESSEL_GEHEIMNIS braucht mindestens 32 Zeichen").optional(),
  /**
   * Ticket 696: das Merkmal, an dem der Server seine Oberfläche erkennt (zugang.ts), wenn er ohne die Desktop-App läuft. In der
   * App erzeugt es der Dienst bei jedem Start, in der Entwicklung `npm run dev`.
   */
  APP_MERKMAL: z.string().min(32, "APP_MERKMAL braucht mindestens 32 Zeichen").optional(),
  /**
   * Ordner für hochgeladene Dateien, die Ablage aus 01-architektur.md ("Objektspeicher"). Relativ zum Arbeitsordner
   * des Servers. Enthält Dokumente der Personen, gehört also nicht ins Repo und muss mit gesichert und gelöscht werden.
   */
  ABLAGE_ORDNER: z.string().min(1).default("daten/ablage"),
  /** Zeitzone, in der die Woche des Wochenlimits Montag 00:00 beginnt. Annahme aus Ticket 05. */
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

/**
 * Anbieter, Modell und Schlüssel aus `.env`, nur für die Skripte, die ein Lehrmodell prüfen. Der Server kennt nur die Schlüssel
 * aus den Einstellungen (Ticket 696). Fehlt etwas, sagt die Meldung, was.
 */
export function turnyZugang(umgebung: Partial<Record<string, string>>, katalog: Pick<Modellkatalog, "preis">): TurnyZugang {
  const gewaehlt = leerAlsFehlend(umgebung.TURNY_ANBIETER) ?? "anthropic";
  const geprueft = anbieterSchema.safeParse(gewaehlt);
  if (!geprueft.success) throw new Error(`TURNY_ANBIETER=${gewaehlt} ist unbekannt. Möglich sind: ${anbieterSchema.options.join(", ")}.`);
  const anbieter = geprueft.data;
  const modell = leerAlsFehlend(umgebung.TURNY_MODELL) ?? (anbieter === "anthropic" ? STANDARD_MODELL.anthropic : undefined);
  if (modell === undefined) throw new Error(`TURNY_MODELL fehlt für TURNY_ANBIETER=${anbieter}. Trage die Modell-ID des Anbieters in .env ein.`);
  const variable = SCHLUESSEL_VARIABLE[anbieter];
  const schluessel = leerAlsFehlend(umgebung[variable]);
  if (schluessel === undefined) throw new Error(`${variable} fehlt in .env, der Schlüssel für ${modell} von ${anbieter}.`);
  if (katalog.preis(anbieter, modell) === undefined) {
    throw new Error(`Für ${modell} von ${anbieter} nennt der Modellkatalog keinen Preis. Wähle in TURNY_MODELL ein Modell mit Preis von https://models.dev.`);
  }
  return { anbieter, modell, schluessel };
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

/**
 * Schlüssel für Cohere aus `COHERE_API_KEY` (Ticket 30). null ohne Schlüssel: Dann bettet turned nichts ein, und die
 * Suche findet nur Wortlaut. Nur für Skripte.
 */
export function cohereSchluessel(umgebung: Partial<Record<string, string>>): string | null {
  return leerAlsFehlend(umgebung.COHERE_API_KEY) ?? null;
}

/** Geheimnisse, die turned beim ersten Start selbst erzeugt, mit dem, was ohne sie nicht mehr lesbar ist. */
const GEHEIMNISSE = {
  BETTER_AUTH_SECRET: "die Verbindungen mit ChatGPT und einer eigenen Adresse",
  SCHLUESSEL_GEHEIMNIS: "die eigenen API-Schlüssel",
} as const;

/**
 * Lädt `datei` in `umgebung`, ohne die übrigen Werte zu prüfen. Ein Wert aus der Umgebung gilt vor dem aus der Datei.
 * Fehlt eines der `GEHEIMNISSE` in beiden, erzeugt turned ein zufälliges und hängt es an `datei` an, so bleibt es nach
 * einem Neustart gleich (Ticket 70, für `SCHLUESSEL_GEHEIMNIS` Ticket 590). Es liegt also nur in `.env` oder in der
 * Umgebung, nie in der Datenbank: Aus ihm leitet turned den Schlüssel ab, mit dem die API-Schlüssel in der Datenbank
 * verschlüsselt sind.
 * `ENV_DATEI` nennt einen anderen Ort der Datei: In der Desktop-App liegt sie im Ordner der Daten.
 */
export function umgebungLaden(datei = process.env.ENV_DATEI ?? ".env", umgebung: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ausDatei: NodeJS.Dict<string> = existsSync(datei) ? parseEnv(readFileSync(datei, "utf8")) : {};
  for (const [name, wert] of Object.entries(ausDatei)) umgebung[name] ??= wert;
  for (const [name, brauchtEs] of Object.entries(GEHEIMNISSE)) {
    if (leerAlsFehlend(umgebung[name]) !== undefined) continue;
    // Eine leere Variable in der Umgebung verdeckte sonst das gespeicherte Geheimnis, und jeder Start erzeugte ein neues.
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
