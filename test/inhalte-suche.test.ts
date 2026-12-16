import { describe, expect, test } from "vitest";
import { inhalteFiltern } from "../src/shared/inhalte-suche";
import type { InhaltEintrag } from "../src/shared/schemas";

// Ticket 36: Die Suche unter Inhalte läuft im Browser über Titel und Text der Einträge einer Art (01-architektur.md,
// "Drei Arten von Suche").

const eintrag = (id: string, titel: string, text: string): InhaltEintrag => ({ id, titel, text, ort: "", themaId: null, sessionId: null });
const HERZ = eintrag("00000000-0000-4000-8000-000000000001", "Herzzyklus", "Systole vor Diastole");
const NIERE = eintrag("00000000-0000-4000-8000-000000000002", "Nephron", "Die Henle-Schleife konzentriert den Harn");
const ACE = eintrag("00000000-0000-4000-8000-000000000003", "ACE-Hemmer", "senken die Nachlast bei Herzinsuffizienz");
const ALLE = [HERZ, NIERE, ACE];

describe("Suche unter Inhalte", () => {
  test("ohne Anfrage stehen alle Einträge in ihrer Reihenfolge da", () => {
    expect(inhalteFiltern(ALLE, "")).toEqual(ALLE);
    expect(inhalteFiltern(ALLE, "   ")).toEqual(ALLE);
  });

  test("findet im Titel und im Text, ohne Rücksicht auf Gross- und Kleinschreibung", () => {
    expect(inhalteFiltern(ALLE, "nephron")).toEqual([NIERE]);
    expect(inhalteFiltern(ALLE, "DIASTOLE")).toEqual([HERZ]);
  });

  test("findet Teilwörter: Insuffizienz findet Herzinsuffizienz", () => {
    expect(inhalteFiltern(ALLE, "insuffizienz")).toEqual([ACE]);
  });

  test("mehrere Wörter: jedes muss vorkommen, in Titel oder Text", () => {
    expect(inhalteFiltern(ALLE, "herz nachlast")).toEqual([ACE]);
    expect(inhalteFiltern(ALLE, "herz")).toEqual([HERZ, ACE]);
    expect(inhalteFiltern(ALLE, "herz harn")).toEqual([]);
  });
});
