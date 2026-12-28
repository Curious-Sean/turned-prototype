import { randomUUID } from "node:crypto";
import { bloeckeAusMarkdown } from "./notiz-aus-antwort";
import { markdownAusBloecken } from "./notiz-markdown";
import { ABSCHNITT_BLOCK, ABSCHNITT_NAMEN, abschnittVon, DIAGRAMM_BLOCK } from "../shared/mitschrift-inhalt";
import { istSvgDiagramm, SVG_BLOCK, svgBereinigen } from "../shared/svg-diagramm";
import { mitschriftAbschnittSchema, type MitschriftAbschnitt, type NotizBlock } from "../shared/schemas";

// Ticket 204, ADR 0009: Die Mitschrift ist eine Notiz. Ihr Inhalt ist BlockNote-JSON wie bei einer eigenen Notiz, mit
// einem Block `mitschriftAbschnitt` vor jedem der drei Abschnitte. Turny liest und schreibt Markdown, darum zerlegt dieser
// Code den Inhalt in Einträge: ein Eintrag ist, was das Modell als einen Block mit Marke wie [B2] liest.

const ABSCHNITTE = mitschriftAbschnittSchema.options;

/** Ein Eintrag der Mitschrift: Blöcke der obersten Ebene, die zusammen ein Konzept, eine Fähigkeit oder Fakten tragen. */
export interface Eintrag {
  abschnitt: MitschriftAbschnitt;
  bloecke: NotizBlock[];
}

function abschnittBlock(abschnitt: MitschriftAbschnitt): NotizBlock {
  return { id: randomUUID(), type: ABSCHNITT_BLOCK, props: { abschnitt }, children: [] };
}

/** Der Inhalt einer neuen Mitschrift: die drei Abschnitte ohne Text. */
export function leererInhalt(): NotizBlock[] {
  return ABSCHNITTE.map(abschnittBlock);
}

/**
 * Hält die drei festen Abschnitte: jeder steht genau einmal da. Ein doppelter fällt weg, sein Text bleibt im Abschnitt
 * davor. Ein fehlender kommt vor den nächsten vorhandenen in der festen Reihenfolge, sonst ans Ende.
 */
export function abschnitteSichern(inhalt: NotizBlock[]): NotizBlock[] {
  const gesehen = new Set<MitschriftAbschnitt>();
  const ergebnis = inhalt.filter((b) => {
    const a = abschnittVon(b);
    if (a === null) return true;
    if (gesehen.has(a)) return false;
    gesehen.add(a);
    return true;
  });
  for (const [i, a] of ABSCHNITTE.entries()) {
    if (gesehen.has(a)) continue;
    const spaeter = ABSCHNITTE.slice(i + 1);
    const stelle = ergebnis.findIndex((b) => {
      const x = abschnittVon(b);
      return x !== null && spaeter.includes(x);
    });
    ergebnis.splice(stelle < 0 ? ergebnis.length : stelle, 0, abschnittBlock(a));
    gesehen.add(a);
  }
  return ergebnis;
}

/** Ein Block ohne Text und ohne Kinder, etwa die leere Zeile, die BlockNote am Ende hält. Bilder, Tabellen und Linien zählen. */
export function istLeer(b: NotizBlock): boolean {
  if (b.children.length > 0) return false;
  if (!["paragraph", "heading", "bulletListItem", "numberedListItem", "checkListItem", "toggleListItem"].includes(b.type)) return false;
  return !Array.isArray(b.content) || b.content.length === 0;
}

export function istUeberschrift(b: NotizBlock): boolean {
  const stufe = b.props.level;
  return b.type === "heading" && (stufe === undefined || (typeof stufe === "number" && stufe <= 3));
}

/**
 * Die Einträge in der Reihenfolge des Inhalts. Ein Eintrag beginnt an einem Abschnitt, an einer Überschrift bis Stufe 3
 * und an jedem Block in `anfaenge`, dem ersten Block von etwas, das das System schrieb. Text vor dem ersten Abschnitt
 * gehört zum ersten. Einträge ohne Text fehlen.
 */
