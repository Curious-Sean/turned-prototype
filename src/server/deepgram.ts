import { z } from "zod";
import { abrechnungErstellen } from "./abrechnung";
import type { Verbrauchsprotokoll } from "./gateway";
import type { Kostenlimit } from "./gateway/kostenlimit";
import { schluesselSchwaerzen } from "./verschluesselung";

// Umschrift des Mikrofons über Deepgram, Ticket 203 (entschieden am 15.12.2026 vom Gründer). Ohne eigenen Schlüssel der
// Person läuft sie über DEEPGRAM_API_KEY von turned und zählt zum Kostenlimit; mit eigenem Schlüssel darüber, ohne Limit
// (entschieden am 16.12.2026, Option A). Siehe 01-architektur.md, "Eigener Schlüssel", und 05-transparenz-datenschutz.md.

export const DEEPGRAM_URL = "https://api.deepgram.com/v1/listen";
/**
 * Nova-3 mit `language=multi`: erkennt Deutsch und Englisch, auch gemischt in einem Satz, etwa englische Fachbegriffe in
 * deutscher Rede. Die Sprache der Oberfläche sagt nichts über die gesprochene Sprache.
 */
export const DEEPGRAM_MODELL = "nova-3";
const DEEPGRAM_SPRACHE = "multi";
/**
 * Dollar pro Minute Aufnahme: Nova-3 Multilingual, vorab aufgenommen, Pay as you go, laut deepgram.com/pricing, gelesen am
 * 16.12.2026. Deepgram rechnet pro Sekunde ab, ohne Aufrunden. Die Antwort nennt keinen Preis, nur die Dauer. Ändert
 * Deepgram den Preis, muss jemand die Konstante von Hand nachführen.
 */
export const DEEPGRAM_PREIS_PRO_MINUTE = 0.0052;
/** Wartezeit auf die Umschrift. Eine Aufnahme dauert höchstens 5 Minuten. Startwert ohne Evidenz. */
const ZEITGRENZE_MS = 60_000;

/**
 * Feste Angaben jeder Anfrage. `mip_opt_out=true`: Deepgram nutzt die Aufnahme nicht für sein Model Improvement Program
 * und behält sie nur, solange es sie verarbeitet (developers.deepgram.com, "Model Improvement Partnership Program"). Laut
 * Changelog vom 05.03.2026 ändert der Austritt die Preise für Pay as you go nicht.
 */
function adresse(): string {
  const url = new URL(DEEPGRAM_URL);
  url.searchParams.set("model", DEEPGRAM_MODELL);
  url.searchParams.set("language", DEEPGRAM_SPRACHE);
  url.searchParams.set("smart_format", "true");
  url.searchParams.set("mip_opt_out", "true");
  return url.toString();
}

/** Eine Tonaufnahme, wie die Oberfläche sie schickt. */
export interface Ton {
  daten: Uint8Array<ArrayBuffer>;
  mediaType: string;
}

/** Deepgram hat nicht oder mit einem Fehler geantwortet. `message` nennt den Grund, die Person sieht ihn. */
export class DeepgramFehler extends Error {
  override name = "DeepgramFehler";
}

/** Weder turned noch die Person hat einen Deepgram-Schlüssel. Kein Aufruf ging an Deepgram. */
export class KeinDeepgramSchluessel extends Error {
  override name = "KeinDeepgramSchluessel";
}

export interface Umschreiber {
  /**
   * Schreibt die Aufnahme um und gibt den Text zurück, leer, wenn nichts zu verstehen war. Wirft `KostenlimitErreicht`,
   * `KeinDeepgramSchluessel` oder `DeepgramFehler`, und was `eigenerSchluessel` wirft.
   */
  umschreiben: (ton: Ton, personId: string) => Promise<string>;
}

const fehlerSchema = z.object({ err_msg: z.string().optional(), err_code: z.string().optional() }).catch({});

const antwortSchema = z.object({
  metadata: z.object({ duration: z.number().nonnegative().nullish().catch(null) }).nullish().catch(null),
  results: z.object({
    channels: z.array(z.object({ alternatives: z.array(z.object({ transcript: z.string() })) })),
  }),
});

