import {
  APICallError,
  RetryError,
  asSchema,
  isStepCount,
  jsonSchema,
  Output,
  streamText,
  tool,
  ToolChoiceViolationError,
  type LanguageModelUsage,
  type ModelMessage,
  type ProviderMetadata,
  type FilePart,
  type SystemModelMessage,
  type TextPart,
  type ToolChoice,
  type ToolSet,
} from "ai";
import { openai } from "@ai-sdk/openai";
import { asc } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";
import { tokenverbrauch } from "../db/schema";
import { svgBloeckeKuerzen } from "../../shared/svg-diagramm";
import type { Arbeitsschritt, Modellquelle, Modus, ZweckDesAufrufs, Rolle, VerbrauchAnbieter } from "../../shared/schemas";
import { sprachmodell, type ModellZugang } from "./anbieter";
import { chatgptKatalog } from "./chatgpt";
import { CLAUDE_CODE_KATALOG, WEB_SUCHE } from "./claude-code";
import { lokalerKatalog } from "./lokal";
import type { Kostenlimit } from "./kostenlimit";
import { kostenBerechnen, type Grenzen, type Modellkatalog, type Preis } from "./katalog";
import { werkzeugListe, type Werkzeuge } from "./werkzeuge";
import { AnbieterFehler, wortlautVon } from "../fehlergrund";
import {
  behandeln,
  bleibtAmEnde,
  kontextZuLang,
  bilderAbgelehnt,
  protokollZeile,
  REGELN_KOMPAKTIERUNG,
  schnitt,
  type Behandlung,
} from "./kompaktierung";

export { KeinSchluessel } from "./anbieter";
export { kostenlimitAusDatenbank, type Kostenlimit, type Kostenstand, type Wochenkosten } from "./kostenlimit";
export type { Grenzen, Modellkatalog, Preis } from "./katalog";
export { ZEICHEN_PRO_AUFRUF, type SeitenWahl, type Werkzeuge, type Werkzeugergebnis } from "./werkzeuge";

// Modell-Gateway, siehe 01-architektur.md, "Modell-Gateway": Auftrag hinein, geprüfte Antwort heraus.
// Dahinter liegt die API des eingestellten Anbieters mit dem Schlüssel von turned (ADR 0006, Ticket 43).
// Der Rest der App sieht nur `Gateway` und merkt nicht, welcher Anbieter antwortet.

/**
 * Was sich pro Turn ändert, Zeilen 4 bis 6 der Tabelle. Das Gateway hängt es an die aktuelle Nachricht der Person,
 * hinter die Cache-Marke am Ende des Verlaufs. Es gehört nicht in den gespeicherten Verlauf.
 */
export interface Wechselnd {
  /** Zustand der Session: Plan, aktueller Schritt, Zählstand der Fragearten, Fokus, Tiefe, Abfrage-Abstand, Regler. */
  sitzung?: string;
  /** Antwortzeit, Sicherheit, Energie, Gründe beim Überspringen. */
  messwerte?: string;
  /** Aktuelle Mitschrift und ausgewählte andere Mitschriften des Themas. */
  mitschriften?: string;
  /** Eigene Notizen der Person, die sie Turny in der Session zu lesen gibt (Ticket 174). */
  notizen?: string;
}

/**
 * Eine Nachricht im Verlauf. Material eines neuen Schritts und Suchtreffer hängt das Gateway als eigene Nachricht an,
 * statt einen festen Block vor dem Verlauf auszutauschen. Sie gehen in einem Tag als Nachricht der Person ans Modell.
 */
export interface VerlaufsEintrag {
  /**
   * "zusammenfassung": was eine Kompaktierung vom älteren Gespräch übrig liess. "abgelehnt": ein Werkzeugaufruf, den der
   * Code abgelehnt hat, mit Grund. Beide gehen wie Material in einem Tag als Nachricht der Person ans Modell.
   */
  rolle: Rolle | "material" | "suchtreffer" | "zusammenfassung" | "abgelehnt";
  text: string;
  /** Ein Bild, das vor dem Text in derselben Nachricht steht, etwa eine gerenderte Seite. Nur bei Rolle "person". */
  bild?: { png: Uint8Array };
  /** Ticket 278: weitere Bilder derselben Nachricht, nach `bild` und vor dem Text. Nur bei Rolle "person". */
  weitereBilder?: { png: Uint8Array }[];
  /** Eine Tonaufnahme, die vor dem Text in derselben Nachricht steht (Ticket 79). Nur bei Rolle "person". */
  ton?: { daten: Uint8Array; mediaType: string };
  /** Bleibt bei einer Kompaktierung im Wortlaut, etwa eine falsche Antwort oder eine Fehlvorstellung (Ticket 34). */
  wortlaut?: boolean;
}

/**
 * Ein Gespräch, das das Gateway kompaktieren darf (Ticket 34, 01-architektur.md, "Kompaktierung"). Das Gateway
 * speichert nichts: Den kompaktierten Anfang hält der Aufrufer mit `speichern` fest, damit der nächste Turn mit ihm
 * beginnt. Das volle Protokoll bleibt beim Aufrufer.
 */
export interface Kompaktierbar {
  /** Ab so vielen Tokens Eingabe kompaktiert das Gateway, die Einstellung "Gespräch zusammenfassen ab" (Ticket 634). */
  ab: number;
  /** Eingabe-Tokens des letzten Aufrufs in diesem Gespräch, wie der Anbieter sie meldete. null: Das Gateway schätzt. */
  zuletztGemeldet: number | null;
  /** Ab jetzt stehen statt der ersten `ersetzt` Einträge des übergebenen Verlaufs die Einträge `durch`. */
  speichern: (ersetzt: number, durch: VerlaufsEintrag[]) => Promise<void>;
}

/**
 * Ein Auftrag an das Modell. Die Reihenfolge der Anfrage folgt 01-architektur.md, "Was der Code dem Modell mitgibt":
 * Regeln, Rahmen, Verlauf, Wechselndes. Cache-Marken stehen nach Regeln, nach Rahmen und am Ende des Verlaufs.
 */
export interface Auftrag {
  personId: string;
  /** Wofür der Aufruf ist. Steht in `tokenverbrauch`. */
  zweck: ZweckDesAufrufs;
  /** Regeln für alle. Ändert sich fast nie. */
  regeln: string;
  /** Rahmen der Person: Hintergrund, Rahmen des Themas, Lernziele. Ändert sich selten. Leer: kein Block. */
  rahmen: string;
  /** Das Gespräch bis hier, älteste Nachricht zuerst, wächst nur durch Anhängen. Die letzte ist die der Person. */
  verlauf: VerlaufsEintrag[];
  wechselnd?: Wechselnd;
  /**
   * Für `geformt`: die verlangte Form als JSON-Beispiel. Nur ein Modell ohne strukturierte Ausgabe und ohne Werkzeuge
   * bekommt es, am Ende der Regeln. Den übrigen gibt der Anbieter das Schema (Ticket 530).
   */
  form?: string;
  /**
   * Ticket 602: Das Modell soll wenig denken, etwa beim Zeichnen nach festem Raster. Wirkt nur bei Claude Code.
   * "tiefste" (Ticket 798): die tiefste Stufe, die das Modell kennt, bei jedem Zugang, wenn möglich ohne Denken.
   * Claude Code: "low".
   */
  denktiefe?: "niedrig" | "tiefste";
  /** Die Session, für die der Aufruf ist. Steht in `tokenverbrauch`. */
  sessionId?: string;
  /**
   * Führt "Suche" und "Seiten lesen" aus. Nur dann darf das Modell sie aufrufen, sonst sperrt `tool_choice` sie.
   * In der Anfrage stehen beide immer (werkzeuge.ts).
   */
  werkzeuge?: Werkzeuge;
  /**
   * Erreicht die Eingabe `ab` Tokens oder meldet der Anbieter "Kontext zu lang", fasst das Lehrmodell den
   * älteren Verlauf zusammen. Ohne Angabe kompaktiert das Gateway nie.
   */
  kompaktierung?: Kompaktierbar;
  /**
   * Was von einem Eintrag des Verlaufs ans Modell geht, etwa ohne abgewählte Dokumente (Ticket 174). null: nichts.
   * Wirkt erst beim Senden: Kompaktierung und `speichern` arbeiten mit dem vollen `verlauf`.
   */
  auswahl?: (eintrag: VerlaufsEintrag) => VerlaufsEintrag | null;
  /**
   * Ticket 379: Die Person bricht ab. Das Gateway beendet dann den Aufruf beim Anbieter, damit keine weiteren Kosten
   * entstehen. `antworten` gibt den Text bis dahin zurück, `geformt` wirft `Abgebrochen`.
   */
  abbruch?: AbortSignal;
  /**
   * Ticket 708, ADR 0017: Das Modell sucht und liest selbst im Web, über die Werkzeuge seines Anbieters. Nur die Suche nach
   * externer Evidenz setzt es, und nur, wenn `suchtImWeb` ja sagt. Sucht das Modell öfter als `hoechstens`, beendet das
   * Gateway den Aufruf mit `ZuVieleSuchen`. Die Werkzeuge für das Material fehlen dann in der Anfrage.
   */
  websuche?: { hoechstens: number };
}