export function eintraege(inhalt: NotizBlock[], anfaenge: ReadonlySet<string>): Eintrag[] {
  const liste: Eintrag[] = [];
  let abschnitt: MitschriftAbschnitt = "faehigkeiten";
  let aktuell: Eintrag | null = null;
  for (const b of inhalt) {
    const a = abschnittVon(b);
    if (a !== null) {
      abschnitt = a;
      aktuell = null;
      continue;
    }
    if (!aktuell || istUeberschrift(b) || anfaenge.has(b.id)) {
      aktuell = { abschnitt, bloecke: [] };
      liste.push(aktuell);
    }
    aktuell.bloecke.push(b);
  }
  return liste.filter((e) => !e.bloecke.every(istLeer));
}

/** Schreibt Blöcke als Markdown, mit den Namen von Links und Skizzen. Siehe `markdownSchreiber` in `notizen.ts`. */
export type Schreiber = (bloecke: NotizBlock[]) => string;

/** Die ganze Mitschrift als Markdown wie vor Ticket 204: "##" vor jedem Abschnitt, ein leerer Abschnitt fehlt. */
export function alsMarkdown(liste: Eintrag[], namen: Record<MitschriftAbschnitt, string>, schreiben: Schreiber): string {
  return ABSCHNITTE.flatMap((a) => {
    const teile = liste.filter((e) => e.abschnitt === a).map((e) => schreiben(e.bloecke)).filter((t) => t !== "");
    return teile.length === 0 ? [] : [`## ${namen[a]}\n\n${teile.join("\n\n")}`];
  }).join("\n\n");
}

/**
 * Markdown von Turny als Blöcke. Ein Codeblock mit Mermaid oder SVG wird ein Block `diagramm`, ein
 * unlesbares SVG fällt weg, alles andere wie bei "Speichern"
 * (`bloeckeAusMarkdown`). Jeder Block bekommt eine neue ID.
 */
export function ausMarkdown(markdown: string): NotizBlock[] {
  const ergebnis: NotizBlock[] = [];
  let text: string[] = [];
  const zeilen = markdown.replaceAll("\r\n", "\n").split("\n");
  const textFertig = () => {
    if (text.some((z) => z.trim() !== "")) ergebnis.push(...bloeckeAusMarkdown(text.join("\n")));
    text = [];
  };
  for (let i = 0; i < zeilen.length; i++) {
    const zeile = zeilen[i] ?? "";
    const art = /^\s*```(mermaid|svg)\s*$/.exec(zeile)?.[1];
    if (art !== undefined) {
      const code: string[] = [];
      while (i + 1 < zeilen.length && !(zeilen[i + 1] ?? "").trimStart().startsWith("```")) code.push(zeilen[++i] ?? "");
      i++;
      textFertig();
      const svg = art === "svg" ? svgBereinigen(code.join("\n")) : null;
      if (svg?.ok !== false) ergebnis.push(diagrammBlock(svg?.svg ?? code.join("\n")));
      continue;
    }
    text.push(zeile);
  }
  textFertig();
  return ergebnis;
}

/**
 * Markdown einer Mitschrift von vor Ticket 204 als Inhalt: "##" mit dem Namen eines Abschnitts wird der Abschnitt, jeder
 * Eintrag `bloecke` seine Blöcke. Der erste Block eines Eintrags trägt dessen `id`, damit frühere Änderungen ihn finden.
 */
export function ausEintraegen(alt: { id?: string; abschnitt: MitschriftAbschnitt; inhalt: string }[]): { inhalt: NotizBlock[]; anfaenge: string[] } {
  const inhalt: NotizBlock[] = [];
  const anfaenge: string[] = [];
  for (const a of ABSCHNITTE) {
    inhalt.push(abschnittBlock(a));
    for (const e of alt.filter((x) => x.abschnitt === a)) {
      const bloecke = ausMarkdown(e.inhalt);
      const [erster] = bloecke;
      if (!erster) continue;
      if (e.id !== undefined) erster.id = e.id;
      anfaenge.push(erster.id);
      inhalt.push(...bloecke);
    }
  }
  return { inhalt, anfaenge };
}

/**
 * Liest Markdown mit "##" vor den Abschnitten in Einträge pro Abschnitt, wie die Mitschrift es vor Ticket 204 als Text
 * zum Bearbeiten hatte. Ein Eintrag beginnt mit "### ". Text vor dem ersten Abschnitt gehört zu den Fakten. null: Eine
 * Zeile "## " nennt keinen bekannten Abschnitt.
 */
