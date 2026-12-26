import { describe, expect, test } from "vitest";
import { stufeBeimZurueckholen } from "../src/shared/todos";

// Ticket 360 (04-oberflaeche.md, "Tages-Todos", "Nach dem vierten Zurückholen"): Wie oft ein Tages-Todo schon
// zurückgeholt wurde, bestimmt, was Turned beim nächsten Zurückholen fragt.
describe("Stufen beim Zurückholen", () => {
  test("die ersten drei Male fragt Turned nichts", () => {
    expect([1, 2, 3].map(stufeBeimZurueckholen)).toEqual(["frei", "frei", "frei"]);
  });

  test("nach dem vierten fragt es nach Anpassen, nach dem fünften nach Aufteilen", () => {
    expect(stufeBeimZurueckholen(4)).toBe("anpassen");
    expect(stufeBeimZurueckholen(5)).toBe("aufteilen_frage");
  });

  test("ab dem sechsten geht es nur über das Aufteilen", () => {
    expect(stufeBeimZurueckholen(6)).toBe("aufteilen_pflicht");
    expect(stufeBeimZurueckholen(9)).toBe("aufteilen_pflicht");
  });
});