export interface Gateway {
  /**
   * Lässt das Modell antworten. Jedes Stück Text geht sofort an `beiText`. Gibt den ganzen Text zurück. Jeder
   * Werkzeugaufruf und jedes Stück Reasoning, falls das Modell es liefert, geht an `beiSchritt` (Ticket 77).
   */
  antworten: (
    auftrag: Auftrag,
    beiText: (stueck: string) => Promise<void>,
    beiSchritt?: (schritt: Arbeitsschritt) => Promise<void>,
  ) => Promise<string>;
  /**
   * Lässt das Modell eine Antwort mit fester Form als JSON geben und prüft sie mit `schema`. Wie es die Form
   * verlangt, hängt vom Modellkatalog ab: im strukturierten Modus, sonst über ein Werkzeug mit dem Schema als
   * Eingabe, dessen Argumente die Antwort sind, sonst nur in der Anweisung. JSON in einem Codeblock oder mit Text
   * davor und danach löst es vor der Prüfung heraus. Fällt die Antwort durch, steht sie gekürzt im Server-Log, mit
   * Abbruchgrund und Ausgabe-Tokens, und das Gateway fordert einmal neu an (S11 Nr. 2). Fällt auch die zweite durch:
   * `FormFehler`.
   */
  geformt: <T>(auftrag: Auftrag, schema: z.ZodType<T>) => Promise<T>;
  /**
   * Ob das Modell, das jetzt für die Person gilt, laut Modellkatalog Bilder liest (Ticket 264). Steht keins fest, etwa
   * ohne Schlüssel, `true`: Dann meldet der Aufruf selbst, was fehlt.
   */
  liestBilder: (personId: string) => Promise<boolean>;
  /** Das Modell, das jetzt für die Person gilt, wenn es laut Modellkatalog Ton versteht (Ticket 662). Sonst null. */
  tonModell: (personId: string) => Promise<string | null>;
  /** Der Modellzugang der Person, wenn er selbst im Web suchen kann (Ticket 708, ADR 0017). Sonst null. */
  suchtImWeb: (personId: string) => Promise<Webzugang | null>;
}

/** Die Modellzugänge, über die ein Modell selbst im Web sucht. */
export type Webzugang = Extract<Modus, "claudeCode" | "chatgpt">;

/** Ticket 708: Das Modell wollte öfter im Web suchen, als der Auftrag erlaubt. */
export class ZuVieleSuchen extends Error {
  override name = "ZuVieleSuchen";
}

/** Ticket 379: Die Person hat den Aufruf abgebrochen. Kein Fehler, nur das Ende ohne Ergebnis. */
export class Abgebrochen extends Error {
  override name = "Abgebrochen";
  /** Was Turny bis zum Abbruch geschrieben hatte, mit den Tags, die die Person nicht sieht. */
  readonly text: string;
  constructor(text = "") {
    super("Von der Person abgebrochen");
    this.text = text;
  }
}

/** Auch die zweite Antwort hatte nicht die verlangte Form. */
export class FormFehler extends Error {
  override name = "FormFehler";
}

/** Die Person hat ihr Kostenlimit der Woche erreicht. Kein Aufruf ging an den Anbieter. */
export class KostenlimitErreicht extends Error {
  override name = "KostenlimitErreicht";
  /** Beginn der nächsten Woche. Ab dann antwortet Turny wieder. */
  readonly bis: Date;
  constructor(bis: Date) {
    super(`Kostenlimit der Woche erreicht, Turny pausiert bis ${bis.toISOString()}`);
    this.bis = bis;
  }
}

/** Im Auftrag ist ein Ton, das Modell versteht laut Modellkatalog keinen. Kein Aufruf ging an den Anbieter (Ticket 79). */
export class KeinAudio extends Error {
  override name = "KeinAudio";
}

/**
 * Der Auftrag fragt nach einem Bild, das Modell liest laut Modellkatalog keine. Kein Aufruf ging an den Anbieter
 * (Ticket 264). Im Gespräch wirft das Gateway das nicht: Dort ersetzt `OHNE_BILD` ein früheres Bild.
 */
export class KeineBilder extends Error {
  override name = "KeineBilder";
}

/**
 * Der Anbieter lehnt die Anfrage wegen ihrer Bilder ab, etwa zu viele oder zu grosse (Ticket 278). turned setzt selbst
 * keine Obergrenze, darum erfährt die Person den Grund erst hier.
 */
export class BilderAbgelehnt extends Error {
  override name = "BilderAbgelehnt";
}

/** Ticket 333: Fehler, die der Anbieter im Stream meldet. `mitAnbieterfehler` macht daraus einen `AnbieterFehler`. */
const vomAnbieter = new WeakSet<Error>();

/** Was ein Modell ohne Bilder an der Stelle eines früheren Bildes liest, etwa nach einem Wechsel des Modells. */
const OHNE_BILD = "[Hier steht ein Bild der Person. Du kannst es nicht sehen.]";

/**
 * Der Verbrauch eines Aufrufs. `eingabeTokens` enthält die gelesenen und geschriebenen Cache-Tokens.
 * `null` heisst: Der Anbieter meldet den Wert nicht. `kostenDollar` rechnet das Gateway aus den Tokens und dem Preis.
 */
export interface Verbrauch {
  /** Bei alten Zeilen auch "typesafe" für Jev, bis Ticket 693. Ticket 203 "deepgram" für die Umschrift. */
  anbieter: VerbrauchAnbieter;
  modell: string;
  zweck: ZweckDesAufrufs;
  /** null: Der Aufruf war ausserhalb einer Session. */
  sessionId: string | null;
  eingabeTokens: number | null;
  cacheGelesenTokens: number | null;
  cacheGeschriebenTokens: number | null;
  ausgabeTokens: number | null;
  /** Dauer der Tonaufnahme in Sekunden, nur bei Deepgram (Ticket 203). Fehlt oder null bei allen übrigen Aufrufen. */
  tonSekunden?: number | null;
  /** null: Der Modellkatalog nennt keinen Preis, der Aufruf lief über Claude Code (Ticket 466) oder ChatGPT (Ticket 584) oder eine eigene Adresse (Ticket 634), oder Jev meldet keine Tokens (Ticket 133). */
  kostenDollar: number | null;
  /** Wer den Aufruf bezahlt, ADR 0007. "turned" steht nur in Zeilen bis 0.7.0 (Ticket 696). */
  modus: Modus;
  zeitpunkt: Date;
}

/** Was mit dem Verbrauch jedes Aufrufs geschieht. Der Server schreibt ihn mit `verbrauchInDatenbank` fest. */
export type Verbrauchsprotokoll = (
  personId: string,
  verbrauch: Verbrauch,
  /** Kosten in Dollar, wie der Anbieter sie meldet. Nur OpenRouter meldet sie. */
  gemeldeteKosten: number | null,
) => Promise<void>;

