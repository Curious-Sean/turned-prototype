import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import type { Anbieter } from "../../shared/schemas";
import { chatgptModell, type ChatGptAnschluss } from "./chatgpt";
import { claudeCodeModell } from "./claude-code";
import { lokalesModell, type LokalAnschluss } from "./lokal";

// Die Modellanbieter hinter dem Gateway (Ticket 43). Jeder spricht seine eigene API über ein Paket des AI SDK.

export type { Anbieter };

/** Die Umgebungsvariable mit dem Schlüssel je Anbieter. Die Namen sind die, die das jeweilige Paket selbst liest. */
export const SCHLUESSEL_VARIABLE = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  mistral: "MISTRAL_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
} as const satisfies Record<Anbieter, string>;

/**
 * Modell, wenn keines eingestellt ist. Nur für Anthropic, den Standard. Für jeden anderen Anbieter
 * muss TURNY_MODELL gesetzt sein, weil Modellnamen dort schneller wechseln als dieser Code.
 */
export const STANDARD_MODELL = { anthropic: "claude-opus-5-5" } as const satisfies Partial<Record<Anbieter, string>>;

/**
 * Für den Anbieter ist kein Schlüssel eingerichtet, weder in der Umgebung noch auf der Seite "Modelle" (Ticket 70). Der
 * Server startet trotzdem. Jeder Modellaufruf im Modus "Modell von turned" scheitert mit diesem Fehler, bevor etwas an
 * einen Anbieter geht, und die Person sieht "Kein Schlüssel eingerichtet".
 */
export class KeinSchluessel extends Error {
  override name = "KeinSchluessel";
  constructor(
    readonly anbieter: Anbieter,
    readonly modell: string,
    readonly variable: string,
  ) {
    super(`Kein Schlüssel eingerichtet für ${anbieter} (${variable} fehlt). Trag ihn auf der Seite "Modelle" ein oder setze ${variable} in der Umgebung.`);
  }
}

export interface ModellZugang {
  anbieter: Anbieter;
  modell: string;
  schluessel: string;
  /** Pfad der Claude Code CLI (Ticket 466). Dann läuft der Aufruf über sie, `schluessel` ist leer, `modell` ein Kurzname wie "opus". */
  claudeCode?: string;
  /** Ticket 584: Der Aufruf läuft über das ChatGPT-Abo der Person. `schluessel` ist dann leer, `fetch` ohne Wirkung. */
  chatgpt?: ChatGptAnschluss;
  /** Ticket 634: Der Aufruf geht an die eigene Adresse der Person. `anbieter` ist dann ohne Bedeutung, `schluessel` darf leer sein. */
  lokal?: LokalAnschluss;
  /** Ersetzt `fetch` für die API des Anbieters. Tests spielen damit Aufnahmen ab. */
  fetch?: (eingabe: string | URL | Request, init?: RequestInit) => Promise<Response>;
}

/** Das Sprachmodell des eingestellten Anbieters. */
export function sprachmodell({ anbieter, modell, schluessel, claudeCode, chatgpt, lokal, fetch }: ModellZugang): LanguageModel {
  if (claudeCode !== undefined) return claudeCodeModell(claudeCode, modell);
  if (chatgpt !== undefined) return chatgptModell(chatgpt, modell);
  if (lokal !== undefined) return lokalesModell({ ...lokal, schluessel }, modell);
  const zugang = { apiKey: schluessel, ...(fetch ? { fetch } : {}) };
  switch (anbieter) {
    case "anthropic":
      return createAnthropic(zugang)(modell);
    case "openai":
      return createOpenAI(zugang)(modell);
    case "mistral":
      return createMistral(zugang)(modell);
    case "google":
      return createGoogleGenerativeAI(zugang)(modell);
    case "openrouter":
      return createOpenRouter(zugang)(modell);
  }
}
