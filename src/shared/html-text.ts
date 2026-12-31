import { parse, type DefaultTreeAdapterTypes } from "parse5";

// Der Leser für HTML: für Webseiten aus der Suche im Web (Ticket 708) und für hochgeladene .html-Dateien (Ticket 721).
// Liegt in shared, weil auch der Browser damit die Seiten einer gewählten Datei zählt.

/** Text aus Bytes, im Zeichensatz aus `typ` (Content-Type) oder aus `<meta charset>`, sonst UTF-8. */
export function dekodieren(daten: Uint8Array, typ = ""): string {
  const satz =
    /charset=["']?([\w-]+)/i.exec(typ)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(daten.subarray(0, 2048)))?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(satz).decode(daten);
  } catch {
    return new TextDecoder().decode(daten);
  }
}

type Knoten = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

/** Was auf einer Webseite nicht zum Text gehört. */
const OHNE_TEXT = new Set(["script", "style", "noscript", "template", "svg", "nav", "header", "footer", "aside", "form", "button", "iframe", "head"]);
/** Hier beginnt und endet eine Zeile. */
const ABSATZ = new Set(["p", "div", "section", "article", "main", "ul", "ol", "li", "table", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "figcaption", "dt", "dd", "sec", "caption"]);

function istElement(k: Knoten): k is Element {
  return "tagName" in k;
}

function finden(kinder: Knoten[], name: string): Element[] {
  return kinder.filter(istElement).flatMap((k) => (k.tagName === name ? [k] : finden(k.childNodes, name)));
}

function textVon(k: Knoten): string {
  if (k.nodeName === "#text") return (k as DefaultTreeAdapterTypes.TextNode).value.replace(/\s+/g, " ");
  if (!istElement(k) || OHNE_TEXT.has(k.tagName)) return "";
  if (k.tagName === "br") return "\n";
  const innen = k.childNodes.map(textVon).join("");
  if (k.tagName === "td" || k.tagName === "th") return `${innen.trim()} | `;
  return ABSATZ.has(k.tagName) ? `\n${innen}\n` : innen;
}

/** Leerraum wie im Text einer Seite: einfache Leerzeichen, höchstens eine Leerzeile. */
export function textGlaetten(roh: string): string {
  return roh.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Der Text einer Webseite, aus `<main>` oder dem einzigen `<article>`, sonst aus der ganzen Seite. */
export function htmlLesen(html: string): string {
  const seite = parse(html).childNodes;
  const artikel = finden(seite, "article");
  const kern = [...finden(seite, "main").slice(0, 1), ...(artikel.length === 1 ? artikel : [])].map(textVon).find((t) => t.trim() !== "");
  return textGlaetten(kern ?? seite.map(textVon).join(""));
}
