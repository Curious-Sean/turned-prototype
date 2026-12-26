import { expect, test } from "vitest";
import { modelleFiltern, type Modellwahlgruppe } from "../src/web/Modellwahl";

// Ticket 331: Die Suche im Fenster der Modellwahl filtert nach Teilwörtern, in beliebiger Reihenfolge.
const gruppen: Modellwahlgruppe[] = [
  { name: "Anthropic", eintraege: [{ wert: "anthropic|claude-sonnet-4-5", name: "Claude Sonnet 4.5", preis: null }, { wert: "anthropic|claude-haiku-4-5", name: "Claude Haiku 4.5", preis: null }] },
  { name: "Mistral", eintraege: [{ wert: "mistral|codestral-2508", name: "Codestral", preis: null }] },
];

test("jedes Wort der Suche muss als Teilwort in Name oder Kennung stehen, Gruppen ohne Treffer fallen weg", () => {
  const namen = (suche: string) => modelleFiltern(gruppen, suche).flatMap((g) => g.eintraege.map((e) => e.name));
  expect(namen("  ")).toEqual(["Claude Sonnet 4.5", "Claude Haiku 4.5", "Codestral"]);
  expect(namen("4.5 son")).toEqual(["Claude Sonnet 4.5"]);
  expect(namen("2508")).toEqual(["Codestral"]);
  expect(modelleFiltern(gruppen, "haiku").map((g) => g.name)).toEqual(["Anthropic"]);
});
