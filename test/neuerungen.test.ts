import { expect, test } from "vitest";
import paket from "../package.json" with { type: "json" };
import { NEUERUNGEN } from "../src/shared/neuerungen";

// Ticket 585: Wer die Version in package.json erhöht, trägt auch ein, was neu ist.
test("der oberste Eintrag der Neuerungen gehört zur Version in package.json", () => {
  expect(NEUERUNGEN[0]?.version).toBe(paket.version);
});
