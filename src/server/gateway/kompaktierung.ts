import { APICallError } from "ai";
import { alsVerweis } from "../materialtext";
import type { VerlaufsEintrag } from "./index";

// Kompaktierung, Ticket 34. Siehe 01-architektur.md, "Kompaktierung". Das Gateway ruft sie auf; hier steht, was ohne
// Modell geht: wann der Kontext zu lang ist, wo der Schnitt liegt, was im Wortlaut bleibt und was ein Verweis wird.

/**
 * So viele geschätzte Tokens am Ende des Verlaufs bleiben unverändert, mindestens aber die letzte Nachricht. Wert
 * `keepRecentTokens` aus pi (github.com/badlogic/pi-mono, packages/coding-agent/src/core/compaction/compaction.ts),
 * Startwert ohne eigene Messung.
 */
const BLEIBT_AM_ENDE_TOKENS = 20_000;

/** Ticket 634: Beginnt die Kompaktierung früh, bleibt höchstens ein Viertel stehen, sonst gewänne sie keinen Platz. */
export function bleibtAmEnde(ab: number): number {
  return Math.min(BLEIBT_AM_ENDE_TOKENS, Math.floor(ab / 4));
}

/**
 * Meldungen "Kontext zu lang" der fünf Anbieter von turned, nach pi (packages/ai/src/utils/overflow.ts, Commit e2e8a4f
 * vom 30.11.2026). Beispiele: Anthropic "prompt is too long: 213462 tokens > 200000 maximum", OpenAI "Your input exceeds
 * the context window of this model", Google "The input token count (1196265) exceeds the maximum number of tokens
 * allowed", Mistral "Prompt contains X tokens ... too large for model with Y maximum context length", OpenRouter "This
 * endpoint's maximum context length is X tokens".
 */
const ZU_LANG = [
  /prompt (?:is )?too long/i,
  /(?<![a-z0-9_])request_too_large(?![a-z0-9_])/i,
  /exceeds the context window/i,
  /input token count.*exceeds the maximum/i,
  /too large for model with \d+ maximum context length/i,
  /maximum context length is \d+ tokens/i,
  /context[_ ]length[_ ]exceeded/i,
  // Ticket 634: llama.cpp und LM Studio, nach derselben Quelle.
  /exceeds the available context size/i,
  /greater than the context length/i,
];

/** Ratenlimits klingen ähnlich, sind aber kein zu langer Kontext. */
const KEIN_ZU_LANG = [/rate limit/i, /too many requests/i];

/** Lehnt der Anbieter die Anfrage ab, weil der Kontext zu lang ist? HTTP 413 heisst das immer. */
export function kontextZuLang(fehler: unknown): boolean {
  if (!APICallError.isInstance(fehler)) return false;
  if (fehler.statusCode === 413) return true;
  const text = `${fehler.message}\n${fehler.responseBody ?? ""}`;
  if (KEIN_ZU_LANG.some((m) => m.test(text))) return false;
  return ZU_LANG.some((m) => m.test(text));
}

/**
 * Lehnt der Anbieter die Anfrage wegen ihrer Bilder ab, etwa zu viele oder zu grosse (Ticket 278)? Nur für Anfragen mit
 * Bildern gedacht: Dort heisst auch HTTP 413 ohne weiteren Grund, dass die Bilder zu viel sind. Die Wortlaute der
 * Anbieter sind nicht einheitlich, darum genügt ein Wort für Bild in einer abgelehnten Anfrage.
 */
export function bilderAbgelehnt(fehler: unknown): boolean {
  if (!APICallError.isInstance(fehler)) return false;
  if (fehler.statusCode === 413) return true;
  if (fehler.statusCode !== 400 && fehler.statusCode !== 422) return false;
  return /image|media/i.test(`${fehler.message}\n${fehler.responseBody ?? ""}`);
}

/** Zeichen pro Token und Tokens pro Bild wie in der Schätzung des Gateways, dazu, was am Ende bleibt. */
export interface Schaetzung {
  zeichenProToken: number;
  bildTokens: number;
  /** So viele Tokens am Ende bleiben, aus `bleibtAmEnde`. */
  bleibtTokens: number;
}

function tokensVon(e: VerlaufsEintrag, s: Schaetzung): number {
  return Math.ceil(e.text.length / s.zeichenProToken) + ((e.bild ? 1 : 0) + (e.weitereBilder?.length ?? 0)) * s.bildTokens;
}

