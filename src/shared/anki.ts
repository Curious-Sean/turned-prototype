// Karteikarten mit Anki tauschen (Ticket 25 und 673). Format nach der Anleitung von Anki: UTF-8, Kopfzeilen "#schlüssel:wert",
// dann eine Zeile pro Notiz. https://docs.ankiweb.net/importing/text-files.html

/** So viele Karten nimmt Turned aus einer Datei. */
export const MEISTE_ANKI_KARTEN = 2000;
/** Was die Felder einer Karteikarte fassen, wie in `eigeneKarteSchema`. */
const LAENGSTE_FRAGE = 1000;
const LAENGSTE_ANTWORT = 2000;
/** Ein längeres Feld liest Turned nicht, sonst hielte eine verunglückte Datei den Server auf. */
const LAENGSTES_FELD = 20_000;

export interface AnkiKarte {
  frage: string;
  antwort: string;
}

export interface AnkiInhalt {
  /** Der Name des Stapels, wenn die Datei ihn nennt. Bei mehreren Stapeln der gemeinsame Oberstapel. */
  stapel: string | null;
  karten: AnkiKarte[];
  /** Karten ohne Frage oder Antwort, etwa weil dort nur ein Bild stand. */
  ohneText: number;
  zuLang: number;
  /** Übernommene Karten, zu denen ein Bild oder Ton gehört, der nicht mitkommt. */
  mitMedien: number;
  /** Notizen mit mehr Text als Frage und Antwort. Er kommt nicht mit. */
  weitereFelder: number;
}

const TRENNER: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", space: " ", pipe: "|", colon: ":" };

/** Die Zeilen der Datei als Felder. Ein Feld in Anführungszeichen darf Trennzeichen und Zeilenumbrüche enthalten. */
function zeilenLesen(text: string, trenner: string): string[][] {
  const zeilen: string[][] = [];
  let zeile: string[] = [];
  let feld = "";
  let zitiert = false;
  let i = 0;
  const zeileFertig = () => {
    zeile.push(feld);
    feld = "";
    if (zeile.some((f) => f.trim() !== "")) zeilen.push(zeile);
    zeile = [];
  };
  while (i < text.length) {
    const z = text.charAt(i);
    if (zitiert) {
      if (z !== '"') feld += z;
      else if (text.charAt(i + 1) === '"') {
        feld += '"';
        i++;
      } else zitiert = false;
    } else if (z === '"' && feld === "") zitiert = true;
    else if (z === "#" && feld === "" && zeile.length === 0 && (i === 0 || text.charAt(i - 1) === "\n")) {
      // Eine Kommentarzeile.
      const ende = text.indexOf("\n", i);
      i = ende === -1 ? text.length : ende;
    } else if (z === trenner) {
      zeile.push(feld);
      feld = "";
    } else if (z === "\n") zeileFertig();
    else feld += z;
    i++;
  }
  zeileFertig();
  return zeilen;
}

const HOCH: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻" };
const ZEICHEN: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

/** Hochgestelltes bleibt erkennbar, sonst würde aus 10<sup>3</sup> die Zahl 103. */
function hochgestellt(text: string): string {
  const zeichen = Array.from(text.replace(/<[^>]*>/g, "").trim());
  if (zeichen.length === 0) return "";
  return zeichen.every((z) => HOCH[z] !== undefined) ? zeichen.map((z) => HOCH[z]).join("") : `^(${zeichen.join("")})`;
}

function codepunkt(zahl: number): string {
  return zahl > 0 && zahl <= 0x10ffff ? String.fromCodePoint(zahl) : "";
}

const MEDIEN = /<img\b[^>]*>|\[sound:[^\]]*\]/gi;

/** Der Text eines Felds ohne HTML, Bilder und Töne. */
function alsText(feld: string, html: boolean): string {
  let text = feld.replace(MEDIEN, " ");
  if (html) {
    text = text
      .replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<sup\b[^>]*>([\s\S]*?)<\/sup>/gi, (_, innen: string) => hochgestellt(innen))
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<(?:br|hr)\b[^>]*>|<\/?(?:div|p|ul|ol|tr|table|h[1-6])\b[^>]*>/gi, "\n")
      .replace(/<\/t[dh]>/gi, " ")
      .replace(/<\/?[a-z][^>]*>/gi, "")
      .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(nbsp|lt|gt|quot|apos|amp));/gi, (_, hex?: string, dezimal?: string, name?: string) =>
        hex ? codepunkt(parseInt(hex, 16)) : dezimal ? codepunkt(Number(dezimal)) : (ZEICHEN[name?.toLowerCase() ?? ""] ?? ""),
      );
  }
  return text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Eine Lücke ohne weitere Lücke darin: {{c1::Text}} oder {{c1::Text::Hinweis}}. */
