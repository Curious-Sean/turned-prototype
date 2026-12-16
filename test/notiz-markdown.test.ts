import { describe, expect, test } from "vitest";
import { markdownAusBloecken } from "../src/server/notiz-markdown";
import type { NotizBlock } from "../src/shared/schemas";

// Markdown einer eigenen Notiz für Suche und Turny (Tickets 96, 97 und 112). Verlustbehaftet erlaubt: die Farbe beim
// Hervorheben, Ausrichtung, Bildbreite und ob ein Toggle offen ist gehen verloren, der Text bleibt. Unterstreichen und
// Textfarbe bleiben als HTML-Tag (Ticket 112). Die Blöcke folgen
// dem JSON von BlockNote 0.57.

let naechsteId = 0;
function block(type: string, content: unknown, props: Record<string, unknown> = {}, children: NotizBlock[] = []): NotizBlock {
  naechsteId += 1;
  return { id: String(naechsteId), type, props, content, children };
}
const text = (t: string, styles: Record<string, unknown> = {}) => ({ type: "text", text: t, styles });

describe("Markdown aus BlockNote-JSON", () => {
  test("Absätze, Überschriften und Auszeichnungen im Text", () => {
    const md = markdownAusBloecken([
      block("heading", [text("Herzzyklus")], { level: 1 }),
      block("paragraph", [
        text("Die "),
        text("Systole", { bold: true }),
        text(" folgt der "),
        text("Diastole", { italic: true, textColor: "red" }),
        text(", nicht "),
        text("umgekehrt", { strike: true }),
        text(". Kurz: "),
        text("EKG", { code: true }),
        text(" und "),
        text("unterstrichen", { underline: true, backgroundColor: "yellow" }),
        text("."),
      ]),
      block("heading", [text("Phasen")], { level: 3 }),
      block("paragraph", [text("Mehr bei "), { type: "link", href: "https://example.org/herz", content: [text("Quelle")] }]),
    ]);

    expect(md).toBe(
      [
        "# Herzzyklus",
        "",
        "Die **Systole** folgt der *<span style=\"color: #e93147\">Diastole</span>*, nicht ~~umgekehrt~~. Kurz: `EKG` und ==<u>unterstrichen</u>==.",
        "",
        "### Phasen",
        "",
        "Mehr bei [Quelle](https://example.org/herz)",
      ].join("\n"),
    );
  });

  test("Listen, auch verschachtelt, nummeriert und zum Abhaken", () => {
    const md = markdownAusBloecken([
      block("bulletListItem", [text("Vorhof")], {}, [block("bulletListItem", [text("rechts")]), block("bulletListItem", [text("links")])]),
      block("bulletListItem", [text("Kammer")]),
      block("numberedListItem", [text("Füllung")]),
      block("numberedListItem", [text("Anspannung")]),
      block("checkListItem", [text("lernen")], { checked: true }),
      block("checkListItem", [text("wiederholen")], { checked: false }),
    ]);

    expect(md).toBe(
      ["- Vorhof", "  - rechts", "  - links", "- Kammer", "", "1. Füllung", "2. Anspannung", "", "- [x] lernen", "- [ ] wiederholen"].join(
        "\n",
      ),
    );
  });

  test("Zitat, Code, Toggle, Trennlinie, Bild und Tabelle", () => {
    const md = markdownAusBloecken([
      block("quote", [text("Lernen ist Abrufen.")]),
      block("codeBlock", [text("a = 1\nb = 2")], { language: "python" }),
      block("toggleListItem", [text("Merkhilfe")], {}, [block("paragraph", [text("versteckt")])]),
      block("divider", undefined),
      block("image", undefined, { url: "https://example.org/herz.png", caption: "Herz" }),
      block("table", {
        type: "tableContent",
        columnWidths: [undefined, undefined],
        headerRows: 1,
        rows: [
          { cells: [{ type: "tableCell", props: {}, content: [text("Phase")] }, { type: "tableCell", props: {}, content: [text("Dauer")] }] },
          { cells: [[text("Systole")], [text("0,3 s | kurz")]] },
        ],
      }),
    ]);

    expect(md).toBe(
      [
        "> Lernen ist Abrufen.",
        "",
        "```python",
        "a = 1",
        "b = 2",
        "```",
        "",
        "- Merkhilfe",
        "  versteckt",
        "",
        "---",
        "",
        "![Herz](https://example.org/herz.png)",
        "",
        "| Phase | Dauer |",
        "| --- | --- |",
        "| Systole | 0,3 s \\| kurz |",
      ].join("\n"),
    );
  });

  test("Hervorheben in den 6 Farben von Obsidian wird ==, andere Farben fallen weg", () => {
    const md = markdownAusBloecken([
      block("paragraph", [
        text("rot", { backgroundColor: "red" }),
        text(" "),
        text("orange", { backgroundColor: "orange" }),
        text(" "),
        text("gelb", { backgroundColor: "yellow" }),
        text(" "),
        text("grün", { backgroundColor: "green" }),
        text(" "),
        text("blau", { backgroundColor: "blue" }),
        text(" "),
        text("lila", { backgroundColor: "purple" }),
        text(" "),
        text("grau", { backgroundColor: "gray" }),
        text(" und "),
        text("fett markiert ", { bold: true, backgroundColor: "green" }),
        text("Ende"),
      ]),
    ]);

    expect(md).toBe("==rot== ==orange== ==gelb== ==grün== ==blau== ==lila== grau und ==**fett markiert**== Ende");
  });

  test("Unterstreichen wird <u>, Textfarbe in den 6 Farben von Obsidian ein <span> mit Farbe, andere Textfarben fallen weg", () => {
    const md = markdownAusBloecken([
      block("paragraph", [
        text("Vorlast", { underline: true }),
        text(" "),
        text("rot", { textColor: "red" }),
        text(" "),
        text("orange", { textColor: "orange" }),
        text(" "),
        text("gelb", { textColor: "yellow" }),
        text(" "),
        text("grün", { textColor: "green" }),
        text(" "),
        text("blau", { textColor: "blue" }),
        text(" "),
        text("lila", { textColor: "purple" }),
        text(" "),
        text("grau", { textColor: "gray" }),
        text(" und "),
        text("alles ", { bold: true, underline: true, textColor: "blue", backgroundColor: "yellow" }),
        text("Ende 🫀"),
      ]),
    ]);

    expect(md).toBe(
      "<u>Vorlast</u> " +
        '<span style="color: #e93147">rot</span> <span style="color: #ec7500">orange</span> ' +
        '<span style="color: #e0ac00">gelb</span> <span style="color: #08b94e">grün</span> ' +
        '<span style="color: #086ddd">blau</span> <span style="color: #7852ee">lila</span> grau und ' +
        '==**<span style="color: #086ddd"><u>alles</u></span>**== Ende 🫀',
    );
  });

  test("Bild aus der Ablage von turned und Trennlinie", () => {
    const md = markdownAusBloecken([
      block("paragraph", [text("oben")]),
      block("divider", undefined),
      block("image", undefined, { url: "/api/notiz-bilder/0b6f7c1e-2f4a-4c1b-9a51-4b7a0e0f9d11", caption: "", name: "herz.png" }),
    ]);

    expect(md).toBe(["oben", "", "---", "", "![](/api/notiz-bilder/0b6f7c1e-2f4a-4c1b-9a51-4b7a0e0f9d11)"].join("\n"));
  });

  test("Überschriften bis Ebene 6, eine Toggle-Überschrift zeigt ihren Inhalt darunter ohne Einzug", () => {
    const md = markdownAusBloecken([
      block("heading", [text("Vier")], { level: 4 }),
      block("heading", [text("Fünf")], { level: 5 }),
      block("heading", [text("Sechs")], { level: 6 }),
      block("heading", [text("Aufklappen")], { level: 2, isToggleable: true }, [
        block("paragraph", [text("versteckter Absatz")]),
        block("bulletListItem", [text("Punkt")]),
      ]),
      block("toggleListItem", [text("Toggle")], {}, [block("toggleListItem", [text("innen")], {}, [block("paragraph", [text("tief")])])]),
    ]);

    expect(md).toBe(
      [
        "#### Vier",
        "",
        "##### Fünf",
        "",
        "###### Sechs",
        "",
        "## Aufklappen",
        "",
        "versteckter Absatz",
        "",
        "- Punkt",
        "",
        "- Toggle",
        "  - innen",
        "    tief",
      ].join("\n"),
    );
  });

  test("eine unbekannte Blockart behält ihren Text, leere Absätze fallen weg", () => {
    const md = markdownAusBloecken([
      block("paragraph", []),
      block("eigeneArt", [text("bleibt lesbar")]),
      block("paragraph", [text("Ende")]),
    ]);

    expect(md).toBe("bleibt lesbar\n\nEnde");
  });
});
