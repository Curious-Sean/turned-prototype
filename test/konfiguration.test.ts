import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { katalogAus, katalogPruefen } from "../src/server/gateway/katalog";
import { betreiberAus, cohereSchluessel, guenstigZugang as guenstigMit, jevEinstellung, modelleNennen, turnyZugang as turnyMit, type TurnyZugang } from "../src/server/konfiguration";

// Die Prüfungen laufen gegen den Auszug aus models.dev im Testordner (Ticket 56).
const daten = katalogPruefen(JSON.parse(readFileSync(new URL("katalog/models-dev.json", import.meta.url), "utf8")));
if (!daten) throw new Error("Auszug besteht das Schema nicht");
const katalog = katalogAus(daten);
const turnyZugang = (umgebung: Partial<Record<string, string>>) => turnyMit(umgebung, katalog);
const guenstigZugang = (umgebung: Partial<Record<string, string>>, turny: TurnyZugang) => guenstigMit(umgebung, turny, katalog);

// Anbieter und Modell für Turny aus der Umgebung, Ticket 43. Der Server ruft `turnyZugang` beim Start.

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

// Das günstige Modell erledigt Hilfsaufgaben, heute die Bildbeschreibung beim Upload (Tickets 08 und 48).

describe("Günstiges Modell", () => {
  test("ohne eigenen Anbieter nimmt es den Anbieter und Schlüssel des guten Modells", () => {
    const umgebung = { ANTHROPIC_API_KEY: "sk-ant-x", TURNY_MODELL_GUENSTIG: "claude-haiku-5-5" };

    expect(guenstigZugang(umgebung, turnyZugang(umgebung))).toEqual({
      anbieter: "anthropic",
      modell: "claude-haiku-5-5",
      schluessel: "sk-ant-x",
    });
  });

  test("ist kein günstiges Modell gesetzt, übernimmt das gute Modell die Hilfsaufgaben", () => {
    const umgebung = { TURNY_ANBIETER: "openrouter", TURNY_MODELL: "nvidia/nemotron-3.5-lightning", OPENROUTER_API_KEY: "sk-or-y" };
    const turny = turnyZugang(umgebung);

    expect(guenstigZugang(umgebung, turny)).toEqual(turny);
  });

  test("mit eigenem Anbieter nimmt es dessen Schlüssel, nicht den des guten Modells", () => {
    const umgebung = {
      ANTHROPIC_API_KEY: "sk-ant-x",
      TURNY_ANBIETER_GUENSTIG: "openrouter",
      TURNY_MODELL_GUENSTIG: "nvidia/nemotron-3.5-lightning",
      OPENROUTER_API_KEY: "sk-or-y",
    };

    expect(guenstigZugang(umgebung, turnyZugang(umgebung))).toMatchObject({
      anbieter: "openrouter",
      modell: "nvidia/nemotron-3.5-lightning",
      schluessel: "sk-or-y",
    });
  });
});

// Beim günstigen Modell bricht dasselbe den Start ab wie beim guten, mit einer Meldung, die die Variable nennt.

describe("Prüfungen beim günstigen Modell", () => {
  const turny = turnyZugang({ ANTHROPIC_API_KEY: "sk-ant-x" });

  test("unbekannter Anbieter", () => {
    expect(() => guenstigZugang({ TURNY_ANBIETER_GUENSTIG: "acme", TURNY_MODELL_GUENSTIG: "x" }, turny)).toThrow(
      "TURNY_ANBIETER_GUENSTIG=acme ist unbekannt. Möglich sind: anthropic, openai, mistral, google, openrouter.",
    );
  });

  test("fehlender Schlüssel des eigenen Anbieters", () => {
    const umgebung = { ANTHROPIC_API_KEY: "sk-ant-x", TURNY_ANBIETER_GUENSTIG: "openrouter", TURNY_MODELL_GUENSTIG: "anthropic/claude-haiku-5.5" };

    expect(() => guenstigZugang(umgebung, turny)).toThrow("Kein Schlüssel eingerichtet für openrouter (OPENROUTER_API_KEY fehlt)");
  });

  test("fehlender Preis", () => {
    const umgebung = { ANTHROPIC_API_KEY: "sk-ant-x", TURNY_MODELL_GUENSTIG: "claude-haiku-9" };

    expect(() => guenstigZugang(umgebung, turny)).toThrow(/Für claude-haiku-9 von anthropic nennt der Modellkatalog keinen Preis/);
  });

  test("eigener Anbieter ohne Modell", () => {
    const umgebung = { ANTHROPIC_API_KEY: "sk-ant-x", TURNY_ANBIETER_GUENSTIG: "anthropic" };

    expect(() => guenstigZugang(umgebung, turny)).toThrow(/TURNY_MODELL_GUENSTIG fehlt für TURNY_ANBIETER_GUENSTIG=anthropic/);
  });
});

// Beim Start nennt der Server beide Modelle, damit der Gründer sieht, was gilt.

describe("Meldung beim Start", () => {
  test("nennt das gute und das günstige Modell", () => {
    const umgebung = { ANTHROPIC_API_KEY: "sk-ant-x", TURNY_MODELL_GUENSTIG: "claude-haiku-5-5" };
    const turny = turnyZugang(umgebung);

    expect(modelleNennen(turny, guenstigZugang(umgebung, turny))).toBe(
      "Gutes Modell (Turny): claude-opus-5-5 über anthropic. Günstiges Modell (Hilfsaufgaben): claude-haiku-5-5 über anthropic.",
    );
  });

  test("ohne günstiges Modell sagt sie, dass das gute die Hilfsaufgaben übernimmt", () => {
    const umgebung = { ANTHROPIC_API_KEY: "sk-ant-x" };
    const turny = turnyZugang(umgebung);

    expect(modelleNennen(turny, guenstigZugang(umgebung, turny))).toBe(
      "Gutes Modell (Turny): claude-opus-5-5 über anthropic. Günstiges Modell (Hilfsaufgaben): keines gesetzt, das gute Modell übernimmt.",
    );
  });
});

// Jev als Entscheider, Ticket 20. Schlüssel von turned in TYPESAFE_API_KEY, Schwelle in JEV_SCHWELLE.
describe("Jev", () => {
  test("ohne Schlüssel kein Jev, das Lehrmodell entscheidet allein", () => {
    expect(jevEinstellung({})).toBeNull();
    expect(jevEinstellung({ TYPESAFE_API_KEY: " " })).toBeNull();
  });

  test("mit Schlüssel gilt die Schwelle aus JEV_SCHWELLE, ohne Angabe 0.7", () => {
    expect(jevEinstellung({ TYPESAFE_API_KEY: "ts-x" })).toEqual({ schluessel: "ts-x", schwelle: 0.7 });
    expect(jevEinstellung({ TYPESAFE_API_KEY: "ts-x", JEV_SCHWELLE: "0.75" })).toEqual({ schluessel: "ts-x", schwelle: 0.75 });
  });

  test("eine Schwelle ausserhalb von 0 bis 1 hält den Start an", () => {
    expect(() => jevEinstellung({ TYPESAFE_API_KEY: "ts-x", JEV_SCHWELLE: "75" })).toThrow(/JEV_SCHWELLE/);
    expect(() => jevEinstellung({ TYPESAFE_API_KEY: "ts-x", JEV_SCHWELLE: "hoch" })).toThrow(/JEV_SCHWELLE/);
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
