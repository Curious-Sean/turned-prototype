import { expect, test } from "vitest";
import type { Zitat } from "../src/shared/schemas";
import { mitAltenNummern, mitZitaten, zitateFuerSenden } from "../src/shared/zitat";

// Ticket 766: Zitate stehen als Marken im Text, ihr Wortlaut liegt daneben.

const alle: Zitat[] = ["Vorlast", "Nachlast", "Druck"].map((text) => ({ text, quelle: { art: "turny" } }));

test("ein gelöschtes Zitat geht nicht mit, die übrigen zählen ab 1 und lassen sich zurückführen", () => {
  const roh = "[Zitat 3] falsch\n[Zitat 2] keine Ahnung, auch [Zitat 9]";
  const { text, zitate, nummern } = zitateFuerSenden(roh, alle);
  expect(text).toBe("[Zitat 1] falsch\n[Zitat 2] keine Ahnung, auch [Zitat 9]");
  expect(zitate.map((z) => z.text)).toEqual(["Druck", "Nachlast"]);
  expect(mitAltenNummern(text, nummern)).toBe(roh);
});

test("das Modell liest zu jeder Marke den Wortlaut mit der Quelle", () => {
  expect(mitZitaten("[Zitat 1] keine Ahnung", alle.slice(0, 1))).toBe(
    "[Zitat 1]: Die Person zitiert aus einer Antwort von Turny:\n> Vorlast\n\nDazu schreibt die Person:\n[Zitat 1] keine Ahnung",
  );
});
