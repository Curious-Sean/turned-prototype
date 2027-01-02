import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Datenbank } from "../db/client";
import { anbieterSchema, type Anbieter, type Modus } from "../../shared/schemas";

// Modellkatalog: Anbieter, Modelle, Preise und Fähigkeiten aus https://models.dev/api.json (Ticket 56, ADR 0007).
// Prüfung der Quelle: work/recherche/modellkatalog.md. Der Rest der App sieht nur `Modellkatalog`.

/** Dollar pro Million Tokens. */
export interface Grundpreis {
  /** Eingabe ohne Cache. */
  eingabe: number;
  ausgabe: number;
  /** Aus dem Cache gelesen. */
  cacheGelesen: number;
  /** In den Cache geschrieben. Das Gateway setzt nur Marken mit 5 Minuten Lebensdauer, also gilt dieser Preis. */
  cacheGeschrieben: number;
  /** Eingabe ohne Cache, wenn ein Ton darin ist (Ticket 79). Fehlt er im Katalog, gilt `eingabe`. */
  eingabeTon?: number;
}

export interface Preis extends Grundpreis {
  /**
   * Höhere Preise für lange Eingaben, aufsteigend nach `ueberTokens`. Ist die ganze Eingabe länger als `ueberTokens`,
   * gilt `preis` der höchsten solchen Stufe für den ganzen Aufruf, auch für die Ausgabe.
   */
  stufen: { ueberTokens: number; preis: Grundpreis }[];
}

/** Die Tokens eines Aufrufs. `eingabeTokens` enthält die gelesenen und geschriebenen Cache-Tokens. */
export interface Tokens {
  eingabeTokens: number | null;
  cacheGelesenTokens: number | null;
  cacheGeschriebenTokens: number | null;
  ausgabeTokens: number | null;
}

/**
 * Kosten eines Aufrufs in Dollar. Meldet der Anbieter einen Wert nicht, zählt er als 0.
 * Die Rechnung unterschätzt dann die Kosten, siehe Ticket 05.
 * `mitTon`: Im Aufruf ist ein Ton. Dann kostet die ganze Eingabe ohne Cache den Preis für Ton, auch der Text darin.
 * Die Anbieter melden die Tokens des Tons nicht einheitlich getrennt; so überschätzt die Rechnung eher (Ticket 79).
 */
export function kostenBerechnen(tokens: Tokens, preis: Preis, mitTon = false): number {
  const eingabe = tokens.eingabeTokens ?? 0;
  const gelesen = tokens.cacheGelesenTokens ?? 0;
  const geschrieben = tokens.cacheGeschriebenTokens ?? 0;
  const ausgabe = tokens.ausgabeTokens ?? 0;
  const p = preis.stufen.findLast((s) => eingabe > s.ueberTokens)?.preis ?? preis;
  const ohneCache = Math.max(0, eingabe - gelesen - geschrieben);
  return (
    (ohneCache * (mitTon ? (p.eingabeTon ?? p.eingabe) : p.eingabe) + gelesen * p.cacheGelesen + geschrieben * p.cacheGeschrieben + ausgabe * p.ausgabe) / 1_000_000
  );
}

// Nur die Felder, die turned liest. Alle übrigen Felder von models.dev lässt zod weg.

const grundpreisSchema = z.object({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cache_read: z.number().nonnegative().optional(),
  cache_write: z.number().nonnegative().optional(),
  input_audio: z.number().nonnegative().optional(),
});

const modellSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  tool_call: z.boolean(),
  /** Ob das Modell JSON nach einem Schema ausgeben kann. Manche Modelle haben das Feld nicht. */
  structured_output: z.boolean().optional(),
  modalities: z.object({ input: z.array(z.string()) }),
  /** Wie sich das Denken einstellen lässt. Eine unbekannte Form lässt nur diese Angabe weg, nicht den ganzen Katalog. */
  reasoning_options: z.array(z.object({ type: z.string(), values: z.array(z.string().nullable()).optional() })).optional().catch(undefined),
  /** Grenzen in Tokens. Modelle für Bilder oder Sprache haben hier 0. */
  limit: z.object({ context: z.number().nonnegative().optional(), output: z.number().nonnegative().optional() }).optional(),
  cost: grundpreisSchema
    .extend({
      // Heute kennt models.dev nur Stufen nach Länge der Eingabe ("context"). Eine andere Art liest turned nicht.
      tiers: z.array(grundpreisSchema.extend({ tier: z.object({ type: z.string(), size: z.number().int().positive() }) })).optional(),
    })
    .optional(),
});

const anbieterEintragSchema = z.object({ models: z.record(z.string(), modellSchema) });

/** Die fünf Anbieter von turned müssen vorkommen. Andere Anbieter fallen weg. */
const katalogSchema = z.object(
  Object.fromEntries(anbieterSchema.options.map((a) => [a, anbieterEintragSchema])) as Record<
    Anbieter,
    typeof anbieterEintragSchema
  >,
);

