import { describe, expect, test } from "vitest";
import { bloeckeAusMarkdown } from "../src/server/notiz-aus-antwort";
import { markdownAusBloecken } from "../src/server/notiz-markdown";
import { antwortZerlegen } from "../src/shared/antwort";

// Ticket 555: Fachzeichen in Turnys Text. Ob sie gezeichnet werden, prüft browser/fachzeichen.spec.ts.

describe("Fachzeichen in Turnys Antwort", () => {
  test("jede Art steht ausserhalb der Aussagen, in Turnys Reihenfolge", () => {
    const z = antwortZerlegen("Ethanol löst sich.\n\n```smiles\nCCO\n```\n\n```math\na < b\n```\n```abc\nX:1\nK:C\nA<B [CEG]|\n```\n<frage>Warum?</frage>");
    expect(z.fachzeichen).toEqual([
      { art: "strukturformeln", quelltext: "CCO" },
      { art: "formel", quelltext: "a < b" },
      { art: "noten", quelltext: "X:1\nK:C\nA<B [CEG]|" },
    ]);
    expect(z.abschnitte.map((a) => a.text)).toEqual(["Ethanol löst sich."]);
  });

  test('ein "<" in einer Formel verschluckt auch ohne Frage dahinter nichts', () => {
    expect(antwortZerlegen("Es gilt:\n```math\na < b\n```\nAlso.").fachzeichen).toEqual([{ art: "formel", quelltext: "a < b" }]);
  });

  test("ein offener Block erscheint im Stream erst fertig, vor der Frage zählt er trotzdem", () => {
    const offen = antwortZerlegen("Es gilt:\n```math\nE = m");
    expect(offen.fachzeichen).toBeUndefined();
    expect(offen.abschnitte.map((a) => a.text)).toEqual(["Es gilt:"]);
    expect(antwortZerlegen("Es gilt:\n```math\nE = m\n<frage>Was ist m?</frage>").fachzeichen).toEqual([{ art: "formel", quelltext: "E = m" }]);
  });
});

test("Markdown wird in der Mitschrift ein Block und wieder dasselbe Markdown", () => {
  const markdown = "### Ethanol\n\n```smiles\nCCO\n```\n\n```math\n\\frac{a}{b}\n```\n\n```abc\nX:1\nK:C\nCDEF|\n```\n\n```circuitikz\n\\draw (0,0) to[R] (2,0);\n```";
  const bloecke = bloeckeAusMarkdown(markdown);
  expect(bloecke.map((b) => b.type)).toEqual(["heading", "fachzeichen", "fachzeichen", "fachzeichen", "fachzeichen"]);
  expect(markdownAusBloecken(bloecke)).toBe(markdown);
});