export function markdownLesen(markdown: string): { abschnitt: MitschriftAbschnitt; inhalt: string }[] | null {
  const titel = new Map<string, MitschriftAbschnitt>();
  for (const s of Object.values(ABSCHNITT_NAMEN)) for (const a of ABSCHNITTE) titel.set(s[a].toLowerCase(), a);
  const ergebnis: { abschnitt: MitschriftAbschnitt; zeilen: string[] }[] = [];
  let aktuell: MitschriftAbschnitt = "fakten";
  let neu = true;
  let imCode = false;
  for (const zeile of markdown.replaceAll("\r\n", "\n").split("\n")) {
    if (zeile.trimStart().startsWith("```")) imCode = !imCode;
    const abschnitt = !imCode && /^## /.exec(zeile) ? zeile.slice(3).trim().toLowerCase() : null;
    if (abschnitt !== null) {
      const a = titel.get(abschnitt);
      if (!a) return null;
      aktuell = a;
      neu = true;
      continue;
    }
    if ((!imCode && zeile.startsWith("### ")) || neu) {
      ergebnis.push({ abschnitt: aktuell, zeilen: [] });
      neu = false;
    }
    ergebnis.at(-1)?.zeilen.push(zeile);
  }
  return ergebnis.map((e) => ({ abschnitt: e.abschnitt, inhalt: e.zeilen.join("\n").trim() })).filter((e) => e.inhalt !== "");
}

/** Wie ein Platzhalter heisst, nach Art des Blocks. Turny bekommt ihn statt des Blocks. */
const PLATZHALTER: Record<string, string> = {
  image: "Bild",
  skizze: "Skizze",
  notizEinbettung: "Einbettung",
  seitenEinbettung: "Einbettung",
  // Ticket 220
  mitschriftEinbettung: "Einbettung",
  diagrammEinbettung: "Einbettung",
};
const PLATZHALTER_NAME = String.raw`\[(?:Bild|Skizze|Einbettung|Diagramm|Neues Diagramm) \d+\]`;
const PLATZHALTER_ZEILE = new RegExp(`^${PLATZHALTER_NAME}$`);

const diagrammBlock = (quelltext: string): NotizBlock => ({ id: randomUUID(), type: DIAGRAMM_BLOCK, props: { mermaid: quelltext }, children: [] });

/** Ticket 602: Ein SVG liest Turny nie, es bleibt wie ein Bild. Mermaid ist kurz und steht im Wortlaut. */
const platzhalterArt = (b: NotizBlock): string | undefined =>
  b.type === DIAGRAMM_BLOCK && typeof b.props.mermaid === "string" && istSvgDiagramm(b.props.mermaid) ? "Diagramm" : PLATZHALTER[b.type];

/**
 * Ticket 602: Text, den Turny in die Mitschrift einarbeitet, mit "[Neues Diagramm 1]" statt jedem SVG. `platzhalter`
 * hält die Blöcke dazu.
 */
export function svgHerausnehmen(text: string): { text: string; platzhalter: Map<string, NotizBlock> } {
  const platzhalter = new Map<string, NotizBlock>();
  const ohne = text.replace(SVG_BLOCK, (_ganz, roh: string) => {
    const svg = svgBereinigen(roh);
    if (!svg.ok) return "";
    const name = `[Neues Diagramm ${String(platzhalter.size + 1)}]`;
    platzhalter.set(name, diagrammBlock(svg.svg));
    return name;
  });
  return { text: ohne, platzhalter };
}

/** Die Platzhalter, die in keinem der Texte allein auf einer Zeile stehen. */
export function fehlendePlatzhalter(namen: Iterable<string>, texte: string[]): string[] {
  const zeilen = new Set(texte.flatMap((t) => t.split("\n").map((z) => z.trim())));
  return [...namen].filter((n) => !zeilen.has(n));
}

/**
 * Ticket 204, ADR 0009: Blöcke, wie Turny sie zum Umschreiben bekommt. Bilder, Skizzen, Einbettungen und SVG-Diagramme werden Absätze
 * mit einem Platzhalter wie "[Bild 1]", `platzhalter` hält die Blöcke dazu. Formatierung im Text fällt weg: Der neu
 * geschriebene Text steht danach in normaler Schrift und Farbe.
 */
