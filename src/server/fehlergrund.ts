import { randomBytes } from "node:crypto";
import { APICallError, RetryError } from "ai";
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { fehlerSchema, type Fehler, type Fehlergrund, type Fehlerherkunft, type Modellquelle } from "../shared/schemas";

// Ticket 333, entschieden am 21.12.2026 vom Gründer: ein Weg für alle Fehler. Jede Fehlerantwort trägt einen Grund mit
// Herkunft, Wortlaut der Ursache und ID. Kein Filter nach Inhalten: Die Person sieht nur ihre eigenen Fehler. Einzige
// Ausnahme sind Zeichenfolgen, die wie ein API-Schlüssel aussehen.

/** Die Namen der Anbieter, wie die Oberfläche sie in "OpenRouter meldet: …" zeigt. */
const ANBIETER_NAME: Record<Modellquelle, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral",
  google: "Google",
  openrouter: "OpenRouter",
  lokal: "LLM-Server",
};

/**
 * Ein Aufruf beim Anbieter eines Sprachmodells ist gescheitert. Das Gateway wirft ihn mit Anbieter, Modell, HTTP-Status
 * und Meldung des Anbieters. `status` fehlt, wenn keine Antwort kam, etwa ohne Netz, oder der Anbieter den Fehler im
 * Stream meldet.
 */
export class AnbieterFehler extends Error {
  override name = "AnbieterFehler";
  constructor(
    readonly anbieter: Modellquelle,
    readonly modell: string,
    readonly status: number | undefined,
    meldung: string,
    optionen?: { cause?: unknown },
  ) {
    super(meldung, optionen);
  }
}

/**
 * Zeichenfolgen, die wie ein API-Schlüssel aussehen: mit bekannter Vorsilbe wie `sk-`, `tvly-` oder `AIza`, nach
 * "Bearer", oder 32 und mehr Buchstaben und Ziffern am Stück, wie bei Deepgram, Cohere und Mistral. UUIDs bleiben, ihre
 * Bindestriche trennen sie in kürzere Stücke. Dazu JSON Web Tokens, wie OpenAI sie bei der Anmeldung mit ChatGPT
 * ausstellt (Ticket 584).
 */
const SCHLUESSELARTIG = [
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*/g,
  /\b(?:sk|pk|rk|tvly|gsk|xai|sk-ant|sk-or)-[A-Za-z0-9_-]{12,}/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b[A-Za-z0-9]{32,}\b/g,
];

/** Ersetzt alles, was wie ein API-Schlüssel aussieht, durch "…". */
export function schluesselSchwaerzen(text: string): string {
  return SCHLUESSELARTIG.reduce((t, muster) => t.replace(muster, (_, bearer: unknown) => (typeof bearer === "string" ? `${bearer}…` : "…")), text);
}

/** Eine kurze ID, unter der ein Fehler im Protokoll steht und die die Person in einer Meldung mitschickt. */
export function fehlerId(): string {
  return randomBytes(4).toString("hex");
}

/** Der Wortlaut eines geworfenen Werts, auch wenn er kein `Error` ist, etwa ein Objekt aus dem Stream des Anbieters. */
export function wortlautVon(fehler: unknown): string {
  if (fehler instanceof Error) return fehler.message;
  if (typeof fehler === "string") return fehler;
  if (typeof fehler === "object" && fehler !== null) {
    const innen = "error" in fehler ? fehler.error : fehler;
    if (typeof innen === "object" && innen !== null && "message" in innen && typeof innen.message === "string") return innen.message;
    try {
      return JSON.stringify(fehler);
    } catch {
      return Object.prototype.toString.call(fehler);
    }
  }
  return String(fehler);
}

/** Ob ein Fehler ohne Antwort auf fehlendes Netz deutet: Node meldet dann etwa "fetch failed" oder ECONNREFUSED. */
function ohneVerbindung(fehler: unknown): boolean {
  const kette: string[] = [];
  let f: unknown = fehler;
  for (let tiefe = 0; tiefe < 4 && f; tiefe++) {
    kette.push(wortlautVon(f), typeof f === "object" && "code" in f ? String(f.code) : "");
    f = f instanceof Error ? f.cause : undefined;
  }
  return /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_|socket hang up|network/i.test(kette.join(" "));
}

/**
 * Der Grund eines geworfenen Fehlers: Herkunft nach Art des Fehlers, Wortlaut ohne Schlüssel, neue ID. Fehler der Anbieter
 * behalten Anbieter, Modell und HTTP-Status. Was keiner Art entspricht, gilt als Fehler in Turned.
 */