/** Schickt die Aufnahme an Deepgram. Wirft `DeepgramFehler` mit dem Grund, wenn Deepgram nicht mit HTTP 200 antwortet. */
async function anfragen(fetch: typeof globalThis.fetch, schluessel: string, ton: Ton): Promise<z.infer<typeof antwortSchema>> {
  let antwort: Response;
  try {
    antwort = await fetch(adresse(), {
      method: "POST",
      headers: { Authorization: `Token ${schluessel}`, "Content-Type": ton.mediaType },
      body: ton.daten,
      signal: AbortSignal.timeout(ZEITGRENZE_MS),
    });
  } catch (fehler) {
    throw new DeepgramFehler(`Deepgram nicht erreichbar: ${schluesselSchwaerzen(fehler instanceof Error ? fehler.message : String(fehler), schluessel)}`);
  }
  const text = schluesselSchwaerzen(await antwort.text(), schluessel);
  if (antwort.status !== 200) {
    let grund: string;
    try {
      const f = fehlerSchema.parse(JSON.parse(text));
      grund = f.err_msg ?? f.err_code ?? text.slice(0, 300);
    } catch {
      grund = text.slice(0, 300);
    }
    throw new DeepgramFehler(`Deepgram antwortete mit HTTP ${String(antwort.status)}: ${grund}`);
  }
  try {
    return antwortSchema.parse(JSON.parse(text));
  } catch {
    throw new DeepgramFehler("Deepgram antwortete in unbekannter Form.");
  }
}

/** Eine halbe Sekunde Stille als WAV, 16 kHz, Mono, 16 Bit: der Inhalt des Prüfaufrufs, ohne Daten der Person. */
function stilleWav(): Uint8Array<ArrayBuffer> {
  const abtastwerte = 8000;
  const daten = abtastwerte * 2;
  const puffer = new ArrayBuffer(44 + daten);
  const v = new DataView(puffer);
  const text = (stelle: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(stelle + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  v.setUint32(4, 36 + daten, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, daten, true);
  return new Uint8Array(puffer);
}

/**
 * Der Prüfaufruf beim Speichern eines Deepgram-Schlüssels der Person: eine halbe Sekunde Stille, also keine Daten der
 * Person. Er prüft genau das Recht, das die Umschrift braucht. Wirft, wenn Deepgram den Schlüssel ablehnt. Er steht nicht
 * in `tokenverbrauch`, wie die Prüfaufrufe in Ticket 51 und 202.
 */
export async function deepgramPruefen(schluessel: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<void> {
  await anfragen(fetch, schluessel, { daten: stilleWav(), mediaType: "audio/wav" });
}

/**
 * `schluessel`: DEEPGRAM_API_KEY von turned, null ohne. `eigenerSchluessel`: der Schlüssel der Person, null ohne. Wirft
 * er, etwa weil SCHLUESSEL_GEHEIMNIS fehlt, wirft die Umschrift: Sie läuft dann nicht still über turned.
 * `protokoll` schreibt jede beantwortete Umschrift in `tokenverbrauch`, als Anbieter "deepgram" mit der Dauer der
 * Aufnahme in `tonSekunden` und ohne Tokens. `kostenlimit` prüft nur Aufrufe über den Schlüssel von turned.
 */
export function deepgramErstellen({
  schluessel,
  eigenerSchluessel,
  fetch = globalThis.fetch,
  protokoll,
  kostenlimit,
  jetzt = () => new Date(),
}: {
  /** Der Schlüssel von turned, fest oder bei jedem Aufruf neu gelesen (Ticket 261). null: keiner eingerichtet. */
  schluessel: string | null | (() => Promise<string | null>);
  eigenerSchluessel?: (personId: string) => Promise<string | null>;
  fetch?: typeof globalThis.fetch;
  protokoll?: Verbrauchsprotokoll;
  kostenlimit?: Kostenlimit;
  jetzt?: () => Date;
}): Umschreiber {
  const abrechnung = abrechnungErstellen({ protokoll, kostenlimit, jetzt });
  return {
    umschreiben: async (ton, personId) => {
      const eigen = eigenerSchluessel ? await eigenerSchluessel(personId) : null;
      const zugang = eigen ?? (typeof schluessel === "function" ? await schluessel() : schluessel);
      if (zugang === null) {
        throw new KeinDeepgramSchluessel("Kein Deepgram-Schlüssel: weder auf der Seite Modelle noch in DEEPGRAM_API_KEY, und die Person hat keinen eigenen.");
      }
      const antwort = await abrechnung.aufrufen(
        { personId, eigen: eigen !== null },
        () => anfragen(fetch, zugang, ton),
        (a) => {
          const sekunden = a.metadata?.duration ?? null;
          return {
            anbieter: "deepgram",
            modell: DEEPGRAM_MODELL,
            zweck: "umschrift",
            sessionId: null,
            tonSekunden: sekunden,
            kostenDollar: sekunden === null ? null : (sekunden / 60) * DEEPGRAM_PREIS_PRO_MINUTE,
          };
        },
      );
      return antwort.results.channels
        .map((k) => k.alternatives[0]?.transcript ?? "")
        .join(" ")
        .trim();
    },
  };
}