export type GatewayEinstellungen = ModellZugang & {
  /**
   * Wer zahlt, ADR 0007, Ticket 51. Ohne Angabe "eigenerSchluessel": Das Gateway prüft das Wochenlimit der Person, und ein
   * Modell ohne Preis im Katalog antwortet mit leeren Kosten.
   * "claudeCode" (Ticket 466): kein Kostenlimit, Kosten immer leer, Fähigkeiten aus `CLAUDE_CODE_KATALOG`.
   * "chatgpt" (Ticket 584) und "lokal" (Ticket 634): ebenso, Fähigkeiten aus dem Selbsttest.
   */
  modus?: Modus;
  /**
   * Woher Preis, Fähigkeiten und Grenzen des Modells kommen. Das Gateway fragt bei jedem Aufruf, so gilt ein neuer Katalog
   * ohne Neustart.
   */
  katalog: Pick<Modellkatalog, "preis" | "strukturiert" | "werkzeuge" | "grenzen" | "ton" | "bilder" | "tiefsteDenkstufe">;
  protokoll: Verbrauchsprotokoll;
  kostenlimit: Kostenlimit;
  /** Die Uhr. Bestimmt die Woche des Kostenlimits und den Zeitpunkt in `tokenverbrauch`. Tests stellen sie. */
  jetzt?: () => Date;
  /** Das Server-Log. Hier steht die Rohantwort, wenn die verlangte Form scheitert. Ohne Angabe `console.warn`. */
  melden?: (text: string) => void;
};

/**
 * Abstand zum Kontextfenster, weil Anbieter die Eingabe anders zählen als `eingabeSchaetzen`: mindestens
 * `ABSTAND_TOKENS`, bei grosser Eingabe `ABSTAND_ANTEIL` davon. Werte von `clampMaxTokensToContext` in pi
 * (github.com/badlogic/pi-mono, packages/ai/src/api/simple-options.ts): OpenRouter zählte Text bis 12 % höher
 * als der Anbieter und lehnt Eingabe plus Ausgabegrenze über dem Kontextfenster ab.
 */
const ABSTAND_TOKENS = 4096;
const ABSTAND_ANTEIL = 0.15;

/** Zeichen pro Token in der Schätzung der Eingabe, wie früher in pi. */
const ZEICHEN_PRO_TOKEN = 4;

/**
 * So viele Tokens zählt die Schätzung für ein Bild oder eine Datei, gleich welcher Grösse: die Obergrenze für ein Bild
 * bei Claude ab 4.7 (platform.claude.com/docs/en/build-with-claude/vision, abgerufen am 11.12.2026). Ein grösseres
 * Bild verkleinert der Anbieter vorher. Für kleinere Bilder und bei anderen Anbietern überschätzt das die Eingabe; die
 * Ausgabegrenze sinkt dann etwas früher als nötig.
 */
const BILD_TOKENS = 4784;

/**
 * Das Schema als JSON-Schema, wie das Modell es erfüllen soll: die Seite vor einer Umwandlung mit `transform`, so wie
 * das AI SDK es dem Anbieter schickt. Die Seite danach kennt JSON-Schema nicht, `z.toJSONSchema` bricht dort ab
 * (Ticket 458, Schema des Entscheiders).
 */
function schemaFuersModell(schema: z.ZodType): unknown {
  return z.toJSONSchema(schema, { io: "input" });
}

/** Ob im JSON-Schema auf irgendeiner Ebene ein Feld freiwillig ist, also unter `required` fehlt. */
function hatFreiwilliges(schema: unknown): boolean {
  if (typeof schema !== "object" || schema === null) return false;
  const { properties, required } = schema as { properties?: unknown; required?: unknown };
  if (typeof properties === "object" && properties !== null) {
    const pflicht: unknown[] = Array.isArray(required) ? required : [];
    if (Object.keys(properties).some((feld) => !pflicht.includes(feld))) return true;
  }
  return Object.values(schema).some(hatFreiwilliges);
}

/**
 * Grob geschätzte Tokens der Eingabe: Zeichen geteilt durch `ZEICHEN_PRO_TOKEN`, dazu `BILD_TOKENS` je Bild oder
 * Datei. Werkzeugaufrufe und ihre Ergebnisse zählen als JSON, das Schema der verlangten Form ebenso.
 */
function eingabeSchaetzen(system: SystemModelMessage[], messages: ModelMessage[], schema?: z.ZodType): number {
  let zeichen = 0;
  let dateien = 0;
  for (const m of [...system, ...messages]) {
    if (typeof m.content === "string") {
      zeichen += m.content.length;
      continue;
    }
    for (const teil of m.content) {
      if (teil.type === "text" || teil.type === "reasoning") zeichen += teil.text.length;
      else if (teil.type === "image" || teil.type === "file") dateien++;
      else zeichen += JSON.stringify(teil).length;
    }
  }
  if (schema) zeichen += JSON.stringify(schemaFuersModell(schema)).length;
  return Math.ceil(zeichen / ZEICHEN_PRO_TOKEN) + dateien * BILD_TOKENS;
}

/**
 * Die Ausgabegrenze für einen Aufruf: die des Modells, so weit sie mit der Eingabe und dem Abstand ins
 * Kontextfenster passt. Passt die Eingabe selbst kaum hinein, bleibt 1; dann lehnt der Anbieter den Aufruf ab
 * oder das Modell bricht mit Abbruchgrund length ab.
 */
function ausgabegrenze({ ausgabe, kontext }: Grenzen, eingabe: number): number {
  const abstand = Math.max(ABSTAND_TOKENS, Math.ceil(eingabe * ABSTAND_ANTEIL));
  return Math.min(ausgabe, Math.max(1, kontext - eingabe - abstand));
}

/**
 * So viele Zeichen einer Rohantwort schreibt das Gateway höchstens ins Server-Log. Genug für den Anfang eines Plans,
 * und eine Antwort mit viel Text vor dem JSON füllt das Log nicht.
 */
const ROH_HOECHSTENS = 2000;

function gekuerzt(text: string): string {
  if (text.length <= ROH_HOECHSTENS) return text;
  return `${text.slice(0, ROH_HOECHSTENS)} [gekürzt, ganze Antwort ${String(text.length)} Zeichen]`;
}

/**
 * Das Werkzeug, über das ein Modell ohne strukturierten Modus die verlangte Form abgibt. Name und Beschreibung
 * sind Teil des Prompts.
 */
const FORM_WERKZEUG = "antwort_abgeben";
const FORM_WERKZEUG_BESCHREIBUNG =
  "Gib hier deine Antwort ab. Die Argumente sind deine ganze Antwort, nach dem Schema der Eingabe. " +
  "Der Code liest nur diesen Aufruf.";

/** Verlangt die Form auf dem Weg "text", danach folgt `Auftrag.form`. */
const FORM_ANWEISUNG = "Der Code liest deine Antwort als JSON. Antworte nur mit JSON ohne Codeblock, in dieser Form:";

/**
 * Wie das Gateway die verlangte Form beim Anbieter verlangt: im strukturierten Modus, über das Werkzeug
 * `FORM_WERKZEUG` oder nur in der Anweisung.
 */
type Formweg = "strukturiert" | "werkzeug" | "text";

/** Was ein Aufruf an die API ergab. */
interface Runde {
  /** Der Text aller Runden. */
  text: string;
  /** Der Aufruf von `FORM_WERKZEUG`, falls das Modell ihn gemacht hat. */
  formAufruf?: { id: string; input: unknown };
  /** Warum die letzte Runde endete, so wie das AI SDK und der Anbieter es nennen. */
  /** Ticket 379: Die Person hat abgebrochen, `text` ist, was bis dahin kam. */
  abgebrochen?: true;
  abbruchgrund: string;
  abbruchgrundRoh: string | undefined;
  /** Ausgabe-Tokens aller Runden, davon fürs Denken. `null`: Der Anbieter meldet sie nicht. */
  ausgabeTokens: number | null;
  reasoningTokens: number | null;
}

