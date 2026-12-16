import { describe, expect, test } from "vitest";
import { kostenBerechnen, type Preis } from "../src/server/gateway/katalog";

// Dollar je Aufruf aus den Tokens und den Preisen der API, siehe 01-architektur.md, "Kostenlimit".

/** Preise von Claude Opus 5.5 laut platform.claude.com/docs/en/about-claude/pricing, abgerufen am 09.12.2026. */
const OPUS: Preis = { eingabe: 4, ausgabe: 20, cacheGelesen: 0.2, cacheGeschrieben: 5, stufen: [] };

const verbrauch = { eingabeTokens: 0, cacheGelesenTokens: 0, cacheGeschriebenTokens: 0, ausgabeTokens: 0 };

describe("Kosten eines Aufrufs in Dollar", () => {
  test("Rechenbeispiel aus der Preisseite von Anthropic: 50 000 Eingabe-Tokens, davon 40 000 aus dem Cache, 15 000 Ausgabe", () => {
    // Beispiel "Worked example" der Preisseite ohne Laufzeit: 0.04 + 0.008 + 0.30 Dollar.
    const kosten = kostenBerechnen(
      { ...verbrauch, eingabeTokens: 50_000, cacheGelesenTokens: 40_000, ausgabeTokens: 15_000 },
      OPUS,
    );

    expect(kosten).toBeCloseTo(0.348, 10);
  });

  test("in den Cache geschriebene Tokens kosten ihren eigenen Preis, nicht den der Eingabe", () => {
    const kosten = kostenBerechnen({ ...verbrauch, eingabeTokens: 1_000_000, cacheGeschriebenTokens: 1_000_000 }, OPUS);

    expect(kosten).toBeCloseTo(5, 10);
  });

  test("ein Wert, den der Anbieter nicht meldet, kostet nichts", () => {
    const kosten = kostenBerechnen(
      { eingabeTokens: 1_000_000, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: null },
      OPUS,
    );

    expect(kosten).toBeCloseTo(4, 10);
  });

  test("über einer Länge der Eingabe gilt der höhere Preis für den ganzen Aufruf, wie bei Claude Haiku 5.5", () => {
    const haiku: Preis = {
      eingabe: 0.1,
      ausgabe: 0.5,
      cacheGelesen: 0.01,
      cacheGeschrieben: 0.125,
      stufen: [{ ueberTokens: 100_000, preis: { eingabe: 0.5, ausgabe: 2.5, cacheGelesen: 0.05, cacheGeschrieben: 0.625 } }],
    };

    const kurz = kostenBerechnen({ ...verbrauch, eingabeTokens: 100_000, ausgabeTokens: 1_000 }, haiku);
    const lang = kostenBerechnen(
      { ...verbrauch, eingabeTokens: 200_000, cacheGelesenTokens: 100_000, ausgabeTokens: 1_000 },
      haiku,
    );

    expect(kurz).toBeCloseTo(0.0105, 10);
    expect(lang).toBeCloseTo(0.0575, 10);
  });
});