export function mitPlatzhaltern(bloecke: NotizBlock[]): { bloecke: NotizBlock[]; platzhalter: Map<string, NotizBlock> } {
  const platzhalter = new Map<string, NotizBlock>();
  const zaehler = new Map<string, number>();
  const ersetzen = (b: NotizBlock): NotizBlock => {
    const art = platzhalterArt(b);
    if (art !== undefined) {
      const n = (zaehler.get(art) ?? 0) + 1;
      zaehler.set(art, n);
      const name = `[${art} ${String(n)}]`;
      platzhalter.set(name, b);
      return { id: b.id, type: "paragraph", props: {}, content: [{ type: "text", text: name, styles: {} }], children: [] };
    }
    return { ...b, content: ohneStile(b.content), children: b.children.map(ersetzen) };
  };
  return { bloecke: bloecke.map(ersetzen), platzhalter };
}

/** Inline-Inhalt ohne Auszeichnung. Links auf Notizen und Ziele bleiben, sie sind kein Stil. */
export function ohneStile(content: unknown): unknown {
  if (Array.isArray(content)) {
    return content.map((teil: unknown) => {
      if (typeof teil !== "object" || teil === null) return teil;
      const t = teil as { type?: unknown; content?: unknown };
      if (t.type === "text") return { ...t, styles: {} };
      if (t.type === "link") return { ...t, content: ohneStile(t.content) };
      return teil;
    });
  }
  if (typeof content === "object" && content !== null && (content as { type?: unknown }).type === "tableContent") {
    const t = content as { rows: { cells: unknown[] }[] };
    return {
      ...t,
      rows: t.rows.map((r) => ({
        ...r,
        cells: r.cells.map((c) =>
          Array.isArray(c) ? ohneStile(c) : typeof c === "object" && c !== null ? { ...c, content: ohneStile((c as { content?: unknown }).content) } : c,
        ),
      })),
    };
  }
  return content;
}

/** Der ganze Text eines Blocks ohne Auszeichnung, für den Vergleich mit einem Platzhalter. */
function textVon(b: NotizBlock): string {
  if (!Array.isArray(b.content)) return "";
  return b.content.map((t: unknown) => (typeof t === "object" && t !== null && typeof (t as { text?: unknown }).text === "string" ? (t as { text: string }).text : "")).join("");
}

/**
 * Setzt die Blöcke hinter den Platzhaltern wieder ein, unverändert mit ihrer ID. Ein Block, dessen ganzer Text ein
 * Platzhalter ist, wird zum Block dahinter. Ein unbekannter oder doppelter Platzhalter fällt weg. `benutzt` sammelt die
 * Namen der eingesetzten.
 */
export function platzhalterErsetzen(neu: NotizBlock[], platzhalter: ReadonlyMap<string, NotizBlock>, benutzt: Set<string>): NotizBlock[] {
  return neu.flatMap((b) => {
    const name = textVon(b).trim();
    if (PLATZHALTER_ZEILE.test(name)) {
      const alt = platzhalter.get(name);
      if (!alt || benutzt.has(name)) return [];
      benutzt.add(name);
      return [alt];
    }
    return [{ ...b, children: platzhalterErsetzen(b.children, platzhalter, benutzt) }];
  });
}

/**
 * Wie `platzhalterErsetzen`. Was Turny ausliess, kommt ans Ende: Turny ändert Bilder und Skizzen nicht und löscht sie
 * auch nicht.
 */
export function platzhalterEinsetzen(neu: NotizBlock[], platzhalter: ReadonlyMap<string, NotizBlock>): NotizBlock[] {
  const benutzt = new Set<string>();
  const ergebnis = platzhalterErsetzen(neu, platzhalter, benutzt);
  for (const [name, b] of platzhalter) if (!benutzt.has(name)) ergebnis.push(b);
  return ergebnis;
}

/**
 * Markdown, in dem jeder Platzhalter auf eigener Zeile allein steht. So wird er beim Lesen ein eigener Absatz, auch wenn
 * Turny ihn direkt unter eine Zeile Text schreibt.
 */
export function platzhalterFreistellen(markdown: string): string {
  return markdown.replace(new RegExp(`^[ \\t]*(${PLATZHALTER_NAME})[ \\t]*$`, "gm"), "\n$1\n");
}

/**
 * Ob `bloecke` im Inhalt unverändert stehen: dieselben IDs der Reihe nach auf oberster Ebene, derselbe Text als Markdown.
 * Farben, Ausrichtung und Breiten zählen nicht, BlockNote ergänzt sie beim Speichern. Gibt die Stelle des ersten Blocks
 * zurück, sonst -1.
 */
