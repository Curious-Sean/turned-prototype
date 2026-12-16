import { z } from "zod";
import type { Verbrauchsprotokoll } from "./gateway";
import { kostenBerechnen, type Preis } from "./gateway/katalog";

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

/** Für wen Jev wählt. Jeder Aufruf steht mit Tokens und Kosten im Verbrauch dieser Person (Ticket 133). */
export interface Aufrufer {
  personId: string;
  sessionId: string;
}

export interface Jev {
  /** Stellt alle Fragen zur selben Lage in einer Anfrage. Wirft bei einem Fehler der API oder einer fremden Wahl. */
  waehlen: (lage: string, fragen: Record<string, Wahlfrage>, wer: Aufrufer) => Promise<Record<string, Wahl>>;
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

/** Schickt eine Anfrage an Jev und gibt die Antwort ungeprüft zurück. Wirft bei einer Antwort ausser HTTP 200. */
async function anfragen(
  fetch: typeof globalThis.fetch,
  schluessel: string,
  lage: string,
  fragen: Record<string, Wahlfrage>,
): Promise<unknown> {
  const questions = Object.fromEntries(
    Object.entries(fragen).map(([id, f]) => [id, { type: "choice", instructions: f.anweisung, criteria: f.optionen }]),
  );
  const antwort = await fetch(JEV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${schluessel}`, "Content-Type": "application/json" },
    body: JSON.stringify({ state: lage, model: JEV_MODELL, questions }),
    signal: AbortSignal.timeout(ZEITGRENZE_MS),
  });
  const text = await antwort.text();
  if (antwort.status !== 200) throw new Error(`Jev antwortete mit HTTP ${String(antwort.status)}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/**
 * Der Prüfaufruf beim Speichern eines Jev-Schlüssels der Person (Ticket 202): eine feste Frage ohne Inhalte der Person.
 * Wirft, wenn TypeSafe den Schlüssel ablehnt. Er steht nicht in `tokenverbrauch`, wie der Prüfaufruf in Ticket 51.
 */
export async function jevPruefen(schluessel: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<void> {
  await anfragen(fetch, schluessel, "Prüfaufruf von turned.", {
    pruefung: { anweisung: "Antworte mit ok.", optionen: { ok: "Immer diese Option.", nein: "Nie diese Option." } },
  });
}

/**
 * `protokoll` schreibt jeden beantworteten Aufruf in `tokenverbrauch`, als Anbieter "typesafe" mit Zweck "entscheider".
 * Hat die Person einen eigenen Jev-Schlüssel (`eigenerSchluessel`, Ticket 202), läuft der Aufruf darüber, mit Modus
 * "eigenerSchluessel", und zählt nicht zum Kostenlimit. Sonst läuft er über `schluessel` von turned, mit Modus "turned",
 * und zählt zum Kostenlimit (entschieden 13.12.2026, eingeschränkt am 16.12.2026). Meldet Jev keine Tokens, bleiben
 * Tokens und Kosten leer.
 */
export function jevErstellen({
  schluessel,
  eigenerSchluessel,
  fetch = globalThis.fetch,
  protokoll,
  jetzt = () => new Date(),
}: {
  schluessel: string;
  /**
   * Der Jev-Schlüssel der Person, null ohne eigenen. Wirft er, etwa weil das Geheimnis fehlt, wirft der Aufruf: Er läuft
   * dann nicht still über turned, und der Entscheider fällt aufs Lehrmodell zurück.
   */
  eigenerSchluessel?: (personId: string) => Promise<string | null>;
  fetch?: typeof globalThis.fetch;
  protokoll?: Verbrauchsprotokoll;
  jetzt?: () => Date;
}): Jev {
  return {
    waehlen: async (lage, fragen, wer) => {
      const eigen = eigenerSchluessel ? await eigenerSchluessel(wer.personId) : null;
      const roh = await anfragen(fetch, eigen ?? schluessel, lage, fragen);
      if (protokoll) {
        const { model, usage } = verbrauchSchema.parse(roh);
        const tokens = { eingabeTokens: usage?.input_tokens ?? null, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: usage?.output_tokens ?? null };
        const gemeldet = tokens.eingabeTokens !== null || tokens.ausgabeTokens !== null;
        await protokoll(
          wer.personId,
          {
            anbieter: "typesafe",
            modell: model,
            zweck: "entscheider",
            sessionId: wer.sessionId,
            ...tokens,
            kostenDollar: gemeldet ? kostenBerechnen(tokens, JEV_PREIS) : null,
            modus: eigen === null ? "turned" : "eigenerSchluessel",
            zeitpunkt: jetzt(),
          },
          null,
        );
      }
      const { answers } = antwortSchema.parse(roh);
      const wahlen: Record<string, Wahl> = {};
      for (const [id, f] of Object.entries(fragen)) {
        const a = answers[id];
        if (!a || !(a.choice in f.optionen)) throw new Error(`Jev wählte bei "${id}" keine der Optionen: ${a?.choice ?? "keine Antwort"}`);
        wahlen[id] = { wahl: a.choice, wahrscheinlichkeit: a.probabilities[a.choice] ?? 0, konfidenz: a.confidence };
      }
      return wahlen;
    },
  };
}