const LUECKE = /\{\{c(\d+)::((?:(?!\{\{c\d+::)[\s\S])*?)(?:::((?:(?!\{\{c\d+::)[\s\S])*?))?\}\}/;

/** Je Nummer der Lücken eine Karte, wie in Anki: Diese Lücken sind leer, die anderen ausgefüllt. */
function lueckenKarten(text: string, zusatz: string): AnkiKarte[] {
  const nummern = [...new Set([...text.matchAll(/\{\{c(\d+)::/g)].map((t) => t[1] ?? ""))].sort((a, b) => Number(a) - Number(b));
  return nummern.map((nummer) => {
    const antworten: string[] = [];
    let frage = text;
    for (let treffer = LUECKE.exec(frage); treffer; treffer = LUECKE.exec(frage)) {
      const [ganz, nr, inhalt = "", hinweis] = treffer;
      if (nr === nummer) antworten.push(inhalt.trim());
      const ersatz = nr === nummer ? `[${hinweis?.trim() ? hinweis.trim() : "…"}]` : inhalt;
      frage = frage.slice(0, treffer.index) + ersatz + frage.slice(treffer.index + ganz.length);
    }
    return { frage: frage.trim(), antwort: [antworten.filter((a) => a !== "").join(", "), zusatz].filter((a) => a !== "").join("\n\n") };
  });
}

/** "Medizin::Herz" ergibt "Herz", zusammen mit "Medizin::Lunge" ergibt es "Medizin", ohne gemeinsamen Oberstapel null. */
function gemeinsamerStapel(namen: string[]): string | null {
  const [erster, ...rest] = [...new Set(namen)].map((n) => n.split("::").map((t) => t.trim()));
  if (!erster) return null;
  const gemeinsam = erster.filter((_, i) => rest.every((r) => erster.slice(0, i + 1).every((t, k) => r[k] === t)));
  return gemeinsam.at(-1) || null;
}

/** Liest eine Textdatei aus Anki ("Notizen als Klartext"). null: Es ist keine Textdatei mit Frage und Antwort. */
export function ankiLesen(datei: string): AnkiInhalt | null {
  if (datei.includes("\0") || datei.startsWith("PK\u0003\u0004")) return null;
  const text = datei.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const kopf = new Map<string, string>();
  for (const zeile of text.split("\n")) {
    const treffer = /^#([a-z ]+):(.*)$/i.exec(zeile);
    if (!treffer) break;
    kopf.set((treffer[1] ?? "").trim().toLowerCase(), treffer[2] ?? "");
  }
  const genannt = kopf.get("separator") ?? "";
  const ersteZeile = text.split("\n").find((z) => z.trim() !== "" && !z.startsWith("#")) ?? "";
  const geraten = ["\t", ";", ","].find((t) => ersteZeile.includes(t)) ?? "\t";
  const trenner = TRENNER[genannt.trim().toLowerCase()] ?? (genannt.length === 1 ? genannt : geraten);
  const html = kopf.get("html")?.trim().toLowerCase() !== "false";

  const spalte = (name: string) => Number(kopf.get(`${name} column`) ?? 0) - 1;
  const stapelSpalte = spalte("deck");
  const keinText = new Set([spalte("guid"), spalte("notetype"), stapelSpalte, spalte("tags")]);
  const zeilen = zeilenLesen(text, trenner);
  const stapel = [...(kopf.get("deck")?.trim() ? [kopf.get("deck")?.trim() ?? ""] : []), ...zeilen.map((z) => z[stapelSpalte]?.trim() ?? "").filter((n) => n !== "")];

  const inhalt: AnkiInhalt = { stapel: gemeinsamerStapel(stapel), karten: [], ohneText: 0, zuLang: 0, mitMedien: 0, weitereFelder: 0 };
  let paare = 0;
  for (const zeile of zeilen) {
    const roh = zeile.filter((_, i) => !keinText.has(i));
    if (roh.length >= 2) paare++;
    if (roh.some((f) => f.length > LAENGSTES_FELD)) {
      inhalt.zuLang++;
      continue;
    }
    const [vorn = "", ...uebrige] = roh.map((f) => alsText(f, html));
    const [hinten = "", ...weitere] = uebrige.filter((f) => f !== "");
    // Bilder mit Abdeckungen speichert Anki als Lückentext aus Koordinaten.
    const abdeckung = vorn.includes("::image-occlusion:");
    const luecken = /\{\{c\d+::/.test(vorn);
    if (luecken) paare++;
    const karten = abdeckung ? [{ frage: "", antwort: "" }] : luecken ? lueckenKarten(vorn, hinten) : [{ frage: vorn, antwort: hinten }];
    const medien = roh.some((f) => f.search(MEDIEN) !== -1);
    let uebernommen = 0;
    for (const karte of karten) {
      if (karte.frage === "" || karte.antwort === "") inhalt.ohneText++;
      else if (karte.frage.length > LAENGSTE_FRAGE || karte.antwort.length > LAENGSTE_ANTWORT) inhalt.zuLang++;
      else {
        inhalt.karten.push(karte);
        uebernommen++;
      }
    }
    if (medien) inhalt.mitMedien += uebernommen;
    if (weitere.length > 0 && uebernommen > 0) inhalt.weitereFelder++;
  }
  return paare === 0 ? null : inhalt;
}

/**
 * Ein Feld einer Textdatei für Anki: mit Trennzeichen, Zeilenumbruch oder Anführungszeichen steht es in
 * Anführungszeichen, ein " darin verdoppelt. Ein Feld mit # am Anfang auch, sonst läse Anki die Zeile als Kommentar.
 */
function ankiFeld(text: string): string {
  return /[\t\n\r"]|^#/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Die Karten als Textdatei für "Datei > Importieren" in Anki: Kopfzeilen, dann eine Zeile pro Karte. Ticket 673: Vorn
 * steht die ID der Karte als "guid". An ihr erkennt Anki eine schon importierte Karte, auch wenn ihre Frage sich geändert hat.
 */
export function ankiText(karten: { id: string; frage: string; antwort: string }[], [vorn, hinten]: [string, string]): string {
  const kopf = ["#separator:tab", "#html:false", "#guid column:1", `#columns:ID\t${vorn}\t${hinten}`];
  return [...kopf, ...karten.map((k) => `${k.id}\t${ankiFeld(k.frage)}\t${ankiFeld(k.antwort)}`), ""].join("\n");
}
