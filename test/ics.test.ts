import { describe, expect, test } from "vitest";
import { kalenderDatei } from "../src/server/ics";
import type { InhaltEintrag, Termin } from "../src/shared/schemas";

// ICS-Datei nach RFC 5545 (iCalendar). Ob sie sich in einem echten Kalender öffnet, prüft dieser Test nicht,
// nur das Format, das die Norm verlangt.

const JETZT = new Date("2026-12-10T08:30:00Z");

function termin(teil: Partial<Termin>): Termin {
  return {
    id: "0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f",
    themaId: "5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b",
    themaName: "Kardiologie",
    name: "Prüfung Kardiologie",
    art: "pruefung",
    prioritaet: "normal",
    datum: "2027-02-15",
    uhrzeit: null,
    endeDatum: null,
    endeUhrzeit: null,
    ...teil,
  };
}

/** Faltet die Zeilen wieder auf, wie ein Kalender beim Lesen: CRLF und ein Leerzeichen fallen weg (RFC 5545, 3.1). */
function aufgefaltet(datei: string): string[] {
  return datei.replaceAll("\r\n ", "").split("\r\n");
}

describe("ICS-Datei", () => {
  test("ein ganztägiger Termin: Datum ohne Uhrzeit, Ende am Folgetag, UID, Zeitstempel in UTC, Zeilen mit CRLF", () => {
    expect(kalenderDatei([termin({})], { jetzt: JETZT, sprache: "de" })).toBe(
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Turned//Termine//DE",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        "UID:0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f@turned",
        "DTSTAMP:20261210T083000Z",
        "DTSTART;VALUE=DATE:20270215",
        "DTEND;VALUE=DATE:20270216",
        "SUMMARY:Prüfung Kardiologie",
        "DESCRIPTION:Prüfung · Kardiologie",
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
        "END:VCALENDAR",
        "",
      ].join("\r\n"),
    );
  });

  test("ein Lerntermin mit Uhrzeit ohne Ende ist ein Zeitpunkt ohne DTEND, in der Ortszeit des Kalenders", () => {
    const zeilen = aufgefaltet(
      kalenderDatei([termin({ name: "Hirnnerven", art: "lerntermin", uhrzeit: "14:30" })], { jetzt: JETZT, sprache: "de" }),
    );
    expect(zeilen).toContain("DTSTART:20270215T143000");
    expect(zeilen.some((z) => z.startsWith("DTEND"))).toBe(false);
    expect(zeilen).toContain("DESCRIPTION:Lerntermin · Kardiologie");
    // Ein Lerntermin belegt Zeit, anders als ein ganztägiger Termin.
    expect(zeilen).not.toContain("TRANSP:TRANSPARENT");
  });

  test("ein Lerntermin mit Ende steht als Spanne mit diesem Ende", () => {
    const zeilen = aufgefaltet(
      kalenderDatei([termin({ art: "lerntermin", uhrzeit: "14:30", endeDatum: "2027-02-15", endeUhrzeit: "16:00" })], {
        jetzt: JETZT,
        sprache: "de",
      }),
    );
    expect(zeilen).toContain("DTSTART:20270215T143000");
    expect(zeilen).toContain("DTEND:20270215T160000");
  });

  test("ein übriger Termin ist ganztägig", () => {
    const zeilen = aufgefaltet(kalenderDatei([termin({ art: "uebrige" })], { jetzt: JETZT, sprache: "en" }));
    expect(zeilen).toContain("DTSTART;VALUE=DATE:20270215");
    expect(zeilen).toContain("DTEND;VALUE=DATE:20270216");
    expect(zeilen).toContain("DESCRIPTION:Other · Kardiologie");
  });

  test("ohne Termine ein leerer, gültiger Kalender", () => {
    expect(kalenderDatei([], { jetzt: JETZT, sprache: "de" })).toBe(
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Turned//Termine//DE\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nEND:VCALENDAR\r\n",
    );
  });

  test("Ende am Folgetag auch über Monats- und Jahresende", () => {
    const zeilen = aufgefaltet(kalenderDatei([termin({ datum: "2027-12-31" })], { jetzt: JETZT, sprache: "de" }));
    expect(zeilen).toContain("DTSTART;VALUE=DATE:20271231");
    expect(zeilen).toContain("DTEND;VALUE=DATE:20280101");
  });

  test("Backslash, Semikolon, Komma und Zeilenumbruch im Text stehen maskiert", () => {
    const zeilen = aufgefaltet(
      kalenderDatei([termin({ name: "Klausur; Teil 1, Kapitel \\ 2\nRaum B", themaName: "Innere, Teil A" })], {
        jetzt: JETZT,
        sprache: "de",
      }),
    );
    expect(zeilen).toContain("SUMMARY:Klausur\\; Teil 1\\, Kapitel \\\\ 2\\nRaum B");
    expect(zeilen).toContain("DESCRIPTION:Prüfung · Innere\\, Teil A");
  });

  test("Zeilen über 75 Byte sind gefaltet, ohne ein Zeichen zu teilen", () => {
    const name = "Abgabe Übungsblatt Größenordnungen äöü ".repeat(4).trim();
    const datei = kalenderDatei([termin({ name, art: "abgabe" })], { jetzt: JETZT, sprache: "de" });

    for (const zeile of datei.split("\r\n")) expect(new TextEncoder().encode(zeile).length).toBeLessThanOrEqual(75);
    expect(datei).not.toContain("�");
    expect(aufgefaltet(datei)).toContain(`SUMMARY:${name}`);
    expect(aufgefaltet(datei)).toContain("DESCRIPTION:Abgabe · Kardiologie");
  });

  test("Art auf Englisch, wenn die Person Englisch gewählt hat", () => {
    const zeilen = aufgefaltet(kalenderDatei([termin({ art: "abgabe" })], { jetzt: JETZT, sprache: "en" }));
    expect(zeilen).toContain("DESCRIPTION:Deadline · Kardiologie");
  });

  test("ein Todo mit Datum ist ganztägig, mit eigener UID, blockiert keine Zeit; eines ohne Datum fehlt", () => {
    const zeilen = aufgefaltet(
      kalenderDatei([], {
        jetzt: JETZT,
        sprache: "de",
        todos: [todo({ faellig: "2027-02-15" }), todo({ id: "7d0c1f9e-2b3a-4c5d-8e6f-0a1b2c3d4e5f", faellig: null })],
      }),
    );
    expect(zeilen).toEqual([
      ...zeilen.slice(0, 5),
      "BEGIN:VEVENT",
      "UID:todo-0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f@turned",
      "DTSTAMP:20261210T083000Z",
      "DTSTART;VALUE=DATE:20270215",
      "DTEND;VALUE=DATE:20270216",
      "SUMMARY:Fällig: Skript drucken",
      "DESCRIPTION:Todo · Kardiologie",
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  test("ein Todo mit Uhrzeit ist ein Zeitpunkt ohne Dauer: Beginn ohne Ende, blockiert keine Zeit", () => {
    const zeilen = aufgefaltet(
      kalenderDatei([], { jetzt: JETZT, sprache: "en", todos: [todo({ faellig: "2027-02-15", uhrzeit: "14:30", ort: "" })] }),
    );
    expect(zeilen).toContain("DTSTART:20270215T143000");
    expect(zeilen.some((z) => z.startsWith("DTEND"))).toBe(false);
    expect(zeilen).toContain("DESCRIPTION:To-do");
    expect(zeilen).toContain("TRANSP:TRANSPARENT");
  });

  // Ticket 389: Spannen und Termine ohne Thema. Entschieden nach Rückfrage bei Fable: Ein Termin mit Uhrzeit ohne Ende
  // ist ein Zeitpunkt, auch der Lerntermin (Ticket 402). Fehlt in einer Spanne eine Uhrzeit, gilt der Anfang oder das Ende des Tages.
  test("ein Termin ohne Thema nennt nur die Art, der Meilenstein heisst so", () => {
    const zeilen = aufgefaltet(kalenderDatei([termin({ art: "meilenstein", themaId: null, themaName: null })], { jetzt: JETZT, sprache: "de" }));
    expect(zeilen).toContain("DESCRIPTION:Persönlicher Meilenstein");
  });

  test("eine ganztägige Spanne endet am Tag nach dem letzten Tag", () => {
    const zeilen = aufgefaltet(kalenderDatei([termin({ endeDatum: "2027-02-17" })], { jetzt: JETZT, sprache: "de" }));
    expect(zeilen).toContain("DTSTART;VALUE=DATE:20270215");
    expect(zeilen).toContain("DTEND;VALUE=DATE:20270218");
  });

  test("eine Spanne mit Uhrzeiten; fehlt eine, gilt der Anfang oder das Ende des Tages", () => {
    const beide = aufgefaltet(
      kalenderDatei([termin({ uhrzeit: "08:00", endeDatum: "2027-02-17", endeUhrzeit: "12:00" })], { jetzt: JETZT, sprache: "de" }),
    );
    const nurAnfang = aufgefaltet(kalenderDatei([termin({ uhrzeit: "08:00", endeDatum: "2027-02-17" })], { jetzt: JETZT, sprache: "de" }));
    const nurEnde = aufgefaltet(
      kalenderDatei([termin({ endeDatum: "2027-02-17", endeUhrzeit: "12:00" })], { jetzt: JETZT, sprache: "de" }),
    );
    expect(beide).toEqual(expect.arrayContaining(["DTSTART:20270215T080000", "DTEND:20270217T120000"]));
    expect(nurAnfang).toEqual(expect.arrayContaining(["DTSTART:20270215T080000", "DTEND:20270218T000000"]));
    expect(nurEnde).toEqual(expect.arrayContaining(["DTSTART:20270215T000000", "DTEND:20270217T120000"]));
  });

  test("eine Prüfung mit Uhrzeit ohne Ende ist ein Zeitpunkt", () => {
    const zeilen = aufgefaltet(kalenderDatei([termin({ uhrzeit: "09:00" })], { jetzt: JETZT, sprache: "de" }));
    expect(zeilen).toContain("DTSTART:20270215T090000");
    expect(zeilen.some((z) => z.startsWith("DTEND"))).toBe(false);
  });

  test("ein eingeplantes Todo mit Fälligkeit gibt zwei Einträge: die eingeplante Zeit und die Fälligkeit (Ticket 461)", () => {
    const eingeplant = { anfang: "2027-02-10", anfangUhrzeit: "15:00", ende: "2027-02-10", endeUhrzeit: "16:00" };
    const zeilen = aufgefaltet(kalenderDatei([], { jetzt: JETZT, sprache: "de", todos: [todo({ ...eingeplant, faellig: "2027-02-15" })] }));
    expect(zeilen.filter((z) => /^(UID|DTSTART|DTEND|SUMMARY)/.test(z))).toEqual([
      "UID:todo-0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f-eingeplant@turned",
      "DTSTART:20270210T150000",
      "DTEND:20270210T160000",
      "SUMMARY:Skript drucken",
      "UID:todo-0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f@turned",
      "DTSTART;VALUE=DATE:20270215",
      "DTEND;VALUE=DATE:20270216",
      "SUMMARY:Fällig: Skript drucken",
    ]);
  });
});

function todo(teil: { id?: string; faellig: string | null; uhrzeit?: string; anfang?: string; anfangUhrzeit?: string; ende?: string; endeUhrzeit?: string; ort?: string }): InhaltEintrag {
  return {
    id: teil.id ?? "0b7c4c55-8d0e-4c47-9f61-1c2a3b4d5e6f",
    titel: "Skript drucken",
    text: "",
    ort: teil.ort ?? "Kardiologie",
    themaId: null,
    sessionId: null,
    todo: { zustand: "offen", todoPrioritaet: "normal", faellig: teil.faellig, uhrzeit: teil.uhrzeit ?? null, anfang: teil.anfang ?? null, anfangUhrzeit: teil.anfangUhrzeit ?? null, ende: teil.ende ?? null, endeUhrzeit: teil.endeUhrzeit ?? null, ordnerId: null },
  };
}
