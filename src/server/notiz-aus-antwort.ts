import { randomUUID } from "node:crypto";
import { ohneZitate, sichtbar } from "../shared/antwort";
import { fachzeichenArt } from "../shared/fachzeichen";
import { FACHZEICHEN_BLOCK } from "../shared/mitschrift-inhalt";
import type { BelegDokument, NotizBlock } from "../shared/schemas";

/**
 * Ticket 104: "Speichern" unter einer Antwort von Turny. Aus dem Text der Antwort wird Markdown, daraus Blöcke von
 * BlockNote und ein Titel. Eigene Umwandlung wie in `notiz-markdown.ts`, weil die von BlockNote im Server einen
 * nachgebauten Browser braucht.
 */

/** Längster Titel aus der ersten Zeile. Länger wird er an einer Wortgrenze gekürzt. Startwert ohne Evidenz. */
const TITEL_ZEICHEN = 80;

/**
 * Die Antwort, wie die Person sie im Gespräch liest, als Markdown: ohne die Frage am Ende und ohne verborgene Tags.
 * Fundstellen nennen den Namen des Dokuments statt des Kürzels, denn die Kürzel D1, D2 gelten nur in der Session.
 */
export function antwortAlsMarkdown(text: string, dokumente: readonly BelegDokument[]): string {
  let rumpf = sichtbar(text);
  const frage = rumpf.indexOf("<frage>");
  if (frage >= 0) rumpf = rumpf.slice(0, frage);
  rumpf = rumpf.replace(/<vorschlag>([\s\S]*?)<\/vorschlag>/g, "$1").replace(/<\/?(?:hinweis|widerspruch)\b[^>]*>/g, "");
  return ohneZitate(rumpf)
    .replace(/\[(D\d+)(\s[^\]]*)\]/g, (ganz, kurz: string, rest: string) => {
      const name = dokumente.find((d) => d.kurz === kurz)?.dateiname;
      return name === undefined ? ganz : `[${name}${rest}]`;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Der Titel aus der ersten Zeile mit Text, ohne Zeichen für Überschrift, Liste und Auszeichnung. */
export function titelAusMarkdown(markdown: string): string {
  const zeile = markdown.split("\n").find((z) => z.trim() !== "") ?? "";
  const klar = textAus(zeile.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s*)/, "")).trim();
  if (klar.length <= TITEL_ZEICHEN) return klar;
  const gekuerzt = klar.slice(0, TITEL_ZEICHEN + 1);
  const grenze = gekuerzt.lastIndexOf(" ");
  return `${(grenze > 0 ? gekuerzt.slice(0, grenze) : klar.slice(0, TITEL_ZEICHEN)).trimEnd()} …`;
}

/** Inline-Teil eines Blocks in BlockNote. */
type Inline =
  | { type: "text"; text: string; styles: Record<string, true> }
  | { type: "link"; href: string; content: { type: "text"; text: string; styles: Record<string, true> }[] };

/**
 * Markdown als Blöcke von BlockNote, nur mit Blockarten, die der Editor kennt (`BLOCKARTEN` in `notiz-inhalt.ts`):
 * Absätze, Überschriften bis Stufe 3, Listen mit Einzug, Checklisten, Tabellen und Trennlinien. Zitate und Codeblöcke
 * werden Absätze mit ihrem Text, nur Fachzeichen bleiben ein eigener Block (Ticket 555). Fett, kursiv und durchgestrichen bleiben, Code wird Text, Links bleiben Links.
 */
