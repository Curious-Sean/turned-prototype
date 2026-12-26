import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { katalogAus, katalogPruefen, kopieAus, kopieLesen, kostenBerechnen } from "../src/server/gateway/katalog";

// Der Modellkatalog von models.dev, Ticket 56. Die Datei im Testordner ist ein Auszug aus https://models.dev/api.json
// vom 10.12.2026, mit einem fremden Anbieter (vultr). Tests laden den Katalog nie aus dem Netz.

const ROH: unknown = JSON.parse(readFileSync(new URL("katalog/models-dev.json", import.meta.url), "utf8"));

function katalog() {
  const daten = katalogPruefen(ROH);
  if (!daten) throw new Error("Auszug besteht das Schema nicht");
  return katalogAus(daten);
}

describe("Preise aus dem Feld cost", () => {
  test("Eingabe, Ausgabe und Cache-Preise von Claude Opus 5.5", () => {
    expect(katalog().preis("anthropic", "claude-opus-5-5")).toEqual({
      eingabe: 4,
      ausgabe: 20,
      cacheGelesen: 0.2,
      cacheGeschrieben: 5,
      stufen: [],
    });
  });
});

describe("Preise für lange Eingaben aus cost.tiers", () => {
  test("über 100 000 Tokens Eingabe kostet Claude Haiku 5.5 den Preis der Stufe, für den ganzen Aufruf", () => {
    const haiku = katalog().preis("anthropic", "claude-haiku-5-5");
    if (!haiku) throw new Error("kein Preis");
    const tokens = { eingabeTokens: 0, cacheGelesenTokens: 0, cacheGeschriebenTokens: 0, ausgabeTokens: 1_000 };

    // 100 000 · 0.1 + 1 000 · 0.5 Millionstel Dollar, darüber 100 000 · 0.5 + 100 000 · 0.05 + 1 000 · 2.5.
    expect(kostenBerechnen({ ...tokens, eingabeTokens: 100_000 }, haiku)).toBeCloseTo(0.0105, 10);
    expect(kostenBerechnen({ ...tokens, eingabeTokens: 200_000, cacheGelesenTokens: 100_000 }, haiku)).toBeCloseTo(0.0575, 10);
  });

  test("bei mehreren Stufen gilt die höchste, die die Eingabe überschreitet", () => {
    const qwen = katalog().preis("openrouter", "qwen/qwen3.7-flash");
    if (!qwen) throw new Error("kein Preis");
    const million = { eingabeTokens: 0, cacheGelesenTokens: 0, cacheGeschriebenTokens: 0, ausgabeTokens: 1_000_000 };

    // Ausgabe laut Auszug: 0.13 Dollar pro Million, über 32 000 Tokens 0.4, über 256 000 Tokens 0.8.
    expect(kostenBerechnen({ ...million, eingabeTokens: 32_000 }, qwen)).toBeCloseTo(0.13 + 0.032 * 0.03, 10);
    expect(kostenBerechnen({ ...million, eingabeTokens: 100_000 }, qwen)).toBeCloseTo(0.4 + 0.1 * 0.1, 10);
    expect(kostenBerechnen({ ...million, eingabeTokens: 300_000 }, qwen)).toBeCloseTo(0.8 + 0.3 * 0.2, 10);
  });
});

describe("Modelle ohne Preis", () => {
  test("nennt der Katalog keinen Preis für Cache-Schreiben, gilt der Preis der Eingabe", () => {
    expect(katalog().preis("openrouter", "nvidia/nemotron-3.5-lightning")).toEqual({
      eingabe: 0.025,
      ausgabe: 0.1,
      cacheGelesen: 0.005,
      cacheGeschrieben: 0.025,
      stufen: [],
    });
  });

  test("ohne Feld cost hat ein Modell keinen Preis", () => {
    expect(katalog().preis("openai", "gpt-image-2")).toBeUndefined();
  });

  test("ein Modell, das der Katalog nicht kennt, hat keinen Preis", () => {
    expect(katalog().preis("anthropic", "claude-haiku-9")).toBeUndefined();
    expect(katalog().preis("anthropic", "constructor")).toBeUndefined();
  });
});

describe("Prüfung mit zod", () => {
  test("fehlt einer der fünf Anbieter, besteht der Katalog nicht", () => {
    const ohneMistral = Object.fromEntries(Object.entries(ROH as Record<string, unknown>).filter(([a]) => a !== "mistral"));

    expect(katalogPruefen(ohneMistral)).toBeUndefined();
  });

  test("ein Modell mit Preis als Text besteht nicht", () => {
    const kaputt = structuredClone(ROH) as { anthropic: { models: { "claude-opus-5-5": { cost: unknown } } } };
    kaputt.anthropic.models["claude-opus-5-5"].cost = { input: "4", output: 20 };

    expect(katalogPruefen(kaputt)).toBeUndefined();
  });

  test("Anbieter ausser den fünf von turned fallen weg", () => {
    expect(Object.keys(katalogPruefen(ROH) ?? {}).sort()).toEqual(["anthropic", "google", "mistral", "openai", "openrouter"]);
  });
});