export function stelleUnveraendert(inhalt: NotizBlock[], bloecke: NotizBlock[]): number {
  const [erster] = bloecke;
  if (!erster) return -1;
  const stelle = inhalt.findIndex((b) => b.id === erster.id);
  if (stelle < 0) return -1;
  const jetzt = inhalt.slice(stelle, stelle + bloecke.length);
  if (jetzt.length !== bloecke.length || jetzt.some((b, i) => b.id !== bloecke[i]?.id)) return -1;
  return markdownAusBloecken(jetzt) === markdownAusBloecken(bloecke) ? stelle : -1;
}

/** Fügt `neu` am Ende des Abschnitts ein, vor dem nächsten Abschnitt. */
export function amEndeVon(inhalt: NotizBlock[], abschnitt: MitschriftAbschnitt, neu: NotizBlock[]): NotizBlock[] {
  const beginn = inhalt.findIndex((b) => abschnittVon(b) === abschnitt);
  let ende = inhalt.length;
  for (let i = beginn + 1; i < inhalt.length; i++) {
    const b = inhalt[i];
    if (b && abschnittVon(b) !== null) {
      ende = i;
      break;
    }
  }
  // Leere Zeilen am Ende des Abschnitts bleiben hinter dem Neuen, so steht es direkt unter dem letzten Text.
  while (ende > beginn + 1 && inhalt[ende - 1] && istLeer(inhalt[ende - 1] as NotizBlock)) ende--;
  return [...inhalt.slice(0, ende), ...neu, ...inhalt.slice(ende)];
}

/** Ersetzt die Blöcke ab `stelle` in der Länge `anzahl` durch `neu`. */
export function ersetzen(inhalt: NotizBlock[], stelle: number, anzahl: number, neu: NotizBlock[]): NotizBlock[] {
  return [...inhalt.slice(0, stelle), ...neu, ...inhalt.slice(stelle + anzahl)];
}

/**
 * Ordnet die Einträge eines Abschnitts neu. `reihenfolge` nennt die ID des ersten Blocks je Eintrag; was fehlt, behält
 * seine Reihenfolge dahinter. Leere Zeilen kommen ans Ende des Abschnitts.
 */
export function abschnittOrdnen(inhalt: NotizBlock[], abschnitt: MitschriftAbschnitt, reihenfolge: string[], anfaenge: ReadonlySet<string>): NotizBlock[] {
  const beginn = inhalt.findIndex((b) => abschnittVon(b) === abschnitt);
  if (beginn < 0) return inhalt;
  let ende = inhalt.length;
  for (let i = beginn + 1; i < inhalt.length; i++) {
    const b = inhalt[i];
    if (b && abschnittVon(b) !== null) {
      ende = i;
      break;
    }
  }
  const teil = inhalt.slice(beginn, ende);
  const liste = eintraege(teil, anfaenge);
  const inEintraegen = new Set(liste.flatMap((e) => e.bloecke.map((b) => b.id)));
  const rest = teil.slice(1).filter((b) => !inEintraegen.has(b.id));
  const genannt = reihenfolge.flatMap((id) => liste.filter((e) => e.bloecke[0]?.id === id));
  const neu = [...new Set([...genannt, ...liste])];
  return [...inhalt.slice(0, beginn + 1), ...neu.flatMap((e) => e.bloecke), ...rest, ...inhalt.slice(ende)];
}

/**
 * Der Inhalt mit einer Überschrift "##" in der Sprache der Person statt jedes Abschnitts, für den Export als Markdown.
 * Ein leerer Abschnitt fehlt, wie in `alsMarkdown`.
 */
export function abschnitteAlsUeberschriften(inhalt: NotizBlock[], namen: Record<MitschriftAbschnitt, string>): NotizBlock[] {
  return inhalt.flatMap((b, i) => {
    const a = abschnittVon(b);
    if (a === null) return [b];
    const ende = inhalt.findIndex((x, j) => j > i && abschnittVon(x) !== null);
    const teil = inhalt.slice(i + 1, ende < 0 ? undefined : ende);
    if (teil.every(istLeer)) return [];
    return [{ id: b.id, type: "heading", props: { level: 2 }, content: [{ type: "text", text: namen[a], styles: {} }], children: [] }];
  });
}
