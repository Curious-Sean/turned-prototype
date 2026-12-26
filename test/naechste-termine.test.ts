import { describe, expect, test } from "vitest";
import type { Termin } from "../src/shared/schemas";
import { abstandText, kommendeTermine, naechsteTermine, tageBis } from "../src/shared/termine";
import { uebersetzen, type Schluessel } from "../src/shared/woerterbuch";

// "Heute" zeigt die Termine der nächsten Tage, siehe 04-oberflaeche.md. Gerechnet in ganzen Kalendertagen.

const KARDIOLOGIE = "5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b";
const ANATOMIE = "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

function termin(name: string, datum: string, teil: Partial<Termin> = {}): Termin {
  return {
    id: "0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f",
    themaId: KARDIOLOGIE,
    themaName: "Kardiologie",
    name,
    art: "pruefung",
    prioritaet: "normal",
    datum,
    uhrzeit: null,
    endeDatum: null,
    endeUhrzeit: null,
    ...teil,
  };
}

describe("Tage bis zu einem Termin", () => {
  test("in ganzen Kalendertagen, auch über die Zeitumstellung und das Jahresende", () => {
    expect(tageBis("2026-12-10", "2026-12-10")).toBe(0);
    expect(tageBis("2026-12-11", "2026-12-10")).toBe(1);
    expect(tageBis("2027-01-02", "2026-12-31")).toBe(2);
    expect(tageBis("2027-03-29", "2027-03-27")).toBe(2);
    expect(tageBis("2026-12-09", "2026-12-10")).toBe(-1);
  });
});

describe("Termine der nächsten Tage", () => {
  // Ticket 389: Eine Spanne, die schon begonnen hat und noch läuft, gehört zu den nächsten Tagen.
  test("eine laufende Spanne steht dabei, eine vergangene nicht", () => {
    const termine = [
      termin("läuft", "2026-12-08", { endeDatum: "2026-12-11" }),
      termin("vorbei", "2026-12-07", { endeDatum: "2026-12-09" }),
    ];
    expect(naechsteTermine(termine, "2026-12-10").map((t) => t.name)).toEqual(["läuft"]);
  });

  test("von heute bis in sechs Tagen, frühester zuerst, Vergangenes und Späteres fehlt", () => {
    const termine = [
      termin("gestern", "2026-12-09"),
      termin("in sechs Tagen", "2026-12-16"),
      termin("heute", "2026-12-10"),
      termin("in sieben Tagen", "2026-12-17"),
    ];

    expect(naechsteTermine(termine, "2026-12-10").map((t) => t.name)).toEqual(["heute", "in sechs Tagen"]);
  });

  test("Prüfung, Abgabe und Lerntermin erscheinen, übrige Termine nicht", () => {
    const termine = [
      termin("Klausur", "2026-12-11"),
      termin("Protokoll", "2026-12-12", { art: "abgabe" }),
      termin("Lernen", "2026-12-13", { art: "lerntermin", uhrzeit: "10:00" }),
      termin("Sprechstunde", "2026-12-14", { art: "uebrige" }),
    ];

    expect(naechsteTermine(termine, "2026-12-10").map((t) => t.name)).toEqual(["Klausur", "Protokoll", "Lernen"]);
  });
});

describe("Kommende Termine eines Themas", () => {
  test("ab heute, ohne Grenze nach hinten, ohne übrige Termine und ohne andere Themen", () => {
    const termine = [
      termin("Klausur in einem Jahr", "2027-12-10"),
      termin("gestern", "2026-12-09"),
      termin("heute", "2026-12-10", { art: "lerntermin", uhrzeit: "18:00" }),
      termin("Sprechstunde", "2026-12-11", { art: "uebrige" }),
      termin("Anatomie", "2026-12-12", { themaId: ANATOMIE }),
    ];

    expect(kommendeTermine(termine, KARDIOLOGIE, "2026-12-10").map((t) => t.name)).toEqual([
      "heute",
      "Klausur in einem Jahr",
    ]);
  });
});

describe("Abstand zum Termin als Text", () => {
  test("heute, morgen, sonst in ganzen Tagen, wie im Mockup", () => {
    const t = (schluessel: Schluessel, werte?: Record<string, string>) => uebersetzen("de", schluessel, werte);

    expect(abstandText("2026-12-10", "2026-12-10", t)).toBe("heute");
    expect(abstandText("2026-12-11", "2026-12-10", t)).toBe("morgen");
    expect(abstandText("2027-01-01", "2026-12-10", t)).toBe("in 22 Tagen");
  });
});