export function bloeckeAusMarkdown(markdown: string): NotizBlock[] {
  const zeilen = markdown.replaceAll("\r\n", "\n").split("\n");
  const wurzel: NotizBlock[] = [];
  /** Offene Listeneinträge mit ihrem Einzug, für eingerückte Einträge darunter. */
  let listen: { einzug: number; block: NotizBlock }[] = [];
  let i = 0;
  const anhaengen = (b: NotizBlock) => {
    wurzel.push(b);
    listen = [];
  };
  while (i < zeilen.length) {
    const zeile = zeilen[i] ?? "";
    if (zeile.trim() === "") {
      i++;
      continue;
    }
    if (zeile.trimStart().startsWith("```")) {
      const inhalt: string[] = [];
      i++;
      while (i < zeilen.length && !(zeilen[i] ?? "").trimStart().startsWith("```")) inhalt.push(zeilen[i++] ?? "");
      i++;
      const art = fachzeichenArt(zeile);
      if (art !== null) {
        anhaengen({ id: randomUUID(), type: FACHZEICHEN_BLOCK, props: { art, quelltext: inhalt.join("\n") }, children: [] });
        continue;
      }
      anhaengen(block("paragraph", {}, [{ type: "text", text: inhalt.join("\n"), styles: {} }]));
      continue;
    }
    const ueberschrift = /^(#{1,6})\s+(.*)$/.exec(zeile);
    if (ueberschrift) {
      anhaengen(block("heading", { level: Math.min(3, ueberschrift[1]?.length ?? 1) }, inline(ueberschrift[2] ?? "")));
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(zeile)) {
      anhaengen({ id: randomUUID(), type: "divider", props: {}, children: [] });
      i++;
      continue;
    }
    if (istTabellenzeile(zeile) && istTrennzeile(zeilen[i + 1] ?? "")) {
      const reihen = [zellen(zeile)];
      i += 2;
      while (i < zeilen.length && istTabellenzeile(zeilen[i] ?? "")) reihen.push(zellen(zeilen[i++] ?? ""));
      anhaengen(tabelle(reihen));
      continue;
    }
    const eintrag = /^(\s*)(?:([-*+])\s+(?:\[([ xX])\]\s+)?|(\d+)[.)]\s+)(.*)$/.exec(zeile);
    if (eintrag) {
      const einzug = eintrag[1]?.length ?? 0;
      const [art, props] =
        eintrag[3] !== undefined
          ? (["checkListItem", { checked: eintrag[3] !== " " }] as const)
          : eintrag[2] !== undefined
            ? (["bulletListItem", {}] as const)
            : (["numberedListItem", {}] as const);
      const b = block(art, props, inline(eintrag[5] ?? ""));
      while (listen.length > 0 && (listen.at(-1)?.einzug ?? 0) >= einzug) listen.pop();
      const eltern = listen.at(-1);
      if (eltern) eltern.block.children.push(b);
      else wurzel.push(b);
      listen.push({ einzug, block: b });
      i++;
      continue;
    }
    // Ein Absatz reicht bis zur nächsten Leerzeile oder bis eine Zeile etwas anderes beginnt. Zeilen bleiben Zeilen.
    const absatz: string[] = [];
    while (i < zeilen.length) {
      const z = zeilen[i] ?? "";
      if (z.trim() === "" || (absatz.length > 0 && beginntBlock(z, zeilen[i + 1] ?? ""))) break;
      absatz.push(z.replace(/^\s*>\s?/, "").trim());
      i++;
    }
    anhaengen(block("paragraph", {}, inline(absatz.join("\n"))));
  }
  return wurzel;
}

function block(type: string, props: Record<string, unknown>, content: Inline[]): NotizBlock {
  return { id: randomUUID(), type, props, content, children: [] };
}

