import { describe, expect, test } from "vitest";
import { antwortAlsMarkdown, bloeckeAusMarkdown, titelAusMarkdown } from "../src/server/notiz-aus-antwort";
import { markdownAusBloecken } from "../src/server/notiz-markdown";

// Ticket 104: Aus Turnys Antwort wird Markdown, daraus Blöcke von BlockNote und ein Titel. Die Umwandlung zurück ins
// Markdown für Suche und Turny (Ticket 96) ist die Gegenprobe: Was hier hineingeht, kommt dort gleich heraus.

describe("Markdown wird Blöcke", () => {
  test("Überschriften, Absätze, Listen mit Einzug, Checkliste, Trennlinie und Tabelle kommen unverändert zurück", () => {
    const markdown = [
      "## Herzzyklus",
      "Die Systole hat zwei Phasen.\nDanach kommt die Diastole.",
      "1. Anspannung\n2. Austreibung\n   - Klappen offen\n   - Druck **hoch**",
      "- [x] Phasen gelernt\n- [ ] Drücke gelernt",
      "---",
      "| Phase | Dauer |\n| --- | --- |\n| Systole | 0,3 s |\n| Diastole | ~~0,4~~ 0,5 s |",
    ].join("\n\n");

    expect(markdownAusBloecken(bloeckeAusMarkdown(markdown))).toBe(markdown);
  });

  test("eingerückte Einträge werden Kinder des Eintrags darüber", () => {
    const [eintrag] = bloeckeAusMarkdown("- Vorlast\n  - Füllung\n- Nachlast");

    expect(eintrag?.children.map((b) => b.type)).toEqual(["bulletListItem"]);
    expect(eintrag?.children[0]?.content).toEqual([{ type: "text", text: "Füllung", styles: {} }]);
  });

  test("Zitat und Code werden Absätze mit ihrem Text, Links bleiben Links", () => {
    const bloecke = bloeckeAusMarkdown("> Lernen ist Abrufen.\n\nSiehe [Leitlinie](https://example.org/hi) und `ACE`.");

    expect(bloecke.map((b) => ({ type: b.type, content: b.content }))).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Lernen ist Abrufen.", styles: {} }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Siehe ", styles: {} },
          { type: "link", href: "https://example.org/hi", content: [{ type: "text", text: "Leitlinie", styles: {} }] },
          { type: "text", text: " und ", styles: {} },
          { type: "text", text: "ACE", styles: {} },
          { type: "text", text: ".", styles: {} },
        ],
      },
    ]);
  });

  test("eine Fundstelle in eckigen Klammern bleibt Text", () => {
    const [absatz] = bloeckeAusMarkdown("ACE-Hemmer senken die Nachlast. [skript.pdf S. 3]");

    expect(absatz?.content).toEqual([{ type: "text", text: "ACE-Hemmer senken die Nachlast. [skript.pdf S. 3]", styles: {} }]);
  });
});

describe("Titel aus der ersten Zeile", () => {
  test("ohne Zeichen für Überschrift, Liste und Auszeichnung", () => {
    expect(titelAusMarkdown("\n## Die **P-Welle**\nText")).toBe("Die P-Welle");
    expect(titelAusMarkdown("- *Vorlast* und Nachlast\n- mehr")).toBe("Vorlast und Nachlast");
  });

  test("ein Wort länger als 80 Zeichen wird hart gekürzt", () => {
    expect(titelAusMarkdown("x".repeat(100))).toBe(`${"x".repeat(80)} …`);
  });
});

describe("Antwort als Markdown", () => {
  const dokumente = [{ kurz: "D1", id: "00000000-0000-4000-8000-000000000001", dateiname: "skript.pdf", art: "pdf" as const }];

  test("Marken mit Zeilen werden Name und Seite, der Hinweis bleibt als Text, die Frage und verborgene Daten fallen weg", () => {
    const text =
      "[D1 S. 3 Z2-3] ACE-Hemmer senken die Nachlast.\n\n<hinweis kategorie=\"mechanismus\">Denk an den Druck.</hinweis>\n\n<frage>Warum?</frage><fragedaten>{}</fragedaten>";

    expect(antwortAlsMarkdown(text, dokumente)).toBe("[skript.pdf S. 3] ACE-Hemmer senken die Nachlast.\n\nDenk an den Druck.");
  });
});
