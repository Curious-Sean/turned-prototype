import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { SOFTWARE } from "../src/web/software";

// Ticket 41, entschieden vom Gründer am 14.12.2026: Das Impressum nennt die Open-Source-Software, die turned ausliefert,
// je mit ihrer Lizenz. Ausgeliefert sind die Pakete unter "dependencies" in package.json; die Lizenz steht in der
// package.json des installierten Pakets. Ein neues Paket oder ein Lizenzwechsel lässt diesen Test scheitern.

function json(pfad: string): Record<string, unknown> {
  return JSON.parse(readFileSync(pfad, "utf8")) as Record<string, unknown>;
}

describe("Softwareliste im Impressum", () => {
  test("nennt genau die ausgelieferten Pakete, je mit der Lizenz aus node_modules", () => {
    const pakete = Object.keys(json("package.json").dependencies as Record<string, string>);
    const installiert = Object.fromEntries(pakete.map((p) => [p, json(`node_modules/${p}/package.json`).license]));

    expect(Object.fromEntries(SOFTWARE.map((s) => [s.paket, s.lizenz]))).toEqual(installiert);
  });
});
