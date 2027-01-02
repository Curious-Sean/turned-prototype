import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, extractReasoningMiddleware, wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";
import type { Faehigkeiten, Gatewaykatalog } from "./selbsttest";

// Turny über einen Modellserver mit OpenAI-Schnittstelle, Ticket 634: Strata, Ollama, LM Studio, llama.cpp und andere. Sie
// sprechen alle "Chat Completions", nicht alle die neuere Responses API.

export interface LokalAnschluss {
  /** Geprüfte Adresse ohne Schrägstrich am Ende, etwa http://127.0.0.1:8080/v1. */
  adresse: string;
  faehigkeiten: Faehigkeiten;
  /** Ersetzt den Modellserver. Tests stellen ihn nach. */
  fetch?: typeof globalThis.fetch;
}

/** Ticket 798: Nicht jeder Modellserver kennt Denkstufen. Lehnt er eine Anfrage damit ab, geht sie nochmals ohne. */
const denkstufeWennMoeglich: LanguageModelMiddleware = {
  specificationVersion: "v4",
  wrapStream: async ({ doStream, params, model }) => {
    try {
      return await doStream();
    } catch (fehler) {
      const abgelehnt = APICallError.isInstance(fehler) && (fehler.statusCode === 400 || fehler.statusCode === 422);
      if (params.reasoning === undefined || !abgelehnt) throw fehler;
      return model.doStream({ ...params, reasoning: "provider-default" });
    }
  },
};

/** `schluessel` leer: Der Modellserver verlangt keinen. */
export function lokalesModell({ adresse, schluessel, fetch: abruf = fetch }: { adresse: string; schluessel: string; fetch?: typeof globalThis.fetch }, modell: string): LanguageModel {
  const openai = createOpenAI({
    // Das Paket verlangt einen Schlüssel und nähme ohne Angabe OPENAI_API_KEY. Der darf hier nie einspringen.
    apiKey: schluessel || "ohne",
    baseURL: adresse,
    name: "lokal",
    // Keine Umleitung: Sonst schickte ein fremder Dienst Gespräch und Schlüssel an eine Adresse, die niemand geprüft hat.
    fetch: (ziel, init) => abruf(ziel, { ...init, redirect: "error" }),
  });
  // Manche Server liefern das Denken als <think> im Text. Das ist kein Teil der Antwort.
  return wrapLanguageModel({ model: openai.chat(modell), middleware: [denkstufeWennMoeglich, extractReasoningMiddleware({ tagName: "think" })] });
}

/** Niemand nennt Preis und Fähigkeiten, darum gilt der Selbsttest. Was er nicht bestätigt, nutzt das Gateway nicht. */
export function lokalerKatalog(f: Faehigkeiten): Gatewaykatalog {
  return {
    preis: () => undefined,
    strukturiert: () => f.form === "ja",
    werkzeuge: () => f.werkzeuge === "ja",
    // Das Gateway schickt hier keine Ausgabegrenze, siehe `aufrufen`.
    grenzen: () => ({ ausgabe: 32_000, kontext: 200_000 }),
    ton: () => false,
    bilder: () => f.bild === "ja",
  };
}
