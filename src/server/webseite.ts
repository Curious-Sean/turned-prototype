import { dekodieren, htmlLesen, textGlaetten } from "../shared/html-text";
import { GANZ, PDF, einlesen, vorpruefen } from "./dokumente/material";
import { desktopApp, type Fensterabruf } from "./desktop";
import { KalenderAbrufFehler, oeffentlichAbrufen, type Abruf, type AbrufOptionen } from "./kalender-abruf";

export type { Fensterabruf };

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

/** Ticket 724: der Inhalt einer Seite für eine Person, mit ihrem Schlüssel für Jina Reader, falls sie einen hat. */
export type Seitenlesen = (personId: string, adresse: string) => ReturnType<typeof seiteLesen>;

/** Ticket 724: ein fremder Dienst wie Jina Reader, der eine Seite in seinem Browser lädt. Ihr HTML, oder null. */
export type Fremdleser = (adresse: string) => Promise<string | null>;

export function webAbrufen(adresse: string, o: AbrufOptionen = {}): Promise<Abruf> {
  return oeffentlichAbrufen(
    adresse.replace(/^http:/i, "https:"),
    { accept: "text/html, application/pdf, text/plain;q=0.9, */*;q=0.1", "user-agent": "Turned (Lernplattform, Abruf auf Auftrag einer Person)" },
    { zeitlimitMs: ZEITLIMIT_MS, hoechstBytes: HOECHST_BYTES, ...o },
  );
}

/** Eine frei zugängliche Seite: ein PDF, wie es im Web liegt, oder der Text einer Webseite. "abstract": nur die Zusammenfassung eines Artikels. */
export type Seiteninhalt = { art: "pdf"; daten: Uint8Array; seiten: number } | { art: "text" | "abstract"; text: string };

/**
 * Der ganze Inhalt hinter einer Adresse. "gesperrt": Es gibt die Seite, ihr Text ist nicht frei zugänglich oder nicht
 * lesbar. "weg": Es gibt sie nicht, etwa weil das Modell die Adresse erfunden hat.
 */
export async function seiteLesen(
  adresse: string,
  abrufen: Webabruf,
  fenster = desktopApp.seiteImFenster,
  fremd: Fremdleser | null = null,
): Promise<Seiteninhalt | "gesperrt" | "weg"> {
  const inhalt = await ohneFenster(adresse, abrufen);
  if (inhalt !== "fenster") return inhalt;
  // Ticket 723: Die App liest die Seite in einem eigenen Fenster wie ein Browser, auf einem Server gibt es das nicht.
  const gelesen = fenster ? await fenster(adresse) : null;
  if (gelesen) return BEZAHLSCHRANKE.test(gelesen.html) ? "gesperrt" : pdfInhalt(gelesen.pdf);
  // Ticket 724: sonst Jina Reader, nur mit dem Schlüssel der Person.
  const html = fremd ? await fremd(adresse) : null;
  return html === null ? "gesperrt" : htmlText(html);
}

/** "fenster": Turned kann die Seite so nicht lesen, ein Browser vielleicht schon. */
async function ohneFenster(adresse: string, abrufen: Webabruf): Promise<Seiteninhalt | "gesperrt" | "weg" | "fenster"> {
  const pmc = pmcNummer(adresse);
  const pubmed = /^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/?(?:[?#]|$)/i.exec(adresse)?.[1];
  try {
    if (pubmed !== undefined || pmc !== null) await ncbiPlatz();
    const { daten, typ } = await abrufen(pubmed !== undefined ? PUBMED_DIENST + pubmed : pmc === null ? adresse : PMC_DIENST + pmc);
    if (pubmed !== undefined) return pubmedAbstract(daten.toString("utf8"));
    if (pmc !== null) return pmcText(daten.toString("utf8"));
    if (daten.subarray(0, 5).toString("latin1") === "%PDF-") return await pdfInhalt(new Uint8Array(daten));
    if (/^text\/plain/i.test(typ)) return alsText(dekodieren(daten, typ));
    if (!/html/i.test(typ)) return "gesperrt";
    const html = dekodieren(daten, typ);
    const inhalt = htmlText(html);
    // Zu wenig Text: Die Seite baut ihren Inhalt vielleicht erst im Browser auf.
    return inhalt === "gesperrt" && !BEZAHLSCHRANKE.test(html) ? "fenster" : inhalt;
  } catch (fehler) {
    // Eine Adresse im eigenen Netz bleibt gesperrt, auch für das Fenster.
    if (fehler instanceof KalenderAbrufFehler) return fehler.weg ? "weg" : fehler.grund === "nicht_erreichbar" ? "fenster" : "gesperrt";
    throw fehler;
  }
}

async function pdfInhalt(daten: Uint8Array): Promise<Seiteninhalt | "gesperrt"> {
  const geprueft = await vorpruefen("seite.pdf", daten);
  return geprueft.ok ? { art: "pdf", daten, seiten: geprueft.seitenzahl } : "gesperrt";
}

/** Der Text eines Inhalts für das Modell. */
export async function inhaltAlsText(inhalt: Seiteninhalt): Promise<string> {
  if (inhalt.art !== "pdf") return inhalt.text;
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

/**
 * Ticket 773: Ohne Schlüssel nimmt E-Utilities drei Anfragen pro Sekunde an und lehnt weitere ab. Die Seiten einer Suche
 * liest Turned gleichzeitig, darum gehen die Anfragen dorthin mit Abstand hinaus.
 */
const NCBI_ABSTAND_MS = 500;
let ncbiFreiAb = 0;
async function ncbiPlatz(): Promise<void> {
  const jetzt = Date.now();
  const start = Math.max(jetzt, ncbiFreiAb);
  ncbiFreiAb = start + NCBI_ABSTAND_MS;
  if (start > jetzt) await new Promise((fertig) => setTimeout(fertig, start - jetzt));
}

/** Ticket 773: PubMed lehnt den Abruf seiner Seiten ab. Das Abstract gibt es über denselben Dienst. */
const PUBMED_DIENST = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=";

function pubmedAbstract(xml: string): Seiteninhalt | "gesperrt" {
  const titel = /<ArticleTitle[^>]*>[\s\S]*?<\/ArticleTitle>/.exec(xml)?.[0] ?? "";
  const abschnitte = [...xml.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(([, attribute = "", text = ""]) => {
    const name = /\bLabel="([^"]*)"/.exec(attribute)?.[1];
    return `<p>${name === undefined ? "" : `${name}: `}${text}</p>`;
  });
  if (abschnitte.length === 0) return "gesperrt";
  return { art: "abstract", text: textGlaetten(htmlLesen(titel.replace(/ArticleTitle/g, "p") + abschnitte.join(""))) };
}

/** Das Zeichen, mit dem Verlage Google eine Bezahlschranke melden (schema.org, "isAccessibleForFree"). */
const BEZAHLSCHRANKE = /"isAccessibleForFree"\s*:\s*"?false/i;

/** Der Text einer Webseite, ausser hinter einer gemeldeten Bezahlschranke. */
function htmlText(html: string): Seiteninhalt | "gesperrt" {
  if (BEZAHLSCHRANKE.test(html)) return "gesperrt";
  return alsText(htmlLesen(html));
}

function alsText(roh: string): Seiteninhalt | "gesperrt" {
  const text = textGlaetten(roh);
  return text.length < MINDESTENS_ZEICHEN ? "gesperrt" : { art: "text", text };
}
