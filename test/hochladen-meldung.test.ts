import { describe, expect, test } from "vitest";
import type { DokumentHochgeladen } from "../src/shared/schemas";
import { de } from "../src/shared/woerterbuch/de";
import type { Ergebnis } from "../src/web/api";
import { hochladenMeldungen } from "../src/web/Dokumente";

// Ticket 777: Nach einem gelungenen Hochladen steht das Dokument in der Liste, eine Meldung kommt nur bei einem Problem.

const oben = (ohneZeitmarken = false) => ({ ok: true, wert: { art: "transkript", seitenzahl: 2, ohneZeitmarken } }) as Ergebnis<DokumentHochgeladen>;
const gescheitert: Ergebnis<DokumentHochgeladen> = { ok: false, status: 400, code: "datei_unlesbar" };
const text = (ergebnisse: Ergebnis<DokumentHochgeladen>[]) =>
  hochladenMeldungen(ergebnisse, (s, werte = {}) => de[s].replace(/\{(\w+)\}/g, (_, name: string) => werte[name] ?? "")).text;

describe("Meldung nach dem Hochladen", () => {
  test("Erfolg meldet nichts, bei einer Datei und bei mehreren", () => {
    expect(text([oben()])).toBe("");
    expect(text([oben(), oben()])).toBe("");
  });

  test("ein Teilfehler nennt die Zahl der hochgeladenen Dateien und den Grund", () => {
    expect(text([oben(), gescheitert])).toBe(`1 von 2 Dateien hochgeladen. ${de["upload.fehler.datei_unlesbar"]}`);
  });

  test("fehlende Zeitmarken melden auch nach einem gelungenen Hochladen", () => {
    expect(text([oben(true)])).toBe(de["upload.hinweis.ohne_zeitmarken"]);
  });
});