/** Abbruchgrund und Ausgabe-Tokens einer Runde für das Server-Log. */
function abbruchText({ abbruchgrund, abbruchgrundRoh, ausgabeTokens, reasoningTokens }: Runde): string {
  const roh = abbruchgrundRoh === undefined || abbruchgrundRoh === abbruchgrund ? "" : ` (Anbieter: ${abbruchgrundRoh})`;
  const tokens = ausgabeTokens === null ? "unbekannt" : String(ausgabeTokens);
  const denken = reasoningTokens === null ? "" : `, davon Reasoning ${String(reasoningTokens)}`;
  return `Abbruchgrund ${abbruchgrund}${roh}, Ausgabe-Tokens ${tokens}${denken}`;
}

/** Summe gemeldeter Tokens. Meldet keine Runde etwas, bleibt sie `null`. */
function plus(summe: number | null, wert: number | undefined): number | null {
  return wert === undefined ? summe : (summe ?? 0) + wert;
}

/**
 * Höchstens so viele Runden mit Werkzeugen pro Auftrag. Ruft das Modell auch in der letzten noch Werkzeuge, folgt
 * eine Runde ohne Werkzeuge: Turny antwortet mit dem, was gelesen ist, statt abzubrechen (Ticket 460).
 */
const MAX_RUNDEN = 4;

/** Der Verbrauch einer Person, ältester Aufruf zuerst. Grundlage für Kostenlimit und Verbrauch im Profil. */
export function verbrauchLesen(db: Datenbank, personId: string): Promise<Verbrauch[]> {
  return alsPerson(db, personId, (tx) =>
    tx
      .select({
        anbieter: tokenverbrauch.anbieter,
        modell: tokenverbrauch.modell,
        zweck: tokenverbrauch.zweck,
        sessionId: tokenverbrauch.sessionId,
        eingabeTokens: tokenverbrauch.eingabeTokens,
        cacheGelesenTokens: tokenverbrauch.cacheGelesenTokens,
        cacheGeschriebenTokens: tokenverbrauch.cacheGeschriebenTokens,
        ausgabeTokens: tokenverbrauch.ausgabeTokens,
        tonSekunden: tokenverbrauch.tonSekunden,
        kostenDollar: tokenverbrauch.kostenDollar,
        modus: tokenverbrauch.modus,
        zeitpunkt: tokenverbrauch.zeitpunkt,
      })
      .from(tokenverbrauch)
      .orderBy(asc(tokenverbrauch.zeitpunkt)),
  );
}

/** Schreibt den Verbrauch jedes Aufrufs in `tokenverbrauch`, im Namen der Person. */
export function verbrauchInDatenbank(db: Datenbank): Verbrauchsprotokoll {
  return async (personId, verbrauch) => {
    await alsPerson(db, personId, (tx) => tx.insert(tokenverbrauch).values({ personId, ...verbrauch }));
  };
}

/** Kosten, die OpenRouter in den Metadaten meldet. Andere Anbieter melden keine. */
const openRouterKostenSchema = z.object({ openrouter: z.object({ usage: z.object({ cost: z.number() }) }) });

function gemeldeteKosten(metadaten: ProviderMetadata | undefined): number | null {
  const geprueft = openRouterKostenSchema.safeParse(metadaten);
  return geprueft.success ? geprueft.data.openrouter.usage.cost : null;
}

function verbrauchAus(
  auftrag: Auftrag,
  anbieter: Modellquelle,
  modell: string,
  usage: LanguageModelUsage,
  preis: Preis | undefined,
  modus: Modus,
  zeitpunkt: Date,
): Verbrauch {
  const tokens = {
    eingabeTokens: usage.inputTokens ?? null,
    cacheGelesenTokens: usage.inputTokenDetails.cacheReadTokens ?? null,
    cacheGeschriebenTokens: usage.inputTokenDetails.cacheWriteTokens ?? null,
    ausgabeTokens: usage.outputTokens ?? null,
  };
  return {
    anbieter,
    modell,
    zweck: auftrag.zweck,
    sessionId: auftrag.sessionId ?? null,
    ...tokens,
    kostenDollar: preis ? kostenBerechnen(tokens, preis, mitTon(auftrag)) : null,
    modus,
    zeitpunkt,
  };
}

/** Ob im Verlauf des Auftrags ein Ton ist. */
function mitTon(auftrag: Auftrag): boolean {
  return auftrag.verlauf.some((e) => e.ton !== undefined);
}

