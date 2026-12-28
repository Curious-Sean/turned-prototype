import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, isStepCount, Output, streamText, tool, wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";
import { z } from "zod";
import type { ChatGptErgebnis, ChatGptPunkt } from "../../shared/schemas";
import { AnbieterFehler, grundAus } from "../fehlergrund";
import type { Modellkatalog } from "./katalog";

// Turny über das ChatGPT-Abo der Person, Ticket 584, ADR 0014. Der Aufruf geht an die Responses API von OpenAI mit dem
// Token aus "Sign in with ChatGPT" statt mit einem API-Schlüssel. Dort gelten engere Regeln als mit Schlüssel, siehe
// developers.openai.com/siwc/token-sharing-open-source, Seiten models-and-inference, preview-limitations und
// errors-and-recovery (abgerufen am 27.12.2026).
//
// `anfrageAnpassen` ist nach `chatGPTPayload` aus LearnHarness gebaut (src/agent/chatgpt-stream.ts, Commit b7b325f,
// https://github.com/amosblomqvist/learnharness, AGPL-3.0): die Liste erlaubter Felder, die Rolle "developer" und die
// Werkzeuge in einem Namensraum.

/** Was der Selbsttest über ein Modell ergab. "unklar" sperrt nichts ausser der festen Antwortform. */
export type Faehigkeiten = Partial<Record<ChatGptPunkt, ChatGptErgebnis["geht"]>>;

export interface ChatGptAnschluss {
  /** `fetch` mit dem gültigen Token der Person. Das Modul `chatgpt-zugang` erneuert es dabei. */
  fetch: (eingabe: string | URL | Request, init?: RequestInit) => Promise<Response>;
  faehigkeiten: Faehigkeiten;
}

/** Die Felder, die Turned an OpenAI schickt. Alle übrigen lehnt OpenAI über das Abo ab oder dokumentiert sie nicht. */
const ERLAUBTE_FELDER = ["instructions", "reasoning", "include", "text", "tools", "tool_choice", "parallel_tool_calls", "prompt_cache_key"];

function anfrageAnpassen(roh: string): string {
  const anfrage = JSON.parse(roh) as Record<string, unknown>;
  const neu: Record<string, unknown> = { model: anfrage.model, store: false, stream: true };
  for (const feld of ERLAUBTE_FELDER) if (anfrage[feld] !== undefined) neu[feld] = anfrage[feld];
  const eingabe = Array.isArray(anfrage.input) ? (anfrage.input as Record<string, unknown>[]) : [];
  neu.input = eingabe.map((e) => (e.role === "system" ? { ...e, role: "developer" } : e));
  return JSON.stringify(neu);
}

const fehlerkoerper = z.object({
  detail: z.string().optional(),
  error: z.object({ message: z.string().nullish(), code: z.string().nullish(), param: z.string().nullish() }).optional(),
});

/** Bringt beide Fehlerformen von OpenAI, `{"detail": …}` und `{"error": …}`, in die Form, die das AI SDK liest. */
async function fehlerLesbar(antwort: Response): Promise<Response> {
  const text = await antwort.text();
  let koerper: z.infer<typeof fehlerkoerper> = {};
  try {
    koerper = fehlerkoerper.parse(JSON.parse(text));
  } catch {
    // Kein JSON in bekannter Form, etwa eine Seite eines Zwischenservers. Ihr Inhalt hilft der Person nicht.
  }
  const zusatz = [koerper.error?.code, koerper.error?.param, antwort.headers.get("x-request-id")].filter(Boolean).join(", ");
  const meldung = koerper.error?.message ?? koerper.detail ?? `HTTP ${String(antwort.status)} ohne Begründung`;
  const error = { message: zusatz ? `${meldung} (${zusatz})` : meldung, code: koerper.error?.code ?? null };
  return Response.json({ error }, { status: antwort.status });
}

/** Ein Fehler, den eine Wiederholung nicht behebt, etwa die erreichte Nutzungsgrenze. Das AI SDK wiederholt ihn sonst. */
function endgueltig(fehler: unknown): unknown {
  if (!APICallError.isInstance(fehler) || !fehler.isRetryable) return fehler;
  const code = /subscription_sharing_\w+/.exec(fehler.message)?.[0];
  if (!code || code.endsWith("_unavailable")) return fehler;
  return new APICallError({
    message: fehler.message,
    url: fehler.url,
    requestBodyValues: {},
    ...(fehler.statusCode === undefined ? {} : { statusCode: fehler.statusCode }),
    isRetryable: false,
  });
}