/** Denkstufen, tiefste zuerst. */
const DENKSTUFEN = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/** Der geprüfte Katalog, nur mit den fünf Anbietern von turned und nur mit den Feldern, die turned liest. */
export type Katalogdaten = z.infer<typeof katalogSchema>;
type KatalogModell = z.infer<typeof modellSchema>;

/** Prüft eine Antwort von models.dev. Besteht sie das Schema nicht, gibt die Funktion `undefined` zurück. */
export function katalogPruefen(roh: unknown): Katalogdaten | undefined {
  const geprueft = katalogSchema.safeParse(roh);
  return geprueft.success ? geprueft.data : undefined;
}

/** Wofür ein Modell gewählt wird: Das gute lehrt als Turny, das günstige erledigt Hilfsaufgaben (Ticket 48). */
export type Modellart = "gut" | "guenstig";

/** Wer zahlt, ADR 0007: turned mit Kostenlimit oder die Person mit eigenem Schlüssel. */
export type { Modus };

/** Ein Modell in einer Auswahlliste. */
export interface WaehlbaresModell {
  /** Modell-ID, wie das AI SDK sie erwartet. */
  id: string;
  name: string;
  preis: Preis | undefined;
  /** Ob das Modell Bilder als Eingabe versteht. Ohne Bilder zeigt die Auswahl einen Hinweis (Ticket 264). */
  bilder: boolean;
}

/** Wie viele Tokens ein Aufruf haben darf. */
export interface Grenzen {
  /** Höchstens so viele Tokens schreibt das Modell pro Aufruf, Denken eingeschlossen. */
  ausgabe: number;
  /** Eingabe und Ausgabe zusammen passen höchstens in so viele Tokens. */
  kontext: number;
}

/**
 * Die Grenzen, wenn der Katalog sie nicht nennt. Standardwerte von pi für Modelle ohne Angaben
 * (github.com/badlogic/pi-mono, packages/coding-agent/src/core/model-config.ts), Ticket 76.
 */
const ERSATZ_GRENZEN: Grenzen = { ausgabe: 16_384, kontext: 128_000 };

export interface Modellkatalog {
  /** Preis des Modells. `undefined`, wenn der Katalog das Modell nicht kennt oder keinen Preis nennt. */
  preis: (anbieter: Anbieter, modell: string) => Preis | undefined;
  /**
   * Modelle des Anbieters mit den Fähigkeiten, die turned für `art` braucht. Das gute Modell braucht Werkzeugaufrufe
   * für "Suche" und "Seiten lesen", das günstige Bilder für die Bildbeschreibung. Gute Modelle ohne Bilder stehen
   * hinter denen mit Bildern, damit die erste Wahl der Liste Bilder liest (Ticket 264).
   * Modelle ohne Preis sind dabei (Ticket 51).
   */
  waehlbar: (anbieter: Anbieter, art: Modellart) => WaehlbaresModell[];
  /** Ob das Modell JSON nach einem Schema ausgeben kann. Ohne Angabe im Katalog und für unbekannte Modelle `false`. */
  strukturiert: (anbieter: Anbieter, modell: string) => boolean;
  /** Ob das Modell Werkzeuge aufrufen kann. Für unbekannte Modelle `false`. */
  werkzeuge: (anbieter: Anbieter, modell: string) => boolean;
  /** Ob das Modell Ton als Eingabe versteht (Ticket 79). Für unbekannte Modelle `false`. */
  ton: (anbieter: Anbieter, modell: string) => boolean;
  /** Ob das Modell Bilder als Eingabe versteht (Ticket 264). Für unbekannte Modelle `true`: Der Anbieter entscheidet. */
  bilder: (anbieter: Anbieter, modell: string) => boolean;
  /**
   * Die tiefste Denkstufe des Modells, "none" heisst ohne Denken (Ticket 798). `undefined`, wenn der Katalog keine nennt.
   * Nur OpenRouter braucht sie, bei den übrigen Anbietern kennt das AI SDK die Stufen.
   */
  tiefsteDenkstufe?: (anbieter: Anbieter, modell: string) => string | undefined;
  /** Ausgabegrenze und Kontextfenster des Modells. Fehlt eine Angabe oder ist sie 0, gilt der Ersatzwert. */
  grenzen: (anbieter: Anbieter, modell: string) => Grenzen;
}

/**
 * Fehlt ein Cache-Preis, gilt der Preis der Eingabe, wie bisher in der Preisliste von Hand. Bei Cache-Lesen
 * überschätzt das die Kosten, bei Cache-Schreiben kann es sie unterschätzen.
 */
