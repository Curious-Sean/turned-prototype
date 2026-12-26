import { describe, expect, test } from "vitest";
import { de } from "../src/shared/woerterbuch/de";
import { en } from "../src/shared/woerterbuch/en";

// Ticket 432, entschieden am 23.12.2026 vom Gründer.
const DE_SATZ = "Verdiene dir Socken durch aktive Lernzeit, um am Glücksrad drehen zu können.";
const EN_SATZ = "Earn socks through active study time to be able to spin the wheel.";

describe("Glücksrad ohne Socke", () => {
  test("alle drei Texte tragen den neuen Satz", () => {
    expect(de["gluecksrad.ohne_socke"]).toBe(DE_SATZ);
    expect(de["gluecksrad.fehlt_socke"]).toBe(`Mir fehlt eine Socke. ${DE_SATZ}`);
    expect(de["gluecksrad.keine_socke"]).toBe(`Mir fehlt eine Socke. ${DE_SATZ}`);
    expect(en["gluecksrad.ohne_socke"]).toBe(EN_SATZ);
    expect(en["gluecksrad.fehlt_socke"]).toBe(`I'm missing a sock. ${EN_SATZ}`);
    expect(en["gluecksrad.keine_socke"]).toBe(`I'm missing a sock. ${EN_SATZ}`);
  });
});
