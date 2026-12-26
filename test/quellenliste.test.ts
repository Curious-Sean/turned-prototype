import { describe, expect, test } from "vitest";
import type { Kontext } from "../src/shared/schemas";
import { zahlImKontext } from "../src/web/Quellenliste";

// Ticket 256: die Zahl am Knopf "Quellen" im Chat zählt, was Turny in der Session liest.

const leer: Kontext = { tokens: null, grenze: 170_000, mitschriftAn: false, planAn: true, dokumente: [], notizen: [], mitschriften: [] };
const dok = (id: string, an: boolean) => ({ id, kurz: "D1", dateiname: `${id}.pdf`, art: "pdf" as const, an, hinzugefuegt: false });

describe("zahlImKontext", () => {
  test("ohne Kontext und ohne eingeschaltete Einträge ist sie 0", () => {
    expect(zahlImKontext(null)).toBe(0);
    expect(zahlImKontext(leer)).toBe(0);
  });

  test("zählt Dokumente, Notizen, geholte Mitschriften und die eigene Mitschrift, nur wenn sie an sind", () => {
    const k: Kontext = {
      ...leer,
      mitschriftAn: true,
      dokumente: [dok("a", true), dok("b", false), dok("c", true)],
      notizen: [{ id: "n", titel: "N", an: true }],
      mitschriften: [{ id: "m", titel: "M", an: false }],
    };
    expect(zahlImKontext(k)).toBe(4);
  });
});
