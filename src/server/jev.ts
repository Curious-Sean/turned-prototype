import { z } from "zod";
import { abrechnungErstellen } from "./abrechnung";
import type { Verbrauchsprotokoll } from "./gateway";
import { kostenBerechnen, type Preis } from "./gateway/katalog";
import type { Kostenlimit } from "./gateway/kostenlimit";
import { schluesselSchwaerzen } from "./verschluesselung";

// Jev von TypeSafe, Ticket 20. Siehe 01-architektur.md, "Entscheider" und "Was über Jev bekannt ist". Jev wählt pro
// Frage eine von festen Optionen und meldet die Wahrscheinlichkeit jeder Option und eine Konfidenz. Mehrere Fragen
// gehen in einer Anfrage und werden unabhängig voneinander beantwortet. Aufrufform und Antwortfelder aus Ticket 01.

export const JEV_URL = "https://api.typesafe.ai/v1/systemone";
export const JEV_MODELL = "jev-latest";
/**
 * Preis laut Hersteller, gelesen am 17.11.2026 im Ankündigungsbeitrag (01-architektur.md, "Was über Jev bekannt ist"):
 * Eingabe 0.042 Dollar pro Million Tokens, Ausgabe gratis. Jevs Antwort nennt nur Tokens, keinen Preis (Ticket 133,
 * docs.typesafe.ai, Quickstart, gelesen 15.12.2026). Jev steht nicht in models.dev, darum steht der Preis hier.
 */
export const JEV_PREIS: Preis = { eingabe: 0.042, ausgabe: 0, cacheGelesen: 0.042, cacheGeschrieben: 0.042, stufen: [] };
/** Antwortzeit laut Hersteller 70 bis 500 ms. Was länger braucht, gilt als Ausfall, und das Lehrmodell entscheidet. */
const ZEITGRENZE_MS = 5000;
/**
 * Ticket 343: Mit Seitenbild dauerte ein Aufruf im Probelauf von Ticket 259 im Median 422 ms, höchstens 1.6 s, bei etwa
 * 3400 Tokens pro Bild. Die Grenze lässt Raum für das Hochladen des Bildes.
 */
const ZEITGRENZE_BILD_MS = 15000;

/** Eine Wahlfrage (`choice`): eine Anweisung und pro Option eine Beschreibung, die sie von den anderen trennt. */
export interface Wahlfrage {
  anweisung: string;
  optionen: Record<string, string>;
}

/** Jevs Antwort auf eine Wahlfrage. `wahrscheinlichkeit` gilt der gewählten Option. */
export interface Wahl {
  wahl: string;
  wahrscheinlichkeit: number;
  konfidenz: number;
}

/** Ticket 343: Jevs Antwort auf eine Wahlfrage zu einem Bild, mit der Wahrscheinlichkeit jeder Option. */
export interface Bildwahl {
  wahl: string;
  wahrscheinlichkeiten: Record<string, number>;
  konfidenz: number;
}

/** Für wen Jev wählt. Jeder Aufruf steht mit Tokens und Kosten im Verbrauch dieser Person (Ticket 133). */
export interface Aufrufer {
  personId: string;
  /** null: ein Aufruf ausserhalb einer Session, etwa die Lernsuche der Übersicht (Ticket 258). */
  sessionId: string | null;
}

export interface Jev {
  /** Stellt alle Fragen zur selben Lage in einer Anfrage. Wirft bei einem Fehler der API oder einer fremden Wahl. */
  waehlen: (lage: string, fragen: Record<string, Wahlfrage>, wer: Aufrufer) => Promise<Record<string, Wahl>>;
  /**
   * Ticket 258: Ja-Nein-Fragen (`noul`) zur selben Lage in einer Anfrage. Pro Aussage die Wahrscheinlichkeit von 0 bis 1,
   * dass sie zutrifft. Wirft bei einem Fehler der API oder wenn eine Antwort fehlt.
   */
  bewerten: (lage: string, aussagen: Record<string, string>, wer: Aufrufer) => Promise<Record<string, number>>;
  /**
   * Ticket 343: eine Wahlfrage zum Bild `png`. Die Anweisung nennt das Bild `bild`. Bilder nennt TypeSafe "Dreamer-ready",
   * die Anfrage trägt darum die Kopfzeile `TypeSafe-Danger-Zone-Images`. Wirft wie `waehlen`.
   */
  bildWaehlen: (png: Uint8Array, frage: Wahlfrage, wer: Aufrufer) => Promise<Bildwahl>;
  /** Ticket 261: Ob turned gerade einen Jev-Schlüssel hat. Ohne ihn nutzt turned Jev für niemanden. */
  eingerichtet: () => Promise<boolean>;
  /** Ob die Person einen eigenen Jev-Schlüssel hat. Dann zählen ihre Aufrufe nicht zum Kostenlimit (Ticket 202). */
  eigener: (personId: string) => Promise<boolean>;
}

