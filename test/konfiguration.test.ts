import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { katalogAus, katalogPruefen } from "../src/server/gateway/katalog";
import { betreiberAus, cohereSchluessel, turnyZugang as turnyMit } from "../src/server/konfiguration";

// Die Prüfungen laufen gegen den Auszug aus models.dev im Testordner (Ticket 56).
const daten = katalogPruefen(JSON.parse(readFileSync(new URL("katalog/models-dev.json", import.meta.url), "utf8")));
if (!daten) throw new Error("Auszug besteht das Schema nicht");
const katalog = katalogAus(daten);
const turnyZugang = (umgebung: Partial<Record<string, string>>) => turnyMit(umgebung, katalog);

// Anbieter und Modell für Turny aus der Umgebung, Ticket 43. Skripte rufen `turnyZugang`.

describe("Anbieter und Modell für Turny", () => {
  test("ohne Angabe antwortet Anthropic mit dem Standardmodell", () => {
    expect(turnyZugang({ ANTHROPIC_API_KEY: "sk-ant-x" })).toMatchObject({
      anbieter: "anthropic",
      modell: "claude-opus-5-5",
      schluessel: "sk-ant-x",
    });
  });

  test("der gewählte Anbieter nimmt seinen eigenen Schlüssel, nicht den eines anderen", () => {
    const umgebung = {
      TURNY_ANBIETER: "openrouter",
      TURNY_MODELL: "anthropic/claude-sonnet-5.5",
      ANTHROPIC_API_KEY: "sk-ant-x",
      OPENROUTER_API_KEY: "sk-or-y",
    };

    expect(turnyZugang(umgebung)).toMatchObject({
      anbieter: "openrouter",
      modell: "anthropic/claude-sonnet-5.5",
      schluessel: "sk-or-y",
    });
  });

  test("fehlt der Schlüssel des gewählten Anbieters, nennt die Meldung die Variable", () => {
    expect(() => turnyZugang({ TURNY_ANBIETER: "google", TURNY_MODELL: "gemini-x", ANTHROPIC_API_KEY: "sk" })).toThrow(
      /GOOGLE_GENERATIVE_AI_API_KEY fehlt/,
    );
  });

  test("ein leerer Schlüssel zählt als fehlend", () => {
    expect(() => turnyZugang({ ANTHROPIC_API_KEY: "  " })).toThrow(/ANTHROPIC_API_KEY fehlt/);
  });

  test("ausser bei Anthropic gibt es kein Standardmodell", () => {
    expect(() => turnyZugang({ TURNY_ANBIETER: "mistral", MISTRAL_API_KEY: "m" })).toThrow(/TURNY_MODELL fehlt/);
  });

  test("ein unbekannter Anbieter hält den Start an", () => {
    expect(() => turnyZugang({ TURNY_ANBIETER: "acme", ANTHROPIC_API_KEY: "sk" })).toThrow(
      "TURNY_ANBIETER=acme ist unbekannt. Möglich sind: anthropic, openai, mistral, google, openrouter.",
    );
  });

  test("kennt der Katalog das gewählte Modell nicht, hält das den Start an", () => {
    expect(() => turnyZugang({ TURNY_ANBIETER: "mistral", TURNY_MODELL: "mistral-x", MISTRAL_API_KEY: "m" })).toThrow(
      /Für mistral-x von mistral nennt der Modellkatalog keinen Preis/,
    );
  });

  test("nennt der Katalog für das gewählte Modell keinen Preis, hält das den Start an", () => {
    expect(() => turnyZugang({ TURNY_ANBIETER: "openai", TURNY_MODELL: "gpt-image-2", OPENAI_API_KEY: "o" })).toThrow(
      /Für gpt-image-2 von openai nennt der Modellkatalog keinen Preis/,
    );
  });
});

// Ticket 30: Schlüssel für Embeddings und Reranker von Cohere, nur aus `.env` oder der Umgebung.
describe("Schlüssel für Cohere", () => {
  test("COHERE_API_KEY gibt den Schlüssel, leer oder fehlend heisst: Cohere ist nicht eingerichtet", () => {
    expect(cohereSchluessel({ COHERE_API_KEY: "co-x" })).toBe("co-x");
    expect(cohereSchluessel({ COHERE_API_KEY: " " })).toBeNull();
    expect(cohereSchluessel({ ANTHROPIC_API_KEY: "sk-ant-x" })).toBeNull();
  });
});

describe("Betreiber der Instanz (Ticket 542)", () => {
  test("ohne Angabe ist niemand eingetragen, auch nicht der Gründer", () => {
    expect(betreiberAus({ BETREIBER_NAME: "", BETREIBER_KONTAKT: "" })).toBeNull();
  });

  test("Name und Kontakt gelten, der Kontakt ist freiwillig", () => {
    expect(betreiberAus({ BETREIBER_NAME: "Uni Beispiel", BETREIBER_KONTAKT: "it@example.org" })).toEqual({ name: "Uni Beispiel", kontakt: "it@example.org" });
    expect(betreiberAus({ BETREIBER_NAME: "Uni Beispiel" })).toEqual({ name: "Uni Beispiel", kontakt: null });
  });

  test("ein Kontakt ohne Namen oder mit fremdem Protokoll hält den Start an", () => {
    expect(() => betreiberAus({ BETREIBER_KONTAKT: "it@example.org" })).toThrow("BETREIBER_NAME fehlt");
    expect(() => betreiberAus({ BETREIBER_NAME: "Uni", BETREIBER_KONTAKT: "javascript:alert(1)" })).toThrow("BETREIBER_KONTAKT");
  });
});