const NAMENSRAUM = { name: "turned", description: "Werkzeuge der Lernplattform Turned" };

const nachRegelnDesAbos: LanguageModelMiddleware = {
  specificationVersion: "v4",
  transformParams: ({ params }) => {
    const { toolChoice, tools } = params;
    // OpenAI nennt für den Namensraum keinen Weg, ein einzelnes Werkzeug zu verlangen. Darum bleibt nur dieses übrig.
    const verlangt = toolChoice?.type === "tool" ? toolChoice.toolName : null;
    const werkzeuge = tools
      ?.filter((t) => verlangt === null || t.name === verlangt)
      .map((t) => (t.type === "function" ? { ...t, providerOptions: { ...t.providerOptions, openai: { ...t.providerOptions?.openai, namespace: NAMENSRAUM } } } : t));
    return Promise.resolve({
      ...params,
      ...(werkzeuge ? { tools: werkzeuge } : {}),
      ...(verlangt === null ? {} : { toolChoice: { type: "required" as const } }),
      providerOptions: { ...params.providerOptions, openai: { ...params.providerOptions?.openai, store: false } },
    });
  },
  wrapStream: async ({ doStream }) => {
    let ergebnis: Awaited<ReturnType<typeof doStream>>;
    try {
      ergebnis = await doStream();
    } catch (fehler) {
      throw endgueltig(fehler);
    }
    type Teil = typeof ergebnis.stream extends ReadableStream<infer T> ? T : never;
    return {
      ...ergebnis,
      stream: ergebnis.stream.pipeThrough(
        new TransformStream<Teil, Teil>({
          transform(teil, steuerung) {
            // Nur `response.completed` zählt als Erfolg. Bricht der Stream vorher ab, nennt das AI SDK den Grund "interrupted".
            if (teil.type === "finish" && teil.finishReason.unified === "interrupted") {
              steuerung.enqueue({ type: "error", error: new Error("Die Antwort von OpenAI brach ab.") });
            }
            steuerung.enqueue(teil);
          },
        }),
      ),
    };
  },
};

export function chatgptModell(anschluss: Pick<ChatGptAnschluss, "fetch">, modell: string): LanguageModel {
  const openai = createOpenAI({
    // Der Anschluss setzt das Token selbst ein. Ein Schlüssel aus OPENAI_API_KEY darf hier nie einspringen.
    apiKey: "chatgpt",
    baseURL: "https://api.openai.com/v1",
    fetch: async (adresse, init) => {
      if (typeof init?.body !== "string") throw new Error("Anfrage an ChatGPT ohne lesbaren Inhalt");
      const antwort = await anschluss.fetch(adresse, { ...init, body: anfrageAnpassen(init.body) });
      return antwort.ok ? antwort : fehlerLesbar(antwort);
    },
  });
  return wrapLanguageModel({ model: openai.responses(modell), middleware: nachRegelnDesAbos });
}

/**
 * Was das Gateway über die Modelle im Abo wissen muss. OpenAI nennt in der Modellliste weder Preis noch Fähigkeiten, darum
 * gilt der Selbsttest. `kontext` und `ausgabe`: vorsichtige Werte wie bei Claude Code.
 */
export function chatgptKatalog(f: Faehigkeiten): Pick<Modellkatalog, "preis" | "strukturiert" | "werkzeuge" | "grenzen" | "ton" | "bilder"> {
  return {
    preis: () => undefined,
    strukturiert: () => f.form === "ja",
    werkzeuge: () => f.werkzeuge !== "nein",
    grenzen: () => ({ ausgabe: 32_000, kontext: 200_000 }),
    ton: () => false,
    bilder: () => f.bild !== "nein",
  };
}

/** Ein rotes Quadrat, 64 mal 64 Pixel. */
const ROTES_BILD = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsItw/dMZxQi+hcEKLNO+FgEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQGBywLQTQDx3uY1cQAAAABJRU5ErkJggg==";

/** Der Aufruf kam durch, aber die Antwort passt nicht. Das zählt als "nein". */
class Unpassend extends Error {}

type Probe = (model: LanguageModel) => Promise<void>;