/** Version und Tokens, getrennt von den Wahlen gelesen: Auch eine Antwort mit fremder Wahl hat Jev berechnet. */
const verbrauchSchema = z.object({
  model: z.string().catch(JEV_MODELL),
  usage: z
    .object({ input_tokens: z.number().int().nullish().catch(null), output_tokens: z.number().int().nullish().catch(null) })
    .nullish()
    .catch(null),
});

const antwortSchema = z.object({
  answers: z.record(
    z.string(),
    z.object({ choice: z.string(), probabilities: z.record(z.string(), z.number()), confidence: z.number() }),
  ),
});

/** Antwort auf Ja-Nein-Fragen: `answers.<id>.noul` ist die Wahrscheinlichkeit für Ja (Ticket 01, Aufruf vom 11.12.2026). */
const bewertungSchema = z.object({ answers: z.record(z.string(), z.object({ noul: z.number().min(0).max(1) })) });

function wahlfragen(fragen: Record<string, Wahlfrage>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fragen).map(([id, f]) => [id, { type: "choice", instructions: f.anweisung, criteria: f.optionen }]),
  );
}

/** Schickt eine Anfrage an Jev und gibt die Antwort ungeprüft zurück. Wirft bei einer Antwort ausser HTTP 200. */
async function anfragen(
  fetch: typeof globalThis.fetch,
  schluessel: string,
  lage: string | Record<string, string>,
  questions: Record<string, unknown>,
  assets?: Record<string, unknown>,
): Promise<unknown> {
  const antwort = await fetch(JEV_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${schluessel}`,
      "Content-Type": "application/json",
      ...(assets ? { "TypeSafe-Danger-Zone-Images": "true" } : {}),
    },
    body: JSON.stringify({ state: lage, model: JEV_MODELL, questions, ...(assets ? { assets } : {}) }),
    signal: AbortSignal.timeout(assets ? ZEITGRENZE_BILD_MS : ZEITGRENZE_MS),
  }).catch((fehler: unknown) => {
    // Ohne `cause`: Der ursprüngliche Fehler kann den Schlüssel nennen und stünde sonst im Protokoll.
    throw new Error(`Jev nicht erreichbar: ${schluesselSchwaerzen(fehler instanceof Error ? fehler.message : String(fehler), schluessel)}`);
  });
  const text = schluesselSchwaerzen(await antwort.text(), schluessel);
  if (antwort.status !== 200) throw new Error(`Jev antwortete mit HTTP ${String(antwort.status)}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/**
 * Der Prüfaufruf beim Speichern eines Jev-Schlüssels der Person (Ticket 202): eine feste Frage ohne Inhalte der Person.
 * Wirft, wenn TypeSafe den Schlüssel ablehnt. Er steht nicht in `tokenverbrauch`, wie der Prüfaufruf in Ticket 51.
 */
export async function jevPruefen(schluessel: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<void> {
  await anfragen(
    fetch,
    schluessel,
    "Prüfaufruf von turned.",
    wahlfragen({ pruefung: { anweisung: "Antworte mit ok.", optionen: { ok: "Immer diese Option.", nein: "Nie diese Option." } } }),
  );
}

/**
 * `protokoll` schreibt jeden beantworteten Aufruf in `tokenverbrauch`, als Anbieter "typesafe" mit Zweck "entscheider".
 * Hat die Person einen eigenen Jev-Schlüssel (`eigenerSchluessel`, Ticket 202), läuft der Aufruf darüber, mit Modus
 * "eigenerSchluessel", und zählt nicht zum Kostenlimit. Sonst läuft er über `schluessel` von turned, mit Modus "turned",
 * und zählt zum Kostenlimit (entschieden 13.12.2026, eingeschränkt am 16.12.2026). Ist das Limit erreicht, wirft der
 * Aufruf `KostenlimitErreicht`, ohne Jev zu rufen (Ticket 436, entschieden am 23.12.2026 vom Gründer). Meldet Jev keine
 * Tokens, bleiben Tokens und Kosten leer.
 */
export function jevErstellen({
  schluessel,
  eigenerSchluessel,
  fetch = globalThis.fetch,
  protokoll,
  kostenlimit,
  jetzt = () => new Date(),
}: {
  /** Der Schlüssel von turned, fest oder bei jedem Aufruf neu gelesen (Ticket 261). null: keiner eingerichtet. */
  schluessel: string | (() => Promise<string | null>);
  /**
   * Der Jev-Schlüssel der Person, null ohne eigenen. Wirft er, etwa weil das Geheimnis fehlt, wirft der Aufruf: Er läuft
   * dann nicht still über turned, und der Entscheider fällt aufs Lehrmodell zurück.
   */
  eigenerSchluessel?: (personId: string) => Promise<string | null>;
  fetch?: typeof globalThis.fetch;
  protokoll?: Verbrauchsprotokoll;
  kostenlimit?: Kostenlimit | null;
  jetzt?: () => Date;
}): Jev {
  const vonTurned = async () => (typeof schluessel === "string" ? schluessel : await schluessel());
  const abrechnung = abrechnungErstellen({ protokoll, kostenlimit, jetzt });
  /** Fragt Jev und schreibt den Verbrauch fest. Gibt die Antwort ungeprüft zurück. */
  async function fragen(
    lage: string | Record<string, string>,
    questions: Record<string, unknown>,
    wer: Aufrufer,
    assets?: Record<string, unknown>,
  ): Promise<unknown> {
    const eigen = eigenerSchluessel ? await eigenerSchluessel(wer.personId) : null;
    const zugang = eigen ?? (await vonTurned());
    if (zugang === null) throw new Error("Kein Jev-Schlüssel eingerichtet");
    return abrechnung.aufrufen(
      { personId: wer.personId, eigen: eigen !== null },
      () => anfragen(fetch, zugang, lage, questions, assets),
      (roh) => {
        const { model, usage } = verbrauchSchema.parse(roh);
        const tokens = { eingabeTokens: usage?.input_tokens ?? null, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: usage?.output_tokens ?? null };
        const gemeldet = tokens.eingabeTokens !== null || tokens.ausgabeTokens !== null;
        return { anbieter: "typesafe", modell: model, zweck: "entscheider", sessionId: wer.sessionId, ...tokens, kostenDollar: gemeldet ? kostenBerechnen(tokens, JEV_PREIS) : null };
      },
    );
  }
  return {
    eingerichtet: async () => (await vonTurned()) !== null,
    eigener: async (personId) => (eigenerSchluessel ? (await eigenerSchluessel(personId)) !== null : false),
    bewerten: async (lage, aussagen, wer) => {
      const roh = await fragen(lage, Object.fromEntries(Object.entries(aussagen).map(([id, a]) => [id, { type: "noul", instructions: a }])), wer);
      const { answers } = bewertungSchema.parse(roh);
      const werte: Record<string, number> = {};
      for (const id of Object.keys(aussagen)) {
        const a = answers[id];
        if (!a) throw new Error(`Jev beantwortete "${id}" nicht`);
        werte[id] = a.noul;
      }
      return werte;
    },
    bildWaehlen: async (png, frage, wer) => {
      const roh = await fragen({ bild: "bild-1" }, wahlfragen({ frage }), wer, {
        "bild-1": { type: "image", format: "png", data_base64: Buffer.from(png).toString("base64") },
      });
      const a = antwortSchema.parse(roh).answers.frage;
      if (!a || !(a.choice in frage.optionen)) throw new Error(`Jev wählte keine der Optionen: ${a?.choice ?? "keine Antwort"}`);
      return { wahl: a.choice, wahrscheinlichkeiten: a.probabilities, konfidenz: a.confidence };
    },
    waehlen: async (lage, fragenDerLage, wer) => {
      const roh = await fragen(lage, wahlfragen(fragenDerLage), wer);
      const { answers } = antwortSchema.parse(roh);
      const wahlen: Record<string, Wahl> = {};
      for (const [id, f] of Object.entries(fragenDerLage)) {
        const a = answers[id];
        if (!a || !(a.choice in f.optionen)) throw new Error(`Jev wählte bei "${id}" keine der Optionen: ${a?.choice ?? "keine Antwort"}`);
        wahlen[id] = { wahl: a.choice, wahrscheinlichkeit: a.probabilities[a.choice] ?? 0, konfidenz: a.confidence };
      }
      return wahlen;
    },
  };
}