function grundpreis(c: z.infer<typeof grundpreisSchema>): Grundpreis {
  return {
    eingabe: c.input,
    ausgabe: c.output,
    cacheGelesen: c.cache_read ?? c.input,
    cacheGeschrieben: c.cache_write ?? c.input,
    ...(c.input_audio === undefined ? {} : { eingabeTon: c.input_audio }),
  };
}

function preisAus(m: KatalogModell): Preis | undefined {
  if (!m.cost) return undefined;
  const stufen = m.cost.tiers ?? [];
  // Eine unbekannte Art von Stufe könnte teurer sein, als turned rechnet. Dann gilt das Modell als ohne Preis.
  if (stufen.some((s) => s.tier.type !== "context")) return undefined;
  return {
    ...grundpreis(m.cost),
    stufen: stufen
      .map((s) => ({ ueberTokens: s.tier.size, preis: grundpreis(s) }))
      .sort((a, b) => a.ueberTokens - b.ueberTokens),
  };
}

/** Der Katalog hinter der Schnittstelle `Modellkatalog`. */
export function katalogAus(daten: Katalogdaten): Modellkatalog {
  const modell = (anbieter: Anbieter, id: string): KatalogModell | undefined =>
    Object.hasOwn(daten[anbieter].models, id) ? daten[anbieter].models[id] : undefined;
  return {
    preis: (anbieter, id) => {
      const m = modell(anbieter, id);
      return m ? preisAus(m) : undefined;
    },
    waehlbar: (anbieter, art) =>
      Object.values(daten[anbieter].models)
        .filter((m) => (art === "gut" ? m.tool_call : m.modalities.input.includes("image")))
        .map((m) => ({ id: m.id, name: m.name, preis: preisAus(m), bilder: m.modalities.input.includes("image") }))
        .sort((a, b) => Number(b.bilder) - Number(a.bilder)),
    strukturiert: (anbieter, id) => modell(anbieter, id)?.structured_output === true,
    werkzeuge: (anbieter, id) => modell(anbieter, id)?.tool_call === true,
    ton: (anbieter, id) => modell(anbieter, id)?.modalities.input.includes("audio") === true,
    bilder: (anbieter, id) => modell(anbieter, id)?.modalities.input.includes("image") ?? true,
    tiefsteDenkstufe: (anbieter, id) => {
      const wege = modell(anbieter, id)?.reasoning_options ?? [];
      if (wege.some((w) => w.type === "toggle")) return "none";
      const stufen = wege.find((w) => w.type === "effort")?.values ?? [];
      return DENKSTUFEN.find((s) => stufen.includes(s));
    },
    grenzen: (anbieter, id) => {
      const limit = modell(anbieter, id)?.limit;
      return {
        ausgabe: limit?.output || ERSATZ_GRENZEN.ausgabe,
        kontext: limit?.context || ERSATZ_GRENZEN.kontext,
      };
    },
  };
}

/** Die Quelle. Der Abruf schickt nur diese Adresse, ohne Kopfzeilen und ohne Inhalt, also keine Daten über Personen. */
export const KATALOG_URL = "https://models.dev/api.json";

/** Die Kopie im Repo. Sie gilt, solange keine geladene Fassung vorliegt. `npm run katalog:kopie` erneuert sie. */
export const KOPIE_PFAD = new URL("katalog-kopie.json", import.meta.url);

const EIN_TAG = 24 * 60 * 60 * 1000;
/** So lange darf ein Abruf dauern. Scheitert er, bleibt die geltende Fassung. */
const WARTEZEIT = 60_000;

/**
 * Text der Kopie im Repo aus einer Antwort von models.dev: nur die fünf Anbieter von turned, mit allen Feldern von
 * models.dev, damit man beim Lesen sieht, was die Quelle sagt. `undefined`, wenn die Antwort das Schema nicht besteht.
 */
export function kopieAus(roh: unknown): string | undefined {
  if (!katalogPruefen(roh)) return undefined;
  const alle = roh as Record<Anbieter, unknown>;
  return `${JSON.stringify(Object.fromEntries(anbieterSchema.options.map((a) => [a, alle[a]])), null, 2)}\n`;
}

/** Liest die Kopie im Repo. Besteht sie das Schema nicht, wirft die Funktion: Das ist ein Fehler im Repo. */
export function kopieLesen(pfad: URL = KOPIE_PFAD): Katalogdaten {
  const daten = katalogPruefen(JSON.parse(readFileSync(pfad, "utf8")));
  if (!daten) throw new Error(`Die Kopie des Modellkatalogs in ${pfad.pathname} besteht das Schema nicht`);
  return daten;
}

/**
 * Lädt den Katalog von models.dev und prüft ihn. `undefined`, wenn models.dev nicht erreichbar ist, mit einem Fehler
 * antwortet oder die Antwort das Schema nicht besteht. Der Grund geht an `melden`.
 */