export function gatewayErstellen({
  protokoll,
  katalog: modellkatalog,
  kostenlimit,
  modus = "eigenerSchluessel",
  jetzt = () => new Date(),
  melden = (text) => {
    console.warn(text);
  },
  ...zugang
}: GatewayEinstellungen): Gateway {
  const modell = sprachmodell(zugang);
  const katalog = modus === "claudeCode" ? CLAUDE_CODE_KATALOG : zugang.chatgpt ? chatgptKatalog(zugang.chatgpt.faehigkeiten) : zugang.lokal ? lokalerKatalog(zugang.lokal.faehigkeiten) : modellkatalog;
  /** Der Name für Protokoll, Verbrauch und Fehler. */
  const anbieter: Modellquelle = zugang.lokal ? "lokal" : zugang.anbieter;
  const bilder = () => katalog.bilder(zugang.anbieter, zugang.modell);

  /**
   * Ruft die API, bis das Modell ohne Werkzeugaufruf endet, nach `MAX_RUNDEN` Runden mit Werkzeugen ohne sie.
   * Erlaubt sind nur "Suche" und "Seiten lesen" (ADR 0002, S11 Nr. 1). Beide stehen in jeder Anfrage. Hat der Auftrag keine `werkzeuge`, sperrt
   * `tool_choice: "none"` sie, und einen Aufruf trotzdem beantwortet der Code mit einem Fehler. Jeden Aufruf eines
   * anderen Werkzeugs beantwortet das AI SDK mit einem Fehler, ohne etwas auszuführen, und das Modell antwortet in
   * der nächsten Runde ohne Werkzeug. Gibt den Text aller Runden zurück, mit Abbruchgrund und Ausgabe-Tokens.
   *
   * Im Modus "eigenerSchluessel" prüft es vorher das Wochenlimit der Person. Ist es erreicht, wirft es `KostenlimitErreicht`, ohne
   * den Anbieter zu rufen. Die Runden eines Aufrufs prüft es nicht einzeln: Ein Aufruf darf das Limit überschreiten.
   * Ohne Preis im Modellkatalog bleiben die Kosten leer (Ticket 51).
   *
   * Mit `form` verlangt es JSON nach dem Schema über die API: im Modus für strukturierte Ausgabe des Anbieters oder
   * über das Werkzeug `FORM_WERKZEUG`, dann ohne `werkzeuge` in einer einzigen Runde. Mit `werkzeuge` darf das Modell
   * vorher Suche und Seiten lesen aufrufen, die Runden enden mit dem Aufruf von `FORM_WERKZEUG` (Ticket 55), auch bei
   * Modellen mit strukturierter Ausgabe (Ticket 330). Prüfen muss der Aufrufer die Antwort trotzdem:
   * Nicht jeder Anbieter hält das Schema sicher ein.
   */
  async function aufrufen(
    auftrag: Auftrag,
    messages: ModelMessage[],
    beiText: (stueck: string) => Promise<void>,
    form?: { weg: Formweg; schema: z.ZodType },
    beiSchritt: (schritt: Arbeitsschritt) => Promise<void> = () => Promise.resolve(),
  ): Promise<Runde> {
    if (modus === "eigenerSchluessel") {
      const stand = await kostenlimit.pruefen(auftrag.personId, jetzt());
      if (stand.erreicht) throw new KostenlimitErreicht(stand.bis);
    }
    if (mitTon(auftrag) && !katalog.ton(zugang.anbieter, zugang.modell)) {
      throw new KeinAudio(`${zugang.modell} von ${anbieter} versteht laut Modellkatalog keinen Ton`);
    }
    if (auftrag.zweck === "bildbeschreibung" && !bilder()) {
      throw new KeineBilder(`${zugang.modell} von ${anbieter} liest laut Modellkatalog keine Bilder`);
    }
    const preis = katalog.preis(zugang.anbieter, zugang.modell);
    const instructions = systemNachrichten(auftrag);
    // Beendet den Aufruf beim Anbieter, sobald das Modell zu oft sucht.
    const halt = auftrag.websuche ? new AbortController() : null;
    const signale = [auftrag.abbruch, halt?.signal].filter((s) => s !== undefined);
    const eingabe = eingabeSchaetzen(instructions, messages, form && form.weg !== "text" ? form.schema : undefined);
    const stufe = auftrag.denktiefe === "tiefste" ? katalog.tiefsteDenkstufe?.(zugang.anbieter, zugang.modell) : undefined;
    const ergebnis = streamText({
      model: modell,
      // Ticket 634: Das Kontextfenster eines lokalen Modells kennt nur sein Server, er begrenzt die Ausgabe selbst.
      ...(zugang.lokal ? {} : { maxOutputTokens: ausgabegrenze(katalog.grenzen(zugang.anbieter, zugang.modell), eingabe) }),
      instructions,
      messages,
      stopWhen: isStepCount(form?.weg === "werkzeug" && !auftrag.werkzeuge ? 1 : MAX_RUNDEN + 1),
      prepareStep: ({ stepNumber }) => (stepNumber === MAX_RUNDEN ? letzteRunde(form) : undefined),
      ...(form?.weg === "strukturiert" ? { output: Output.object({ schema: form.schema }) } : {}),
      ...(signale.length > 0 ? { abortSignal: AbortSignal.any(signale) } : {}),
      // "none" heisst im AI SDK: die tiefste Stufe, die das Modell kennt. Das Paket von OpenRouter liest sie nicht.
      ...(auftrag.denktiefe === "tiefste" ? { reasoning: "none" as const } : {}),
      ...(auftrag.denktiefe || auftrag.websuche
        ? {
            providerOptions: {
              "claude-code": { ...(auftrag.denktiefe ? { denktiefe: "niedrig" } : {}), ...(auftrag.websuche ? { imWeb: true } : {}) },
              ...(stufe ? { openrouter: { reasoning: { effort: stufe } } } : {}),
            },
          }
        : {}),
      ...(auftrag.websuche ? werkzeugeFuersWeb(modus, form) : werkzeugeDerAnfrage(auftrag.werkzeuge, form, beiSchritt)),
    });
    let text = "";
    let formAufruf: Runde["formAufruf"];
    let letzterGrund = "";
    let letzterGrundRoh: string | undefined;
    let grundOhneWerkzeug: string | undefined;
    let ausgabeTokens: number | null = null;
    let reasoningTokens: number | null = null;
    let suchen = 0;
    try {
    for await (const teil of ergebnis.stream) {
      if (teil.type === "abort") break;
      if (auftrag.websuche && istWebsuche(teil) && ++suchen > auftrag.websuche.hoechstens) {
        halt?.abort();
        throw new ZuVieleSuchen(`${zugang.modell} von ${anbieter} suchte öfter als ${String(auftrag.websuche.hoechstens)} Mal im Web`);
      }
      if (teil.type === "text-delta") {
        text += teil.text;
        await beiText(teil.text);
      } else if (teil.type === "reasoning-delta") {
        if (teil.text !== "") await beiSchritt({ art: "reasoning", text: teil.text });
      } else if (teil.type === "tool-call" && teil.toolName === FORM_WERKZEUG && form?.weg === "werkzeug") {
        formAufruf = { id: teil.toolCallId, input: teil.input };
      } else if (teil.type === "finish-step") {
        letzterGrund = grundOhneWerkzeug ?? teil.finishReason;
        letzterGrundRoh = teil.rawFinishReason;
        ausgabeTokens = plus(ausgabeTokens, teil.usage.outputTokens);
        reasoningTokens = plus(reasoningTokens, teil.usage.outputTokenDetails.reasoningTokens);
        await protokoll(
          auftrag.personId,
          verbrauchAus(auftrag, anbieter, teil.response.modelId, teil.usage, preis, modus, jetzt()),
          gemeldeteKosten(teil.providerMetadata),
        );
      } else if (teil.type === "error" && form?.weg === "werkzeug" && ToolChoiceViolationError.isInstance(teil.error)) {
        // Das Modell hat das erzwungene Werkzeug nicht aufgerufen. Für `geformt` ist das ein Versuch ohne Form.
        // Das AI SDK meldet danach "error" als Abbruchgrund; ins Log gehört der Grund des Modells.
        grundOhneWerkzeug = teil.error.finishReason;
      } else if (teil.type === "error") {
        // Ticket 333: Ein Objekt aus dem Stream behält seinen Wortlaut, etwa "content safety screening is temporarily unavailable".
        const fehler = teil.error instanceof Error ? teil.error : new Error(wortlautVon(teil.error), { cause: teil.error });
        vomAnbieter.add(fehler);
        throw fehler;
      }
    }
    } catch (fehler) {
      // Ein Abbruch der Person ist kein Fehler des Anbieters, auch wenn der Strom ihn als solchen meldet.
      if (!auftrag.abbruch?.aborted) throw fehler;
    }
    if (auftrag.abbruch?.aborted) return { text, abbruchgrund: "abgebrochen", abbruchgrundRoh: undefined, ausgabeTokens, reasoningTokens, abgebrochen: true };
    return {
      text,
      ...(formAufruf ? { formAufruf } : {}),
      abbruchgrund: letzterGrund,
      abbruchgrundRoh: letzterGrundRoh,
      ausgabeTokens,
      reasoningTokens,
    };
  }

  /**
   * Kompaktiert den Verlauf des Auftrags: Was vor dem Schnitt steht, ersetzt das Gateway durch Verweise, Einträge im
   * Wortlaut und eine Zusammenfassung des Lehrmodells an der Stelle des ersten zusammengefassten Eintrags. So bleibt ein
   * unveränderter Anfang des Verlaufs, etwa das Material, vorn und im Cache. Hält das Ergebnis mit `speichern` fest.
   */
  async function kompaktieren(auftrag: Auftrag, k: Kompaktierbar): Promise<Auftrag> {
    const bisher = angewandt.get(k);
    const verlauf = bisher ? [...bisher.durch, ...auftrag.verlauf.slice(bisher.ersetzt)] : auftrag.verlauf;
    const ab = schnitt(verlauf, { zeichenProToken: ZEICHEN_PRO_TOKEN, bildTokens: BILD_TOKENS, bleibtTokens: bleibtAmEnde(k.ab) });
    if (ab === 0) return auftrag;
    const alt: Behandlung[] = verlauf.slice(0, ab).map((e) => behandeln(e, auftrag.werkzeuge !== undefined));
    const durch: VerlaufsEintrag[] = [];
    let zusammenfassung: VerlaufsEintrag | undefined;
    if (alt.some((b) => b.art === "zusammenfassen")) {
      const text = alt.map(protokollZeile).join("\n\n");
      const runde = await aufrufen(
        {
          personId: auftrag.personId,
          ...(auftrag.sessionId === undefined ? {} : { sessionId: auftrag.sessionId }),
          zweck: "kompaktierung",
          regeln: REGELN_KOMPAKTIERUNG,
          rahmen: "",
          verlauf: [{ rolle: "person", text: `Protokoll des älteren Teils:\n\n${text}` }],
        },
        [{ role: "user", content: `Protokoll des älteren Teils:\n\n${text}` }],
        () => Promise.resolve(),
      );
      zusammenfassung = { rolle: "zusammenfassung", text: runde.text.trim() };
    }
    for (const b of alt) {
      if (b.art !== "zusammenfassen") durch.push(ohneBild(b.eintrag));
      else if (zusammenfassung) {
        durch.push(zusammenfassung);
        zusammenfassung = undefined;
      }
    }
    // Die Einträge des Aufrufers, die ersetzt sind: Eine frühere Kompaktierung in diesem Auftrag zählt mit.
    const neu =
      bisher === undefined
        ? { ersetzt: ab, durch }
        : ab <= bisher.durch.length
          ? { ersetzt: bisher.ersetzt, durch: [...durch, ...bisher.durch.slice(ab)] }
          : { ersetzt: bisher.ersetzt + ab - bisher.durch.length, durch };
    await k.speichern(neu.ersetzt, neu.durch);
    angewandt.set(k, neu);
    return { ...auftrag, verlauf: [...durch, ...verlauf.slice(ab)] };
  }

  /**
   * Führt `lauf` mit dem Auftrag aus, kompaktiert vorher ab `Kompaktierbar.ab` Tokens und nach der Meldung "Kontext zu
   * lang" einmal, mit neuem Versuch. Hat das Modell schon Text gezeigt, versucht es nicht neu: Die Person sähe ihn
   * doppelt. Ohne `kompaktierung` im Auftrag ruft es nur `lauf`.
   */
  async function mitKompaktierung<R>(auftrag: Auftrag, lauf: (a: Auftrag) => Promise<R>, gezeigt: () => boolean): Promise<R> {
    const k = auftrag.kompaktierung;
    if (!k) return lauf(auftrag);
    const bisher = angewandt.get(k);
    let a: Auftrag = bisher ? { ...auftrag, verlauf: [...bisher.durch, ...auftrag.verlauf.slice(bisher.ersetzt)] } : auftrag;
    // Nach einer Kompaktierung ist die gemeldete Zahl veraltet, dann gilt die Schätzung.
    const stand = (bisher ? null : k.zuletztGemeldet) ?? eingabeSchaetzen(systemNachrichten(a), nachrichten(a, bilder()));
    if (stand >= k.ab) a = await kompaktieren(auftrag, k);
    try {
      return await lauf(a);
    } catch (fehler) {
      if (!kontextZuLang(fehler) || gezeigt()) throw fehler;
      melden(`Kontext zu lang laut ${anbieter} ${zugang.modell}, Zweck ${auftrag.zweck}: kompaktiere und versuche einmal neu`);
      return lauf(await kompaktieren(auftrag, k));
    }
  }

  /** Ticket 278: Scheitert ein Aufruf mit Bildern an den Bildern, wirft das Gateway `BilderAbgelehnt` statt des Rohfehlers. */
  async function mitBildfehler<R>(auftrag: Auftrag, lauf: () => Promise<R>): Promise<R> {
    try {
      return await lauf();
    } catch (fehler) {
      const mitBild = bilder() && auftrag.verlauf.some((n) => n.bild ?? n.weitereBilder?.length);
      if (!mitBild || !bilderAbgelehnt(fehler)) throw fehler;
      throw new BilderAbgelehnt(`${anbieter} ${zugang.modell} lehnt die Bilder ab: ${fehler instanceof Error ? fehler.message : String(fehler)}`, { cause: fehler });
    }
  }

  /**
   * Ticket 333: Ein Fehler des Anbieters kommt als `AnbieterFehler` mit Anbieter, Modell, HTTP-Status und Meldung heraus.
   * Innen bleibt der Rohfehler, damit Kompaktierung und Bildfehler ihn erkennen. Fehler von turned bleiben, wie sie sind.
   */
  async function mitAnbieterfehler<R>(lauf: () => Promise<R>): Promise<R> {
    try {
      return await lauf();
    } catch (fehler) {
      const roh = RetryError.isInstance(fehler) ? fehler.lastError : fehler;
      // Ticket 584: Das Abmelden von ChatGPT bricht laufende Aufrufe mit diesem Fehler ab, das AI SDK verpackt ihn.
      if (roh instanceof Error && roh.cause instanceof AnbieterFehler) throw roh.cause;
      const vomAnbieterGemeldet = APICallError.isInstance(roh) || (fehler instanceof Error && vomAnbieter.has(fehler));
      if (!vomAnbieterGemeldet) throw fehler;
      const status = APICallError.isInstance(roh) ? roh.statusCode : undefined;
      throw new AnbieterFehler(anbieter, zugang.modell, status, wortlautVon(roh), { cause: fehler });
    }
  }

  return {
    antworten: async (auftrag, beiText, beiSchritt) => {
      let gezeigt = false;
      const weiter = async (stueck: string) => {
        gezeigt = true;
        await beiText(stueck);
      };
      return mitAnbieterfehler(() =>
        mitBildfehler(auftrag, () =>
          mitKompaktierung(
            auftrag,
            async (a) => (await aufrufen({ ...a, ...(auftrag.abbruch ? { abbruch: auftrag.abbruch } : {}) }, nachrichten(a, bilder()), weiter, undefined, beiSchritt)).text,
            () => gezeigt,
          ),
        ),
      );
    },

    geformt: <T>(auftrag: Auftrag, schema: z.ZodType<T>): Promise<T> =>
      mitAnbieterfehler(() => mitBildfehler(auftrag, () => mitKompaktierung(auftrag, (a) => geformtOhneKompaktierung(auftrag.abbruch ? { ...a, abbruch: auftrag.abbruch } : a, schema), () => false))),

    liestBilder: () => Promise.resolve(bilder()),
    tonModell: () => Promise.resolve(katalog.ton(zugang.anbieter, zugang.modell) ? zugang.modell : null),
    suchtImWeb: () => Promise.resolve(modus === "claudeCode" || modus === "chatgpt" ? modus : null),
  };

  async function geformtOhneKompaktierung<T>(auftrag: Auftrag, schema: z.ZodType<T>): Promise<T> {
    const messages = nachrichten(auftrag, bilder());
    // Ticket 330: Mit `werkzeuge` im Auftrag geht die Form über das Werkzeug, auch wenn das Modell strukturierte Ausgabe
    // kann. Im strukturierten Modus schrieb ein Modell sofort JSON und las keine Seite, der Vorschlag kam leer zurück.
    const kannWerkzeuge = katalog.werkzeuge(zugang.anbieter, zugang.modell);
    // Ticket 747: Im strikten Modus lehnt OpenAI ein Schema mit freiwilligen Felden ab (HTTP 400), etwa das des Plans.
    // OpenRouter reicht die Anfrage ebenso strikt weiter. Die Form geht dann über das Werkzeug.
    const strikt = !zugang.lokal && (zugang.anbieter === "openai" || zugang.anbieter === "openrouter");
    const weg: Formweg =
      kannWerkzeuge && (auftrag.werkzeuge || (strikt && hatFreiwilliges(schemaFuersModell(schema))))
        ? "werkzeug"
        : katalog.strukturiert(zugang.anbieter, zugang.modell)
          ? "strukturiert"
          : kannWerkzeuge
            ? "werkzeug"
            : "text";
    const mitForm = weg === "text" && auftrag.form !== undefined ? { ...auftrag, regeln: `${auftrag.regeln}\n\n${FORM_ANWEISUNG}\n${auftrag.form}` } : auftrag;
    // Der zweite Versuch berichtigt nur die Form, er sucht nicht noch einmal im Web.
    const ohneWeb = { ...mitForm };
    delete ohneWeb.websuche;
    let fehler = "";
    for (let versuch = 1; versuch <= 2; versuch++) {
      const runde = await aufrufen(versuch === 1 ? mitForm : ohneWeb, messages, () => Promise.resolve(), { weg, schema });
      if (runde.abgebrochen) throw new Abgebrochen(runde.text);
      const { formAufruf } = runde;
      // Die Argumente des Werkzeugs gehen durch dieselbe Prüfung wie Text. Kam kein Aufruf, zählt der Text.
      const text = formAufruf ? argumenteAlsText(formAufruf.input) : runde.text;
      const geprueft = formPruefen(text, schema);
      if (geprueft.ok) return geprueft.wert;
      fehler = geprueft.fehler;
      melden(
        `Antwort ohne verlangte Form, Versuch ${String(versuch)} von 2, Zweck ${auftrag.zweck}, ` +
          `${anbieter} ${zugang.modell}: ${fehler}\n${abbruchText(runde)}\nRohantwort: ${gekuerzt(text)}`,
      );
      if (formAufruf) {
        // Der Fehler geht als Ergebnis des Aufrufs zurück, so wie die API einen gescheiterten Aufruf erwartet.
        const aufruf = { toolCallId: formAufruf.id, toolName: FORM_WERKZEUG };
        messages.push(
          { role: "assistant", content: [{ type: "tool-call", ...aufruf, input: formAufruf.input }] },
          {
            role: "tool",
            content: [
              {
                type: "tool-result",
                ...aufruf,
                output: {
                  type: "error-text",
                  value: `Die Argumente haben nicht die verlangte Form: ${fehler}\nRuf ${FORM_WERKZEUG} noch einmal auf, mit berichtigten Argumenten.`,
                },
              },
            ],
          },
        );
      } else {
        messages.push(
          { role: "assistant", content: text.trim() === "" ? "(leer)" : text },
          {
            role: "user",
            content: `Deine Antwort hat nicht die verlangte Form: ${fehler}\nAntworte nur mit JSON nach diesem Schema, ohne Codeblock: ${JSON.stringify(schemaFuersModell(schema))}`,
          },
        );
      }
    }
    throw new FormFehler(`Antwort zweimal ohne verlangte Form: ${fehler}`);
  }
}

