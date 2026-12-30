import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { GANZ, PDF, einlesen, vorpruefen } from "./dokumente/material";
import { KalenderAbrufFehler, oeffentlichAbrufen, type Abruf, type AbrufOptionen } from "./kalender-abruf";

// Ticket 708, ADR 0017: der ganze Text einer Seite aus dem Web, wo er frei zugänglich ist. Turned umgeht keine
// Bezahlschranke: Lehnt eine Seite den Abruf ab, nennt sie sich selbst kostenpflichtig oder hat sie keinen Text, gibt es
// keinen ganzen Text. Der Abruf erreicht nur öffentliche Adressen, siehe kalender-abruf.ts.

/** Startwerte ohne Evidenz. Ein langes PDF einer Leitlinie hat einige Megabyte. */
const ZEITLIMIT_MS = 20_000;
const HOECHST_BYTES = 30 * 1024 * 1024;

/**
 * Kürzerer Text ist nicht der ganze Text einer Quelle, sondern etwa "Checking your browser" oder die Hülle einer Seite, die
 * ihren Inhalt erst im Browser lädt. Startwert ohne Evidenz.
 */
const MINDESTENS_ZEICHEN = 500;

export type Webabruf = (adresse: string) => Promise<Abruf>;

export function webAbrufen(adresse: string, o: AbrufOptionen = {}): Promise<Abruf> {
  return oeffentlichAbrufen(
    adresse.replace(/^http:/i, "https:"),
    { accept: "text/html, application/pdf, text/plain;q=0.9, */*;q=0.1", "user-agent": "Turned (Lernplattform, Abruf auf Auftrag einer Person)" },
    { zeitlimitMs: ZEITLIMIT_MS, hoechstBytes: HOECHST_BYTES, ...o },
  );
}

/** Eine frei zugängliche Seite: ein PDF, wie es im Web liegt, oder der Text einer Webseite. */
export type Seiteninhalt = { art: "pdf"; daten: Uint8Array; seiten: number } | { art: "text"; text: string };

/**
 * Der ganze Inhalt hinter einer Adresse. "gesperrt": Es gibt die Seite, ihr Text ist nicht frei zugänglich oder nicht
 * lesbar. "weg": Es gibt sie nicht, etwa weil das Modell die Adresse erfunden hat.
 */
export async function seiteLesen(adresse: string, abrufen: Webabruf): Promise<Seiteninhalt | "gesperrt" | "weg"> {
  const pmc = pmcNummer(adresse);
  try {
    const { daten, typ } = await abrufen(pmc === null ? adresse : PMC_DIENST + pmc);
    if (pmc !== null) return pmcText(daten.toString("utf8"));
    if (daten.subarray(0, 5).toString("latin1") === "%PDF-") {
      const bytes = new Uint8Array(daten);
      const geprueft = await vorpruefen("seite.pdf", bytes);
      return geprueft.ok ? { art: "pdf", daten: bytes, seiten: geprueft.seitenzahl } : "gesperrt";
    }
    if (/^text\/plain/i.test(typ)) return alsText(dekodieren(daten, typ));
    return /html/i.test(typ) ? htmlText(dekodieren(daten, typ)) : "gesperrt";
  } catch (fehler) {
    if (fehler instanceof KalenderAbrufFehler) return fehler.weg ? "weg" : "gesperrt";
    throw fehler;
  }
}

/** Der Text eines Inhalts für das Modell. */
export async function inhaltAlsText(inhalt: Seiteninhalt): Promise<string> {
  if (inhalt.art === "text") return inhalt.text;
  const { seiten } = await einlesen("seite.pdf", inhalt.daten, PDF, undefined, GANZ);
  return seiten.map((s) => `[S. ${String(s.nr)}]\n${s.text}`).join("\n\n");
}

/**
 * PubMed Central erlaubt den automatischen Abruf nur über eigene Dienste (pmc.ncbi.nlm.nih.gov/tools/openftlist, gelesen
 * am 30.12.2026). E-Utilities ist einer davon und liefert den Artikel als XML. Ohne Freigabe des Verlags fehlt darin `<body>`.
 */
const PMC_DIENST = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=";

function pmcNummer(adresse: string): string | null {
  const { hostname, pathname } = new URL(adresse);
  if (hostname !== "pmc.ncbi.nlm.nih.gov" && !(/^(www\.)?ncbi\.nlm\.nih\.gov$/.test(hostname) && pathname.startsWith("/pmc/"))) return null;
  return /PMC(\d+)/i.exec(pathname)?.[1] ?? null;
}

function pmcText(xml: string): Seiteninhalt | "gesperrt" {
  const teil = (name: string) => new RegExp(`<${name}[ >][\\s\\S]*?</${name}>`).exec(xml)?.[0] ?? "";
  const text = teil("body");
  // Als HTML gelesen, damit ein einziger Leser genügt. `<body>` und `<title>` haben dort eine eigene Bedeutung.
  const html = (teil("article-title") + teil("abstract") + text).replace(/<(\/?)(?:body|title|article-title)(?=[ >])/g, "<$1p").replace(/<([\w-]+)([^<>]*)\/>/g, "<$1$2></$1>");
  return text === "" ? "gesperrt" : htmlText(html);
}

function dekodieren(daten: Buffer, typ: string): string {
  const satz = /charset=["']?([\w-]+)/i.exec(typ)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(daten.subarray(0, 2048).toString("latin1"))?.[1] ?? "utf-8";
  try {
    return new TextDecoder(satz).decode(daten);
  } catch {
    return daten.toString("utf8");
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

/** Der Text einer Webseite, aus `<main>` oder dem einzigen `<article>`, sonst aus der ganzen Seite. */
function htmlText(html: string): Seiteninhalt | "gesperrt" {
  // Das Zeichen, mit dem Verlage Google eine Bezahlschranke melden (schema.org, "isAccessibleForFree").
  if (/"isAccessibleForFree"\s*:\s*"?false/i.test(html)) return "gesperrt";
  const seite = parse(html).childNodes;
  const artikel = finden(seite, "article");
  const kern = [...finden(seite, "main").slice(0, 1), ...(artikel.length === 1 ? artikel : [])].map(textVon).find((t) => t.trim() !== "");
  return alsText(kern ?? seite.map(textVon).join(""));
}

function alsText(roh: string): Seiteninhalt | "gesperrt" {
  const text = roh.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return text.length < MINDESTENS_ZEICHEN ? "gesperrt" : { art: "text", text };
}
