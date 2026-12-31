import { dekodieren, htmlLesen } from "./html-text";

// Ticket 721: der Text einer hochgeladenen Datei, die Turned als Text liest. Von Word (.docx), PowerPoint (.pptx) und
// HTML übernimmt Turned nur den Text, ohne Bilder und Gestaltung. Läuft im Server beim Einlesen und im Browser, der damit
// vor dem Hochladen die Seiten zählt.

/** Endungen, deren Text Turned aus Word, PowerPoint oder HTML zieht. */
export const NUR_TEXT = /\.(docx|pptx|html?)$/i;

/** Die Datei liess sich nicht lesen, etwa eine .docx, die kein ZIP ist. */
export class TextUnlesbar extends Error {}

/** Der Text der Datei. .txt, .md, .vtt und .srt sind UTF-8. Wirft `TextUnlesbar`. */
export async function dateitext(dateiname: string, daten: Uint8Array): Promise<string> {
  const name = dateiname.toLowerCase();
  if (name.endsWith(".docx")) return docxText(await zipLesen(daten));
  if (name.endsWith(".pptx")) return (await folien(daten)).filter((text) => text !== "").join("\n\n");
  if (/\.html?$/.test(name)) return htmlLesen(dekodieren(daten));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(daten); // Entfernt ein BOM am Anfang selbst.
  } catch {
    throw new TextUnlesbar("Kein Text in UTF-8");
  }
}

// ---------- ZIP ----------

/**
 * Liest ein ZIP nach APPNOTE.TXT von PKWARE: Ende des Verzeichnisses, zentrales Verzeichnis, jede Datei über ihren
 * lokalen Kopf. Kennt "stored" und Deflate, wie Office sie schreibt. Gibt Pfad und Inhalt als Text zurück.
 */
async function zipLesen(daten: Uint8Array): Promise<Map<string, string>> {
  const sicht = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  const u16 = (i: number) => sicht.getUint16(i, true);
  const u32 = (i: number) => sicht.getUint32(i, true);
  try {
    let ende = -1;
    for (let i = daten.length - 22; i >= 0 && ende < 0; i--) if (u32(i) === 0x06054b50) ende = i;
    if (ende < 0) throw new TextUnlesbar("Kein ZIP");
    let stelle = u32(ende + 16);
    const dateien = new Map<string, string>();
    for (let n = u16(ende + 10); n > 0; n--) {
      if (u32(stelle) !== 0x02014b50) throw new TextUnlesbar("Verzeichnis des ZIP kaputt");
      const methode = u16(stelle + 10);
      const gepackt = u32(stelle + 20);
      const namenslaenge = u16(stelle + 28);
      const kopf = u32(stelle + 42);
      const name = new TextDecoder().decode(daten.subarray(stelle + 46, stelle + 46 + namenslaenge));
      const anfang = kopf + 30 + u16(kopf + 26) + u16(kopf + 28);
      const roh = daten.subarray(anfang, anfang + gepackt);
      if (name.endsWith(".xml") || name.endsWith(".rels")) {
        if (methode !== 0 && methode !== 8) throw new TextUnlesbar(`ZIP-Methode ${String(methode)}`);
        dateien.set(name, new TextDecoder().decode(methode === 0 ? roh : await entpacken(roh)));
      }
      stelle += 46 + namenslaenge + u16(stelle + 30) + u16(stelle + 32);
    }
    return dateien;
  } catch (fehler) {
    if (fehler instanceof TextUnlesbar) throw fehler;
    throw new TextUnlesbar(fehler instanceof Error ? fehler.message : String(fehler));
  }
}

async function entpacken(roh: Uint8Array): Promise<Uint8Array> {
  const strom = new Blob([roh.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(strom).arrayBuffer());
}

// ---------- Office ----------

const ZEICHEN: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function entitaeten(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (ganz, e: string) => {
    if (e.startsWith("#x") || e.startsWith("#X")) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
    return ZEICHEN[e] ?? ganz;
  });
}

/**
 * Absätze aus Office-XML, ohne leere. `absatz` ist das Präfix der Tags, "w" in Word, "a" in PowerPoint. Ein Absatz endet
 * bei `</w:p>`. Tabulator und Zeilenumbruch bleiben erhalten.
 */
function absaetze(xml: string, absatz: "w" | "a"): string[] {
  const stueck = new RegExp(`<${absatz}:t(?:\\s[^>]*)?>([^<]*)</${absatz}:t>|<${absatz}:tab/>|<${absatz}:(?:br|cr)[\\s/>]`, "g");
  return xml
    .split(`</${absatz}:p>`)
    .map((teil) =>
      [...teil.matchAll(stueck)]
        .map((m) => (m[1] !== undefined ? entitaeten(m[1]) : m[0].includes(":tab") ? "\t" : "\n"))
        .join(""),
    )
    .filter((text) => text.trim() !== "");
}

function docxText(dateien: Map<string, string>): string {
  const xml = dateien.get("word/document.xml");
  if (xml === undefined) throw new TextUnlesbar("Kein Word-Dokument");
  return absaetze(xml, "w").join("\n");
}

/**
 * Der Text jeder Folie einer .pptx, in der Reihenfolge der Präsentation, nach `presentation.xml`. Fehlt sie, nach der
 * Nummer im Dateinamen. Eine Folie ohne Text ergibt "", damit die Nummern zum Original passen (Ticket 732). Wirft
 * `TextUnlesbar`.
 */
export async function folien(daten: Uint8Array): Promise<string[]> {
  const dateien = await zipLesen(daten);
  const ziele = new Map(
    [...(dateien.get("ppt/_rels/presentation.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)].flatMap((m) => {
      const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
      const ziel = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
      return id && ziel ? [[id, `ppt/${ziel.replace(/^\/?ppt\//, "").replace(/^\//, "")}`] as const] : [];
    }),
  );
  const geordnet = [...(dateien.get("ppt/presentation.xml") ?? "").matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].flatMap((m) => {
    const pfad = ziele.get(m[1] ?? "");
    return pfad ? [pfad] : [];
  });
  const nummer = (pfad: string) => Number(/slide(\d+)\.xml$/.exec(pfad)?.[1] ?? 0);
  const pfade =
    geordnet.length > 0
      ? geordnet
      : [...dateien.keys()].filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => nummer(a) - nummer(b));
  if (pfade.length === 0) throw new TextUnlesbar("Keine PowerPoint-Präsentation");
  return pfade.map((pfad) => absaetze(dateien.get(pfad) ?? "", "a").join("\n"));
}