/**
 * Was eine Kompaktierung für ein `Kompaktierbar` schon ergab, bezogen auf den Verlauf des Aufrufers. Ein zweiter Aufruf
 * mit demselben Gespräch, etwa ein zweiter Anlauf nach einer Prüfung, beginnt dann mit dem kompaktierten Verlauf, auch
 * bevor der Aufrufer ihn neu liest.
 */
const angewandt = new WeakMap<Kompaktierbar, { ersetzt: number; durch: VerlaufsEintrag[] }>();

/** Ein Bild bleibt nicht über eine Kompaktierung hinaus: Der Aufrufer speichert nur Text. */
function ohneBild({ rolle, text, wortlaut }: VerlaufsEintrag): VerlaufsEintrag {
  return wortlaut === undefined ? { rolle, text } : { rolle, text, wortlaut };
}

export type GatewayMitWahlEinstellungen = Omit<GatewayEinstellungen, keyof ModellZugang> & {
  /**
   * Anbieter, Modell, Schlüssel und Modus, die jetzt für die Person gelten. Das Gateway fragt vor jedem Aufruf, so gilt
   * eine neue Wahl oder ein eigener Schlüssel der Person sofort (Tickets 50 und 51).
   */
  zugang: (personId: string) => Promise<Omit<ModellZugang, "fetch"> & { modus?: Modus }>;
  /** Ersetzt `fetch` für die API des Anbieters. Tests spielen damit Aufnahmen ab. */
  fetch?: ModellZugang["fetch"];
};