function beginntBlock(zeile: string, naechste: string): boolean {
  return (
    /^(#{1,6})\s/.test(zeile) ||
    /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(zeile) ||
    zeile.trimStart().startsWith("```") ||
    (istTabellenzeile(zeile) && istTrennzeile(naechste))
  );
}

function istTabellenzeile(zeile: string): boolean {
  return /^\s*\|.*\|\s*$/.test(zeile);
}

function istTrennzeile(zeile: string): boolean {
  return /^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(zeile);
}

/** Was das Modell liest, wenn `tabelleVerklebt` seine Antwort ablehnt. */
export const TABELLE_VERKLEBT = "Zwischen Überschrift, Absatz und Tabelle und zwischen den Zeilen der Tabelle steht je ein Zeilenumbruch, im JSON als \\n.";

/**
 * Ob in `markdown` eine Tabelle am Text klebt: Die Trennzeile `|---|---|` steht mitten in einer Zeile und nirgends
 * allein. Ein Modell verlor so alle Zeilenumbrüche (Ticket 440). Steht auch eine Trennzeile allein, kann `---` der
 * Inhalt einer Zelle sein. Codeblöcke zählen nicht.
 */
export function tabelleVerklebt(markdown: string): boolean {
  const zeilen = markdown.replace(/^\s*```[\s\S]*?^\s*```/gm, "").split(/\r?\n/);
  return !zeilen.some(istTrennzeile) && zeilen.some((z) => /\|(\s*:?-{3,}:?\s*\|)+/.test(z));
}

/** Die Zellen einer Zeile `| a | b |`. `\|` ist ein Strich im Text. */
function zellen(zeile: string): string[] {
  const innen = zeile.trim().replace(/^\|/, "").replace(/\|$/, "");
  return innen.split(/(?<!\\)\|/).map((z) => z.trim().replace(/\\\|/g, "|"));
}

/** Eine Tabelle mit der ersten Zeile als Kopf, wie GFM sie kennt. Kurze Zeilen bekommen leere Zellen. */
function tabelle(reihen: string[][]): NotizBlock {
  const breite = Math.max(...reihen.map((r) => r.length));
  return {
    id: randomUUID(),
    type: "table",
    props: {},
    content: {
      type: "tableContent",
      headerRows: 1,
      rows: reihen.map((r) => ({
        cells: Array.from({ length: breite }, (_, k) => ({ type: "tableCell", props: {}, content: inline(r[k] ?? "") })),
      })),
    },
    children: [],
  };
}

/** Auszeichnungen in Markdown und die Stile von BlockNote dazu. Code wird Text, der Editor kennt keinen Code. */
const AUSZEICHNUNG = /\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(?!\s)(.+?)\*|(?<![\p{L}\p{N}])_(?!\s)(.+?)_(?![\p{L}\p{N}])|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gu;

/** Inline-Markdown als Textteile mit Stilen. Gleiche Stile hintereinander bleiben getrennte Teile, BlockNote fügt sie zusammen. */
function inline(text: string, stile: Record<string, true> = {}): Inline[] {
  const teile: Inline[] = [];
  let bisher = 0;
  const text_ = (t: string, s: Record<string, true>) => {
    if (t !== "") teile.push({ type: "text", text: t, styles: { ...s } });
  };
  for (const t of text.matchAll(AUSZEICHNUNG)) {
    text_(text.slice(bisher, t.index), stile);
    const [, fett1, fett2, durch, kursiv1, kursiv2, code, linkText, href] = t;
    if (fett1 !== undefined || fett2 !== undefined) teile.push(...inline(fett1 ?? fett2 ?? "", { ...stile, bold: true }));
    else if (durch !== undefined) teile.push(...inline(durch, { ...stile, strike: true }));
    else if (kursiv1 !== undefined || kursiv2 !== undefined) teile.push(...inline(kursiv1 ?? kursiv2 ?? "", { ...stile, italic: true }));
    else if (code !== undefined) text_(code, stile);
    else if (linkText !== undefined && href !== undefined) {
      const innen = inline(linkText, stile).flatMap((x) => (x.type === "text" ? [x] : x.content));
      teile.push({ type: "link", href, content: innen });
    }
    bisher = t.index + t[0].length;
  }
  text_(text.slice(bisher), stile);
  return teile;
}

/** Der Text ohne Auszeichnung, für den Titel. */
function textAus(markdown: string): string {
  return inline(markdown)
    .map((t) => (t.type === "text" ? t.text : t.content.map((c) => c.text).join("")))
    .join("");
}
