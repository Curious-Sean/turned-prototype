import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { einlesen, vorpruefen } from "../src/server/dokumente/material";

// Ticket 721: Word, PowerPoint und HTML lädt Turned hoch und übernimmt davon nur den Text, wie aus einer .txt-Datei.

function datei(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`buero/${name}`, import.meta.url)));
}

async function text(name: string, daten: Uint8Array): Promise<string> {
  const geprueft = await vorpruefen(name, daten);
  if (!geprueft.ok) throw new Error(geprueft.code);
  expect(geprueft.lesart.art).toBe("text");
  const { seiten } = await einlesen(name, daten, geprueft.lesart);
  return seiten.map((s) => s.text).join("\n");
}

describe("Word, PowerPoint und HTML", () => {
  test(".docx ergibt den Text seiner Absätze", async () => {
    expect(await text("Skript.DOCX", datei("skript.docx"))).toBe(
      "Herzinsuffizienz\nDie Ejektionsfraktion sinkt unter 40 %.\nVorlast & Nachlast\tsteigen",
    );
  });

  // Ticket 732: Jede Folie ist eine Seite mit ihrer Nummer im Original, auch eine Folie ohne Text.
  test(".pptx ergibt eine Seite je Folie, in der Reihenfolge der Präsentation", async () => {
    const daten = datei("vorlesung.pptx");
    const geprueft = await vorpruefen("vorlesung.pptx", daten);
    if (!geprueft.ok) throw new Error(geprueft.code);
    expect(geprueft.seitenzahl).toBe(4);
    const { seiten } = await einlesen("vorlesung.pptx", daten, geprueft.lesart);
    expect(seiten.map((s) => [s.nr, s.text])).toEqual([
      [1, "Zweite Folie\nLaktat steigt"],
      [2, ""],
      [3, "Zehnte Folie"],
      [4, "Erste Folie"],
    ]);
  });

  test(".html liest der Leser für Webseiten, auch eine kurze Seite", async () => {
    const html = "<html><head><title>T</title><script>alt()</script></head><body><nav>Menü</nav><main><h1>Niere</h1><p>Filtert &amp; reguliert.</p></main></body></html>";
    expect(await text("seite.htm", new TextEncoder().encode(html))).toBe("Niere\n\nFiltert & reguliert.");
  });

  test("eine kaputte .docx ist unlesbar", async () => {
    expect(await vorpruefen("kaputt.docx", new TextEncoder().encode("kein zip"))).toEqual({ ok: false, code: "datei_unlesbar" });
  });
});