/**
 * Wie viele Einträge vom Anfang die Kompaktierung ersetzt: alle vor dem längsten Ende, das höchstens
 * `bleibtTokens` hat. Die letzte Nachricht bleibt immer.
 */
export function schnitt(verlauf: VerlaufsEintrag[], s: Schaetzung): number {
  let summe = 0;
  let ab = verlauf.length;
  while (ab > 0) {
    const eintrag = verlauf[ab - 1];
    if (!eintrag) break;
    summe += tokensVon(eintrag, s);
    if (ab < verlauf.length && summe > s.bleibtTokens) break;
    ab--;
  }
  return ab;
}

/** Was mit einem Eintrag vor dem Schnitt geschieht. */
export type Behandlung =
  | { art: "bleibt"; eintrag: VerlaufsEintrag }
  | { art: "verweis"; eintrag: VerlaufsEintrag }
  | { art: "zusammenfassen"; eintrag: VerlaufsEintrag };

/**
 * Im Wortlaut bleiben markierte Einträge (falsche Antworten, Fehlvorstellungen), abgelehnte Werkzeugaufrufe und Material
 * ohne Marke, etwa ein Inhaltsverzeichnis oder "keine Treffer". Material und Suchtreffer mit Marken werden Verweise, wenn
 * Turny die Seiten mit "seiten_lesen" zurückholen kann, also nur mit Werkzeugen. Sonst bleiben sie ganz. Gespräch und
 * frühere Zusammenfassungen fasst das Lehrmodell zusammen.
 */
export function behandeln(e: VerlaufsEintrag, mitWerkzeugen: boolean): Behandlung {
  if (e.wortlaut === true || e.rolle === "abgelehnt") return { art: "bleibt", eintrag: e };
  if (e.rolle === "material" || e.rolle === "suchtreffer") {
    const verweis = mitWerkzeugen ? alsVerweis(e.rolle, e.text) : null;
    return verweis === null ? { art: "bleibt", eintrag: e } : { art: "verweis", eintrag: { rolle: e.rolle, text: verweis } };
  }
  return { art: "zusammenfassen", eintrag: e };
}

/** Ein Eintrag im Protokoll für das Lehrmodell, mit Absender und Hinweis, ob er Turny erhalten bleibt. */
export function protokollZeile(b: Behandlung): string {
  const absender = {
    person: "Person",
    turny: "Turny",
    material: "Material",
    suchtreffer: "Suchtreffer",
    zusammenfassung: "Frühere Zusammenfassung",
    abgelehnt: "Abgelehnter Werkzeugaufruf",
  }[b.eintrag.rolle];
  const zusatz = b.art === "bleibt" ? ", bleibt im Wortlaut" : b.art === "verweis" ? ", bleibt als Verweis" : "";
  return `[${absender}${zusatz}]\n${b.eintrag.text}`;
}

/**
 * Anweisung an das Lehrmodell für die Zusammenfassung. Das Protokoll steht in der Nachricht, je Eintrag `protokollZeile`.
 */
export const REGELN_KOMPAKTIERUNG = `Du fasst den älteren Teil eines Lerngesprächs zusammen. Im Gespräch lehrt Turny, ein KI-Tutor, eine Person, die Medizin lernt.
Turny führt das Gespräch danach weiter. Vom älteren Teil sieht er nur deine Zusammenfassung und die Einträge, die im Protokoll "bleibt im Wortlaut" oder "bleibt als Verweis" tragen. Den neueren Teil sieht er ganz.

Das Protokoll steht in der Nachricht, je Eintrag der Absender in eckigen Klammern und darunter der Text.

Halte fest, was Turny für die nächsten Fragen braucht:
- was die Person schon kann und wie sicher sie war
- was sie falsch verstand und ob es geklärt ist
- welche Fragen Turny stellte und welche noch offen sind
- Wünsche der Person, etwa zu Tempo, Beispielen oder Pausen
- Erklärungen und Begriffe, auf die das Gespräch zurückgreift

Fertig bist du, wenn jeder dieser Punkte aus deiner Zusammenfassung hervorgeht, so weit das Protokoll etwas dazu enthält. Einträge, die erhalten bleiben, nennst du nur mit einem Halbsatz, wo der Zusammenhang es braucht.

Schreib in der Sprache des Gesprächs, als knappe Stichpunkte ohne Überschrift, höchstens 600 Wörter.`;
