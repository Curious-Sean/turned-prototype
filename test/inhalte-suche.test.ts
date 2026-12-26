import { describe, expect, test } from "vitest";
import { freitextFiltern, inhalteFiltern, papierkorbFiltern } from "../src/shared/inhalte-suche";
import type { InhaltEintrag, PapierkorbEintrag } from "../src/shared/schemas";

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

// Ticket 323: Die Suche der Seitenleiste versteht Freitext, Wortfolgen in Anführungszeichen müssen genau so vorkommen.
describe("Suche nach Freitext in der Seitenleiste", () => {
  const NYHA = eintrag("00000000-0000-4000-8000-000000000004", "Stadien", "Herzinsuffizienz nach NYHA III mit Dyspnoe");
  const MIT_NYHA = [...ALLE, NYHA];

  test("ein ganzer Satz findet, was eines seiner tragenden Wörter enthält, Füllwörter zählen nicht", () => {
    expect(freitextFiltern(MIT_NYHA, "Ich will die Nachlast bei Herzinsuffizienz lernen")).toEqual([ACE, NYHA]);
    expect(freitextFiltern(MIT_NYHA, "Was ist die Henle-Schleife?")).toEqual([NIERE]);
  });

  test("ein Treffer im Titel steht vor Treffern nur im Text", () => {
    expect(freitextFiltern(MIT_NYHA, "Stadien der Herzinsuffizienz")).toEqual([NYHA, ACE]);
  });

  test("eine Wortfolge in Anführungszeichen muss Zeichen für Zeichen so vorkommen, auch typografisch gesetzt (Ticket 363)", () => {
    expect(freitextFiltern(MIT_NYHA, 'Herzinsuffizienz "NYHA III"')).toEqual([NYHA]);
    expect(freitextFiltern(MIT_NYHA, "„NYHA III“")).toEqual([NYHA]);
    expect(freitextFiltern(MIT_NYHA, '"NYHA IV"')).toEqual([]);
    // Auch mitten in einem Wort.
    expect(freitextFiltern(MIT_NYHA, '"Herz"')).toEqual([HERZ, ACE, NYHA]);
  });

  test("Gross- und Kleinschreibung und Leerzeichen in Anführungszeichen zählen mit (Ticket 363)", () => {
    expect(freitextFiltern(MIT_NYHA, '"nyha iii"')).toEqual([]);
    expect(freitextFiltern(MIT_NYHA, '"NYHA  III"')).toEqual([]);
    expect(freitextFiltern(MIT_NYHA, '"herz"')).toEqual([]);
    const KUNSTHERZ = eintrag("00000000-0000-4000-8000-000000000005", "Kunstherz", "Das Herz schlägt. Herz.");
    // "Herz " findet nur "Herz" mit einem Leerzeichen danach, nicht "Herzzyklus", "Herzinsuffizienz" oder "Herz." am Ende.
    expect(freitextFiltern([HERZ, ACE, KUNSTHERZ], '"Herz "')).toEqual([KUNSTHERZ]);
    expect(freitextFiltern([eintrag("00000000-0000-4000-8000-000000000006", "Herz", "Herz.")], '"Herz "')).toEqual([]);
    // " Herz" verlangt ein Leerzeichen davor, auch am Textanfang.
    expect(freitextFiltern([HERZ, KUNSTHERZ], '" Herz"')).toEqual([KUNSTHERZ]);
    expect(freitextFiltern([HERZ], '" Herz"')).toEqual([]);
  });

  test("ein Anführungszeichen ohne Gegenstück gilt als freier Text", () => {
    expect(freitextFiltern(MIT_NYHA, '"nephron')).toEqual([NIERE]);
  });
});

describe("Suche im Papierkorb (Ticket 361)", () => {
  const korb = (titel: string, text: string): PapierkorbEintrag => ({ art: "notiz", id: "00000000-0000-4000-8000-000000000009", titel, text, geloeschtAm: "2026-12-22T10:00:00.000Z" });
  const A = korb("Herzzyklus", "Systole vor Diastole");
  const B = korb("Nephron", "Henle-Schleife");

  test("findet in Titel und Text, ohne Wort bleiben alle", () => {
    expect(papierkorbFiltern([A, B], "")).toEqual([A, B]);
    expect(papierkorbFiltern([A, B], "HERZ")).toEqual([A]);
    expect(papierkorbFiltern([A, B], "henle schleife")).toEqual([B]);
    expect(papierkorbFiltern([A, B], "niere")).toEqual([]);
  });
});