/**
 * Ein Gateway, dessen Anbieter und Modell vor jedem Aufruf aus `zugang` kommen
 * (ADR 0007, Ticket 50). So gilt eine neue Wahl beim nächsten Aufruf, ohne Neustart. Sonst wie `gatewayErstellen`.
 */
export function gatewayMitWahl({ zugang, fetch, ...rest }: GatewayMitWahlEinstellungen): Gateway {
  const jetzt = async (personId: string) =>
    gatewayErstellen({ ...rest, ...(await zugang(personId)), ...(fetch ? { fetch } : {}) });
  return {
    antworten: async (auftrag, beiText, beiSchritt) => (await jetzt(auftrag.personId)).antworten(auftrag, beiText, beiSchritt),
    geformt: async (auftrag, schema) => (await jetzt(auftrag.personId)).geformt(auftrag, schema),
    liestBilder: async (personId) => {
      try {
        return await (await jetzt(personId)).liestBilder(personId);
      } catch {
        // Ohne gültigen Zugang scheitert der Aufruf selbst und nennt den Grund.
        return true;
      }
    },
    tonModell: async (personId) => {
      try {
        return await (await jetzt(personId)).tonModell(personId);
      } catch {
        return null;
      }
    },
    suchtImWeb: async (personId) => {
      try {
        return await (await jetzt(personId)).suchtImWeb(personId);
      } catch {
        return null;
      }
    },
  };
}

/** Name des Werkzeugs, mit dem ein Modell von OpenAI im Web sucht und Seiten öffnet. Die API gibt ihn vor. */
const OPENAI_WEBSUCHE = "web_search";

/** Ticket 708: die Werkzeuge der Suche nach externer Evidenz. Die von Claude Code setzt claude-code.ts. */
function werkzeugeFuersWeb(modus: Modus, form: { weg: Formweg; schema: z.ZodType } | undefined): { tools: ToolSet; toolChoice: ToolChoice<ToolSet> } {
  const formwerkzeug: ToolSet = form?.weg === "werkzeug" ? { [FORM_WERKZEUG]: formWerkzeug(form.schema) } : {};
  if (modus === "chatgpt") return { tools: { [OPENAI_WEBSUCHE]: openai.tools.webSearch(), ...formwerkzeug }, toolChoice: "auto" };
  return { tools: formwerkzeug, toolChoice: form?.weg === "werkzeug" ? { type: "tool", toolName: FORM_WERKZEUG } : "auto" };
}

/** Ob dieses Teil des Streams eine Suche im Web ist. OpenAI meldet erst am Ergebnis, ob es suchte oder eine Seite öffnete. */
function istWebsuche(teil: { type: string; toolName?: string; output?: unknown }): boolean {
  if (teil.type === "tool-call") return teil.toolName === WEB_SUCHE;
  return teil.type === "tool-result" && teil.toolName === OPENAI_WEBSUCHE && z.object({ action: z.object({ type: z.literal("search") }) }).safeParse(teil.output).success;
}

/** Das Werkzeug, dessen Argumente die Antwort in der verlangten Form sind. */
function formWerkzeug(schema: z.ZodType) {
  return tool({ description: FORM_WERKZEUG_BESCHREIBUNG, inputSchema: jsonSchema(() => asSchema(schema).jsonSchema) });
}

/**
 * Das Werkzeug für die verlangte Form, und der Zwang, es aufzurufen. Wo der Anbieter den Zwang nicht kennt, setzt
 * das AI SDK ihn auf "auto" herab; dann darf das Modell auch mit Text antworten. Das AI SDK prüft die Argumente
 * nicht: Das tut `formPruefen` mit dem zod-Schema, mit Reparatur und Meldung wie beim Text.
 */
/**
 * Werkzeuge und `tool_choice` einer Anfrage. Suche und Seiten lesen stehen immer vorn, frei nur mit `werkzeuge`
 * (ADR 0004, Ergänzung vom 09.12.2026). Auf dem Weg "werkzeug" kommt das Formwerkzeug dahinter, und der Zwang gilt ihm.
 * Mit `werkzeuge` muss das Modell irgendein Werkzeug aufrufen: Ein Zwang auf das Formwerkzeug schickte nur dieses.
 */
function werkzeugeDerAnfrage(
  werkzeuge: Werkzeuge | undefined,
  form: { weg: Formweg; schema: z.ZodType } | undefined,
  beiSchritt: (schritt: Arbeitsschritt) => Promise<void>,
): { tools: ToolSet; toolChoice: ToolChoice<ToolSet> } {
  const material = werkzeugListe(werkzeuge, beiSchritt);
  if (form?.weg !== "werkzeug") return { tools: material, toolChoice: werkzeuge ? "auto" : "none" };
  return {
    tools: {
      ...material,
      [FORM_WERKZEUG]: formWerkzeug(form.schema),
    },
    toolChoice: werkzeuge ? "required" : { type: "tool", toolName: FORM_WERKZEUG },
  };
}

/**
 * Die Runde nach `MAX_RUNDEN` Runden mit Werkzeugen: ohne Suche und Seiten lesen. Mit Form über das Werkzeug
 * erzwingt sie `FORM_WERKZEUG`, sonst sperrt `tool_choice: "none"` alle Werkzeuge.
 */
function letzteRunde(form: { weg: Formweg } | undefined): { toolChoice: ToolChoice<ToolSet> } {
  return { toolChoice: form?.weg === "werkzeug" ? { type: "tool", toolName: FORM_WERKZEUG } : "none" };
}

/** Argumente eines Werkzeugaufrufs als Text. Konnte das AI SDK sie nicht als JSON lesen, kommen sie als Text. */
function argumenteAlsText(input: unknown): string {
  return typeof input === "string" ? input : JSON.stringify(input);
}

/**
 * Prüft die Antwort mit `schema`. Vorher löst es das JSON heraus, wo das Modell es eingepackt hat: in einem
 * Markdown-Codeblock oder mit Text davor und danach. Es ergänzt nichts: Fehlt Inhalt, fällt die Antwort durch.
 */