export async function katalogHolen(
  holen: (url: string, init: RequestInit) => Promise<Response>,
  melden: (text: string) => void,
): Promise<Katalogdaten | undefined> {
  try {
    const antwort = await holen(KATALOG_URL, { signal: AbortSignal.timeout(WARTEZEIT) });
    if (!antwort.ok) {
      melden(`Modellkatalog nicht geladen: ${KATALOG_URL} antwortet ${String(antwort.status)}`);
      return undefined;
    }
    const daten = katalogPruefen(await antwort.json());
    if (!daten) melden(`Modellkatalog nicht geladen: Die Antwort von ${KATALOG_URL} besteht das Schema nicht`);
    return daten;
  } catch (fehler) {
    melden(`Modellkatalog nicht geladen: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
    return undefined;
  }
}

export interface KatalogEinstellungen {
  /** Hier liegt die letzte gültige Fassung, Tabelle `modellkatalog`. */
  db: Datenbank;
  /** Ersetzt `fetch`. Tests antworten mit dem Auszug im Testordner. */
  holen?: (url: string, init: RequestInit) => Promise<Response>;
  /** Gilt, solange keine geladene Fassung vorliegt. Ohne Angabe die Kopie im Repo. */
  kopie?: Katalogdaten;
  /** Ruft `arbeit` alle `ms` Millisekunden. Ohne Angabe `setInterval`, das den Prozess nicht am Beenden hindert. */
  wiederholen?: (arbeit: () => Promise<void>, ms: number) => void;
  /** Meldungen, wenn das Laden scheitert. Ohne Angabe `console.warn`. */
  melden?: (text: string) => void;
}

const QUELLE = "models.dev";

async function gespeicherteFassung(db: Datenbank): Promise<Katalogdaten | undefined> {
  const ergebnis = await db.pool.query<{ daten: unknown }>("SELECT daten FROM modellkatalog WHERE quelle = $1", [QUELLE]);
  const zeile = ergebnis.rows[0];
  // Passt eine gespeicherte Fassung nach einer Änderung dieses Codes nicht mehr zum Schema, gilt die Kopie.
  return zeile ? katalogPruefen(zeile.daten) : undefined;
}

async function fassungSpeichern(db: Datenbank, daten: Katalogdaten): Promise<void> {
  await db.pool.query(
    `INSERT INTO modellkatalog (quelle, daten, geladen_am) VALUES ($1, $2, now())
     ON CONFLICT (quelle) DO UPDATE SET daten = excluded.daten, geladen_am = excluded.geladen_am`,
    [QUELLE, JSON.stringify(daten)],
  );
}

/**
 * Der Katalog, wie der Server ihn nutzt. Beim Start gilt die Fassung aus der Datenbank, ohne sie die Kopie im Repo.
 * models.dev lädt der Server im Hintergrund, ohne dass der Start darauf wartet (Ticket 743), und danach einmal am Tag neu.
 * `ersterAbruf` endet mit dem ersten Abruf, auch wenn er scheitert.
 * Nur eine Antwort, die das Schema besteht, ersetzt die geltende Fassung, im Speicher und in der Datenbank.
 */
export async function katalogStarten({
  db,
  holen = fetch,
  kopie,
  wiederholen = (arbeit, ms) => {
    setInterval(() => void arbeit(), ms).unref();
  },
  melden = (text) => {
    console.warn(text);
  },
}: KatalogEinstellungen): Promise<{ katalog: Modellkatalog; ersterAbruf: Promise<void> }> {
  let aktuell = katalogAus((await gespeicherteFassung(db)) ?? kopie ?? kopieLesen());
  const aktualisieren = async () => {
    const neu = await katalogHolen(holen, melden);
    if (!neu) return;
    aktuell = katalogAus(neu);
    try {
      await fassungSpeichern(db, neu);
    } catch (fehler) {
      melden(`Modellkatalog geladen, aber nicht gespeichert: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
    }
  };
  const ersterAbruf = aktualisieren();
  wiederholen(aktualisieren, EIN_TAG);
  const katalog: Modellkatalog = {
    preis: (anbieter, modell) => aktuell.preis(anbieter, modell),
    waehlbar: (anbieter, art) => aktuell.waehlbar(anbieter, art),
    strukturiert: (anbieter, modell) => aktuell.strukturiert(anbieter, modell),
    werkzeuge: (anbieter, modell) => aktuell.werkzeuge(anbieter, modell),
    grenzen: (anbieter, modell) => aktuell.grenzen(anbieter, modell),
    ton: (anbieter, modell) => aktuell.ton(anbieter, modell),
    bilder: (anbieter, modell) => aktuell.bilder(anbieter, modell),
    tiefsteDenkstufe: (anbieter, modell) => aktuell.tiefsteDenkstufe?.(anbieter, modell),
  };
  return { katalog, ersterAbruf };
}