export function grundAus(fehler: unknown): Fehlergrund {
  const id = fehlerId();
  const grund = (herkunft: Fehlerherkunft, wortlaut: string, mehr: Partial<Fehlergrund> = {}): Fehlergrund => ({
    herkunft,
    ...mehr,
    wortlaut: schluesselSchwaerzen(wortlaut),
    id,
  });
  if (fehler instanceof AnbieterFehler) {
    const mehr = { quelle: ANBIETER_NAME[fehler.anbieter], modell: fehler.modell, ...(fehler.status === undefined ? {} : { status: fehler.status }) };
    // Ticket 634: Der Modellserver der Person, meist auf diesem Rechner. Ein Hinweis auf das Internet führte in die Irre.
    if (fehler.anbieter === "lokal" && fehler.status === undefined && ohneVerbindung(fehler)) return grund("anbieter", "Der Modellserver antwortet nicht. Läuft er?", mehr);
    return grund(fehler.status === undefined && ohneVerbindung(fehler) ? "netz" : "anbieter", fehler.message, mehr);
  }
  if (RetryError.isInstance(fehler)) return grundAus(fehler.lastError);
  if (APICallError.isInstance(fehler)) {
    if (fehler.statusCode === undefined && ohneVerbindung(fehler)) return grund("netz", fehler.message);
    return grund("anbieter", fehler.message, fehler.statusCode === undefined ? {} : { status: fehler.statusCode });
  }
  const name = fehler instanceof Error ? fehler.name : "";
  // Der Anbieter lehnt die Bilder ab, das Modell hält die Form zweimal nicht ein: Ursache beim Modell, nicht in Turned.
  if (name === "BilderAbgelehnt" || name === "FormFehler") return grund("anbieter", wortlautVon(fehler));
  if (name === "WebsucheFehler") return grund("websuche", wortlautVon(fehler));
  if (name === "DeepgramFehler") return grund("spracherkennung", wortlautVon(fehler), { quelle: "Deepgram" });
  if (name === "UmschriftFehler") return grund("spracherkennung", wortlautVon(fehler));
  if (name === "CohereFehler") return grund("anbieter", wortlautVon(fehler), { quelle: "Cohere" });
  if (ohneVerbindung(fehler)) return grund("netz", wortlautVon(fehler));
  return grund("turned", wortlautVon(fehler));
}

/** Schreibt ID, Uhrzeit, was scheiterte und den Fehlerverlauf ins Protokoll. Der Verlauf ohne Schlüssel. */
export function fehlerProtokollieren(grund: Fehlergrund, was: string, fehler?: unknown): void {
  const verlauf = fehler instanceof Error ? (fehler.stack ?? fehler.message) : fehler === undefined ? grund.wortlaut : wortlautVon(fehler);
  console.error(`[Fehler ${grund.id}] ${new Date().toISOString()} ${was}: ${schluesselSchwaerzen(verlauf)}`);
}

/** Der Grund eines geworfenen Fehlers, dabei ins Protokoll geschrieben. `was`: was scheiterte, etwa "Turny konnte nicht planen". */
export function fehlerMelden(was: string, fehler: unknown): Fehlergrund {
  const grund = grundAus(fehler);
  fehlerProtokollieren(grund, was, fehler);
  return grund;
}

/** Die Herkunft einer Fehlerantwort ohne geworfenen Fehler: nach Code, sonst 4xx die Eingabe, 5xx Turned. */
function herkunftNachCode(code: Fehler["code"] | undefined, status: number): Fehlerherkunft {
  if (code === "websuche_fehler" || code === "keine_websuche") return "websuche";
  if (code === "umschrift_fehler") return "spracherkennung";
  return status < 500 ? "eingabe" : "turned";
}

/**
 * Mitte für alle Wege unter /api: Ergänzt jede Fehlerantwort als JSON um den Grund, wenn die Route keinen setzt. Der
 * Wortlaut ist die `meldung` der Route oder ihr Code. Antworten ab 500 kommen mit ID ins Protokoll.
 */
export const fehlerform: MiddlewareHandler = async (c, next) => {
  await next();
  const res = c.res;
  if (res.status < 400 || !res.headers.get("content-type")?.includes("application/json")) return;
  const inhalt: unknown = await res.clone().json().catch(() => null);
  const geprueft = fehlerSchema.safeParse(inhalt);
  if (!geprueft.success || geprueft.data.grund) return;
  const { code, meldung } = geprueft.data;
  const grund: Fehlergrund = {
    herkunft: herkunftNachCode(code, res.status),
    wortlaut: schluesselSchwaerzen(meldung ?? code),
    id: fehlerId(),
  };
  if (res.status >= 500) fehlerProtokollieren(grund, `${c.req.method} ${c.req.path} ${String(res.status)}`);
  const kopf = new Headers(res.headers);
  kopf.delete("content-length");
  c.res = new Response(JSON.stringify({ ...geprueft.data, grund }), { status: res.status, headers: kopf });
};

/**
 * Fängt, was keine Route abfängt: Protokoll mit ID, Uhrzeit und Verlauf, Antwort 500 mit dem Grund. Eine `HTTPException`
 * von Hono, etwa die Grössengrenze, behält ihre Antwort, die Mitte `fehlerform` ergänzt dann den Grund.
 */
export function unerwarteterFehler(fehler: Error, c: Context): Response {
  if (fehler instanceof HTTPException) return fehler.getResponse();
  const grund = fehlerMelden(`${c.req.method} ${c.req.path}`, fehler);
  return c.json<Fehler>({ code: "unerwartet", grund }, 500);
}