function formPruefen<T>(text: string, schema: z.ZodType<T>): { ok: true; wert: T } | { ok: false; fehler: string } {
  let ersterFehler: string | undefined;
  for (const kandidat of jsonKandidaten(text)) {
    let json: unknown;
    try {
      json = JSON.parse(kandidat);
    } catch {
      continue;
    }
    if (hatPlatzhalter(json)) {
      ersterFehler ??= 'Ein Feld enthält nur den Platzhalter "..." aus dem Muster statt Inhalt';
      continue;
    }
    const geprueft = schema.safeParse(json);
    if (geprueft.success) return { ok: true, wert: geprueft.data };
    ersterFehler ??= z.prettifyError(geprueft.error);
  }
  return { ok: false, fehler: ersterFehler ?? "kein gültiges JSON" };
}

/** Ob ein Textfeld nur aus "..." oder "…" besteht: Dann hat das Modell das Muster der Anweisung abgeschrieben (Ticket 179). */
function hatPlatzhalter(json: unknown): boolean {
  if (typeof json === "string") return /^\s*(\.{3}|…)\s*$/.test(json);
  return typeof json === "object" && json !== null && Object.values(json).some(hatPlatzhalter);
}

/**
 * Höchstens so viele öffnende Klammern prüft `klammerbloecke`, und alle Suchen nach der passenden Klammer lesen
 * zusammen höchstens `MAX_GELESEN` Zeichen. Die Ausgabegrenze kommt aus dem Modellkatalog und kann über 2 Millionen
 * Tokens liegen (Ticket 76); ohne die zweite Grenze wüchse die Prüfung mit der Länge der Antwort mal `MAX_KLAMMERN`.
 * `MAX_GELESEN` erlaubt so viel wie früher 200 Suchen über eine ganze Antwort von 4096 Tokens zu 4 Zeichen.
 */
const MAX_KLAMMERN = 200;
const MAX_GELESEN = MAX_KLAMMERN * 4096 * 4;

/**
 * Wo in der Antwort JSON stehen kann, das Wahrscheinlichste zuerst: die ganze Antwort, dann jeder Codeblock,
 * dann jeder Block von einer öffnenden bis zur passenden schliessenden Klammer.
 */
function jsonKandidaten(text: string): string[] {
  const codebloecke = [...text.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
  return [text, ...codebloecke, ...klammerbloecke(text)];
}

/**
 * Jeder Abschnitt, der mit `{` oder `[` beginnt und mit der passenden Klammer endet, Klammern in Strings nicht
 * mitgezählt. Schliesst eine Klammer nie, etwa weil die Antwort abbricht, ergibt sie keinen Abschnitt.
 * Sind `MAX_KLAMMERN` Klammern geprüft oder `MAX_GELESEN` Zeichen gelesen, hört die Suche auf.
 */
function klammerbloecke(text: string): string[] {
  const bloecke: string[] = [];
  let geprueft = 0;
  let gelesen = 0;
  for (let start = 0; start < text.length && geprueft < MAX_KLAMMERN && gelesen < MAX_GELESEN; start++) {
    if (text[start] !== "{" && text[start] !== "[") continue;
    geprueft++;
    const bis = Math.min(text.length, start + MAX_GELESEN - gelesen);
    const ende = passendeKlammer(text, start, bis);
    gelesen += (ende ?? bis - 1) - start + 1;
    if (ende !== undefined) bloecke.push(text.slice(start, ende + 1));
  }
  return bloecke;
}

/** Die Stelle der Klammer, die die Klammer bei `start` schliesst, gesucht vor `bis`. */
function passendeKlammer(text: string, start: number, bis: number): number | undefined {
  let tiefe = 0;
  let inString = false;
  for (let i = start; i < bis; i++) {
    const zeichen = text[i];
    if (inString) {
      if (zeichen === "\\") i++;
      else if (zeichen === '"') inString = false;
    } else if (zeichen === '"') {
      inString = true;
    } else if (zeichen === "{" || zeichen === "[") {
      tiefe++;
    } else if (zeichen === "}" || zeichen === "]") {
      tiefe--;
      if (tiefe === 0) return i;
    }
  }
  return undefined;
}

/**
 * Cache-Marke. Anthropic liest sie direkt, OpenRouter reicht sie an Anthropic-Modelle weiter.
 * OpenAI, Mistral und Google cachen ohne Marke den längsten gleichen Anfang und übergehen sie,
 * siehe 01-architektur.md, "Was der Code dem Modell mitgibt".
 */
const CACHE_MARKE = { anthropic: { cacheControl: { type: "ephemeral" } } } as const;

/** Regeln und Rahmen, je mit Cache-Marke. Ändert sich der Rahmen, bleibt der Cache der Regeln gültig. */
function systemNachrichten({ regeln, rahmen }: Auftrag): SystemModelMessage[] {
  return [regeln, rahmen]
    .filter((content) => content !== "")
    .map((content): SystemModelMessage => ({ role: "system", content, providerOptions: CACHE_MARKE }));
}

/** Text in einem Tag, damit das Modell ihn vom Text der Person trennt. */
function markiert(art: string, text: string): string {
  return `<${art}>\n${text}\n</${art}>`;
}

/** Die Blöcke von `Wechselnd` in fester Reihenfolge. */
const WECHSELND_REIHENFOLGE = ["sitzung", "messwerte", "mitschriften", "notizen"] as const satisfies (keyof Wechselnd)[];

/**
 * Der Verlauf im Format des AI SDK, mit wandernder Cache-Marke am letzten Stück und dem Wechselnden dahinter.
 * Jeder Eintrag bleibt ein eigenes Textstück. Folgen zwei Einträge derselben Rolle, etwa nach einem Absturz,
 * kommen sie in eine Nachricht. So bleibt ein früherer Verlauf beim nächsten Turn Stück für Stück gleich.
 * Liest das Modell keine Bilder (`mitBildern` falsch), steht an ihrer Stelle `OHNE_BILD`.
 */
function nachrichten({ verlauf, wechselnd = {}, auswahl = (e) => e }: Auftrag, mitBildern: boolean): ModelMessage[] {
  const liste: { role: "user" | "assistant"; content: (TextPart | FilePart)[] }[] = [];
  for (const n of verlauf.map(auswahl)) {
    if (n === null) continue;
    const role = n.rolle === "turny" ? "assistant" : "user";
    // Ticket 602: Von einem gezeichneten Diagramm liest Turny später nur, was es zeigt, nicht das SVG.
    const text = n.rolle === "person" ? n.text : n.rolle === "turny" ? svgBloeckeKuerzen(n.text) : markiert(n.rolle, n.text);
    const stuecke: (TextPart | FilePart)[] = [{ type: "text", text }];
    if (n.rolle === "person") {
      const bilder = [...(n.bild ? [n.bild] : []), ...(n.weitereBilder ?? [])];
      stuecke.unshift(
        ...bilder.map((b): TextPart | FilePart =>
          mitBildern ? { type: "file", data: b.png, mediaType: "image/png" } : { type: "text", text: OHNE_BILD },
        ),
      );
    }
    if (n.ton && n.rolle === "person") stuecke.unshift({ type: "file", data: n.ton.daten, mediaType: n.ton.mediaType });
    const letzte = liste.at(-1);
    if (letzte?.role === role) letzte.content.push(...stuecke);
    else liste.push({ role, content: stuecke });
  }
  const ende = liste.at(-1)?.content.at(-1);
  if (ende) ende.providerOptions = CACHE_MARKE;

  const angehaengt = WECHSELND_REIHENFOLGE.flatMap((art): TextPart[] => {
    const text = wechselnd[art];
    return text === undefined || text === "" ? [] : [{ type: "text", text: markiert(art, svgBloeckeKuerzen(text)) }];
  });
  if (angehaengt.length > 0) {
    const letzte = liste.at(-1);
    if (letzte?.role === "user") letzte.content.push(...angehaengt);
    else liste.push({ role: "user", content: angehaengt });
  }
  return liste.map(({ role, content }): ModelMessage => (role === "user" ? { role, content } : { role, content }));
}