async function lauf(ergebnis: { stream: AsyncIterable<{ type: string; error?: unknown }> }): Promise<void> {
  for await (const teil of ergebnis.stream) {
    if (teil.type === "error") throw teil.error;
  }
}

const PROBEN: Record<ChatGptPunkt, Probe> = {
  text: async (model) => {
    const e = streamText({ model, prompt: "Antworte nur mit OK.", maxRetries: 0, onError: () => undefined });
    await lauf(e);
    if ((await e.text).trim() === "") throw new Unpassend("Die Antwort war leer.");
  },
  form: async (model) => {
    const schema = z.object({ tage: z.number() });
    const e = streamText({ model, prompt: "Wie viele Tage hat eine Woche?", output: Output.object({ schema }), maxRetries: 0, onError: () => undefined });
    await lauf(e);
    const text = await e.text;
    try {
      schema.parse(JSON.parse(text));
    } catch {
      throw new Unpassend(`Die Antwort hält die Form nicht ein: ${text.slice(0, 200)}`);
    }
  },
  werkzeuge: async (model) => {
    const gerufen: string[] = [];
    const raumnummer = tool({
      description: "Nennt die Raumnummer einer Vorlesung.",
      inputSchema: z.object({ vorlesung: z.string() }),
      execute: ({ vorlesung }) => {
        gerufen.push(vorlesung);
        return Promise.resolve("Raum 204");
      },
    });
    const e = streamText({
      model,
      prompt: "In welchem Raum ist die Vorlesung Anatomie? Schlag mit dem Werkzeug nach und antworte mit der Raumnummer.",
      tools: { raumnummer },
      stopWhen: isStepCount(3),
      maxRetries: 0,
      onError: () => undefined,
    });
    await lauf(e);
    if (gerufen.length === 0) throw new Unpassend("Das Modell rief das Werkzeug nicht auf.");
    if ((await e.text).trim() === "") throw new Unpassend("Nach dem Werkzeug kam keine Antwort.");
  },
  bild: async (model) => {
    const e = streamText({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Welche Farbe hat das Quadrat? Antworte auf Deutsch mit einem Wort." },
            { type: "file", data: ROTES_BILD, mediaType: "image/png" },
          ],
        },
      ],
      maxRetries: 0,
      onError: () => undefined,
    });
    await lauf(e);
    const text = await e.text;
    if (!/rot|red/i.test(text)) throw new Unpassend(`Das Modell erkennt das Testbild nicht: ${text.slice(0, 200)}`);
  },
};

/** Lehnt OpenAI genau diese Anfrage ab? Nutzungsgrenze, Störung oder fehlendes Netz sagen nichts über die Fähigkeit. */
function abgelehnt(fehler: unknown): boolean {
  return fehler instanceof Unpassend || (APICallError.isInstance(fehler) && [400, 403, 404, 422].includes(fehler.statusCode ?? 0));
}

/**
 * Der Selbsttest nach der Anmeldung: vier kurze Aufrufe mit festem Inhalt, ohne Daten der Person. Geht schon Text nicht,
 * bleiben die übrigen Punkte ungeprüft.
 */
export async function chatgptPruefen(anschluss: Pick<ChatGptAnschluss, "fetch">, modell: string): Promise<ChatGptErgebnis[]> {
  const model = chatgptModell(anschluss, modell);
  const pruefen = async (punkt: ChatGptPunkt): Promise<ChatGptErgebnis> => {
    try {
      await PROBEN[punkt](model);
      return { modell, punkt, geht: "ja", meldung: null };
    } catch (fehler) {
      const { wortlaut, status } = grundAus(fehler);
      // Eine abgelaufene Anmeldung ist kein HTTP-Fehler dieser Anfrage, `AnbieterFehler` trägt dann keinen Status.
      const meldung = status === undefined || fehler instanceof AnbieterFehler ? wortlaut : `HTTP ${String(status)}: ${wortlaut}`;
      return { modell, punkt, geht: abgelehnt(fehler) ? "nein" : "unklar", meldung };
    }
  };
  const text = await pruefen("text");
  const uebrige: ChatGptPunkt[] = ["form", "werkzeuge", "bild"];
  if (text.geht !== "ja") return [text, ...uebrige.map((punkt) => ({ modell, punkt, geht: "unklar" as const, meldung: text.meldung }))];
  const ergebnisse = [text];
  for (const punkt of uebrige) ergebnisse.push(await pruefen(punkt));
  return ergebnisse;
}