describe("Liste wählbarer Modelle", () => {
  const ids = (liste: { id: string }[]) => liste.map((m) => m.id).sort();

  test("das gute Modell braucht Werkzeugaufrufe, ohne Bilder ist es wählbar und steht hinten (Ticket 264)", () => {
    // Codestral nimmt keine Bilder, Gemini 3.1 Flash Image ruft keine Werkzeuge, Nemotron nimmt keine Bilder.
    expect(katalog().waehlbar("mistral", "gut", "eigenerSchluessel").map((m) => [m.id, m.bilder])).toEqual([
      ["mistral-medium-latest", true],
      ["codestral-2508", false],
    ]);
    expect(ids(katalog().waehlbar("google", "gut", "eigenerSchluessel"))).toEqual(["gemini-flash-latest"]);
    expect(ids(katalog().waehlbar("openrouter", "gut", "turned"))).toEqual([
      "anthropic/claude-haiku-5.5",
      "anthropic/claude-opus-5.5",
      "anthropic/claude-sonnet-5.5",
      "nvidia/nemotron-3.5-lightning",
      "nvidia/nemotron-3.5-lightning:free",
      "qwen/qwen3.7-flash",
    ]);
  });

  test("das günstige Modell braucht nur Bilder als Eingabe", () => {
    expect(ids(katalog().waehlbar("google", "guenstig", "turned"))).toEqual(["gemini-3.1-flash-image", "gemini-flash-latest"]);
  });

  test("im Modus Modell von turned ist ein Modell ohne Preis nicht wählbar, mit eigenem Schlüssel schon", () => {
    expect(ids(katalog().waehlbar("openai", "guenstig", "turned"))).toEqual(["gpt-5.6"]);
    expect(ids(katalog().waehlbar("openai", "guenstig", "eigenerSchluessel"))).toEqual(["gpt-5.6", "gpt-image-2"]);
  });

  test("jedes Modell der Liste nennt Name und Preis, damit der Administrator einen falschen Preis bemerkt", () => {
    expect(katalog().waehlbar("anthropic", "gut", "turned")).toContainEqual({
      id: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      bilder: true,
      preis: { eingabe: 2, ausgabe: 10, cacheGelesen: 0.1, cacheGeschrieben: 2.5, stufen: [] },
    });
  });
});

describe("Strukturierte Ausgabe aus dem Feld structured_output", () => {
  test("ein Modell mit structured_output true kann strukturierte Ausgabe", () => {
    expect(katalog().strukturiert("openrouter", "nvidia/nemotron-3.5-lightning")).toBe(true);
  });

  test("mit structured_output false, ohne das Feld oder unbekannt kann es sie nicht", () => {
    expect(katalog().strukturiert("openrouter", "nvidia/nemotron-3.5-lightning:free")).toBe(false);
    expect(katalog().strukturiert("openai", "gpt-image-2")).toBe(false);
    expect(katalog().strukturiert("anthropic", "claude-haiku-9")).toBe(false);
  });
});

describe("Werkzeugaufrufe aus dem Feld tool_call", () => {
  test("ein Modell mit tool_call true kann Werkzeuge aufrufen, auch ohne strukturierte Ausgabe", () => {
    expect(katalog().werkzeuge("openrouter", "nvidia/nemotron-3.5-lightning:free")).toBe(true);
  });

  test("mit tool_call false oder unbekannt kann es das nicht", () => {
    expect(katalog().werkzeuge("openai", "gpt-image-2")).toBe(false);
    expect(katalog().werkzeuge("anthropic", "claude-haiku-9")).toBe(false);
  });
});

describe("Grenzen aus dem Feld limit, Ticket 76", () => {
  test("Ausgabegrenze und Kontextfenster eines Modells, wie der Katalog sie nennt", () => {
    // Laut Auszug: limit.output 65536, limit.context 1000000.
    expect(katalog().grenzen("openrouter", "nvidia/nemotron-3.5-lightning:free")).toEqual({ ausgabe: 65_536, kontext: 1_000_000 });
  });

  test("ein unbekanntes Modell bekommt die Ersatzwerte von pi: 16 384 Ausgabe, 128 000 Kontext", () => {
    expect(katalog().grenzen("openrouter", "gibt-es-nicht")).toEqual({ ausgabe: 16_384, kontext: 128_000 });
  });

  test("eine Grenze 0, wie bei Modellen für Bilder oder Sprache, gilt als unbekannt", () => {
    expect(katalog().grenzen("openai", "gpt-image-2")).toEqual({ ausgabe: 16_384, kontext: 128_000 });
  });
});

describe("Kopie im Repo", () => {
  test("npm run katalog:kopie behält nur die fünf Anbieter von turned, mit allen Feldern von models.dev", () => {
    const kopie = JSON.parse(kopieAus(ROH) ?? "null") as Record<string, { models: Record<string, { description?: string }> }>;

    expect(Object.keys(kopie).sort()).toEqual(["anthropic", "google", "mistral", "openai", "openrouter"]);
    expect(kopie.anthropic?.models["claude-opus-5-5"]?.description).toEqual(expect.any(String));
  });

  test("eine Antwort, die das Schema nicht besteht, ergibt keine Kopie", () => {
    expect(kopieAus({ anthropic: {} })).toBeUndefined();
  });

  test("die Kopie im Repo besteht das Schema und kennt das Standardmodell", () => {
    expect(kopieLesen().anthropic.models["claude-opus-5-5"]).toBeDefined();
  });
});
