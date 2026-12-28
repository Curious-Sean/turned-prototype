import { z } from "zod";
import { istHervorhebenFarbe, OBSIDIAN_HEX } from "../shared/hervorheben";
import {
  abschnittSchluessel,
  alsDiagrammEinbettung,
  alsMitschriftEinbettung,
  alsNotizEinbettung,
  alsNotizLink,
  alsSeitenEinbettung,
  alsZielLink,
  DIAGRAMM_EINBETTUNG,
  MITSCHRIFT_EINBETTUNG,
  NOTIZ_EINBETTUNG,
  SEITEN_EINBETTUNG,
  zielSchluessel,
  type NotizLinkZiel,
} from "../shared/notiz-links";
import { FACHZEICHEN_ARTEN, fachzeichenMarkdown } from "../shared/fachzeichen";
import { ABSCHNITT_BLOCK, ABSCHNITT_NAMEN, abschnittVon, DIAGRAMM_BLOCK, FACHZEICHEN_BLOCK } from "../shared/mitschrift-inhalt";
import { diagrammMarkdown } from "../shared/svg-diagramm";
import type { NotizBlock } from "../shared/schemas";

/**
 * Markdown einer eigenen Notiz für Suche und Turny (Ticket 96). Der Server schreibt es bei jedem Speichern aus dem
 * BlockNote-JSON. Verlustbehaftet, wie das Ticket erlaubt: Blockfarben, Ausrichtung und die Breite von Bildern fallen
 * weg, der Text, die Gliederung und Links bleiben. Hervorheben (Ticket 97) wird `==...==` wie in Obsidian, ohne Farbe.
 * Unterstreichen wird `<u>`, Textfarbe in der Palette von Obsidian ein `<span>` mit Farbe, beides HTML, das Obsidian
 * zeigt (Ticket 112). Bilder aus der Ablage werden `![Beschriftung](/api/notiz-bilder/…)`, Emoji bleiben Zeichen. Toggles verlieren,
 * dass sie zuklappen: Eine Toggle-Liste wird ein Listenpunkt mit eingerücktem Inhalt, eine Toggle-Überschrift eine
 * Überschrift mit dem Inhalt darunter. Eigene Umwandlung statt `blocksToMarkdownLossy` von BlockNote, weil diese im
 * Server einen nachgebauten Browser (jsdom) braucht und weil Links auf Lernziele und Skizzen (Tickets 100 bis 102)
 * eigene Formen wie `[[...]]` bekommen. Eine Skizze wird `![[Name]]` wie eine eingebettete Datei in Obsidian; die
 * Namen kommen aus `skizzen`, einer Zuordnung von ID zu Name aus `skizzenNamen`. Fehlt eine Skizze dort, gehört sie
 * nicht der Person.
 * Blockarten, die hier fehlen, behalten ihren Text.
 */
export function markdownAusBloecken(
  bloecke: NotizBlock[],
  skizzen: ReadonlyMap<string, string> = new Map(),
  bilder: ReadonlyMap<string, string> = new Map(),
  links: ReadonlyMap<string, LinkName> = new Map(),
  ziele: ReadonlyMap<string, string> = new Map(),
): string {
  return folge(bloecke, { skizzen, bilder, links: { notizen: links, ziele } });
}

/**
 * Ticket 100: wie ein Link auf eine eigene Notiz im Markdown heisst. `name` steht in `[[…]]`, für Turny der Titel, für
 * Obsidian der Dateiname. `ueberschriften` ordnet der Block-ID einer Überschrift ihren Text zu. Eine Notiz, die hier
 * fehlt, gehört nicht der Person; ihr Link fällt weg. Fehlt nur die Überschrift, zeigt der Link auf die Notiz.
 */
export interface LinkName {
  name: string;
  ueberschriften: ReadonlyMap<string, string>;
}

/**
 * Namen für Einbettungen wie in Obsidian. `skizzen` ordnet der ID einer Skizze ihren Namen zu. `bilder` ordnet der Adresse
 * eines hochgeladenen Bildes einen Dateinamen zu (Ticket 107, Export für Obsidian): Ein Bild dort wird `![[Name]]` mit der
 * Beschriftung als Zeile darunter. Ohne Eintrag bleibt das Bild ein Link auf seine Adresse, wie im Markdown für Turny.
 */
interface Einbettungen {
  skizzen: ReadonlyMap<string, string>;
  bilder: ReadonlyMap<string, string>;
  links: Linknamen;
}

/**
 * Namen der Links im Markdown. `notizen` siehe `LinkName`. `ziele` (Ticket 101) ordnet jedem Link auf ein Lernziel, eine
 * Mitschrift, eine Dokumentseite oder Markierung nach `zielSchluessel` den Text in `[[…]]` zu, siehe `zielNamenLesen`.
 * Fehlt ein Ziel dort, gehört es nicht der Person; sein Link fällt weg.
 */
interface Linknamen {
  notizen: ReadonlyMap<string, LinkName>;
  ziele: ReadonlyMap<string, string>;
}

/** IDs der Bilder, die die Person in die Notiz hochgeladen hat, in der Reihenfolge des Textes und ohne Doppelte. */
export function bilderIn(bloecke: NotizBlock[]): string[] {
  const ids = new Set<string>();
  const sammeln = (liste: NotizBlock[]) => {
    for (const b of liste) {
      const url = z.string().catch("").parse(b.props.url);
      const treffer = BILD_ADRESSE.exec(url);
      if (b.type === "image" && treffer?.[1]) ids.add(treffer[1]);
      sammeln(b.children);
    }
  };
  sammeln(bloecke);
  return [...ids];
}

/** Adresse eines Bildes in der Ablage, wie `POST /api/notizen/:id/bilder` sie zurückgibt. */
export const BILD_ADRESSE = /^\/api\/notiz-bilder\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * IDs der Skizzen in den Blöcken, auch in eingerückten, in der Reihenfolge des Textes und ohne Doppelte (Ticket 102).
 * Der Block einer Skizze nennt nur ihre ID, Titel und Bild liegen in der Tabelle `skizze`.
 */
export function skizzenIn(bloecke: NotizBlock[]): string[] {
  const ids = new Set<string>();
  const sammeln = (liste: NotizBlock[]) => {
    for (const b of liste) {
      const id = skizzeIdSchema.safeParse(b.props.skizzeId);
      if (b.type === "skizze" && id.success) ids.add(id.data);
      sammeln(b.children);
    }
  };
  sammeln(bloecke);
  return [...ids];
}

const skizzeIdSchema = z.uuid();

/** Listenarten: Aufeinanderfolgende Einträge derselben Art stehen ohne Leerzeile untereinander. */
const LISTEN = new Set(["bulletListItem", "numberedListItem", "checkListItem", "toggleListItem"]);

/** Blöcke einer Ebene, getrennt durch Leerzeilen, Listen zusammenhängend. Leere Blöcke fallen weg. */
function folge(bloecke: NotizBlock[], einb: Einbettungen): string {
  let ergebnis = "";
  let vorher: string | null = null;
  let nummer = 0;
  for (const b of bloecke) {
    nummer = b.type === "numberedListItem" ? (vorher === b.type ? nummer + 1 : startNummer(b)) : 0;
    const teil = blockMarkdown(b, nummer, einb);
    if (teil === "") continue;
    if (vorher !== null) ergebnis += vorher === b.type && LISTEN.has(b.type) ? "\n" : "\n\n";
    ergebnis += teil;
    vorher = b.type;
  }
  return ergebnis;
}

function startNummer(b: NotizBlock): number {
  const start = z.number().int().min(0).safeParse(b.props.start);
  return start.success ? start.data : 1;
}

/** Ein Block mit seinen Kindern. Die Kinder rücken unter den Text des Blocks ein. */
function blockMarkdown(b: NotizBlock, nummer: number, einb: Einbettungen): string {
  const zeile = inline(b.content, einb.links);
  const kopf = ((): string => {
    switch (b.type) {
      case "paragraph":
        return zeile;
      case "heading": {
        const stufe = z.number().int().min(1).max(6).catch(1).parse(b.props.level);
        return zeile === "" ? "" : `${"#".repeat(stufe)} ${zeile}`;
      }
      case "bulletListItem":
      case "toggleListItem":
        return `- ${zeile}`;
      case "numberedListItem":
        return `${String(nummer)}. ${zeile}`;
      case "checkListItem":
        return `- [${b.props.checked === true ? "x" : " "}] ${zeile}`;
      case "quote":
        return zeile === "" ? "" : zeile.split("\n").map((z) => `> ${z}`).join("\n");
      case "codeBlock": {
        const sprache = z.string().catch("").parse(b.props.language);
        return `\`\`\`${sprache}\n${klartext(b.content)}\n\`\`\``;
      }
      case "divider":
        return "---";
      case "table":
        return tabelle(b.content, einb.links);
      case "image":
      case "file":
      case "video":
      case "audio":
        return datei(b, einb.bilder);
      case "skizze":
        return skizzeMarkdown(b, einb.skizzen);
      case NOTIZ_EINBETTUNG:
      case SEITEN_EINBETTUNG:
      case MITSCHRIFT_EINBETTUNG:
      case DIAGRAMM_EINBETTUNG:
        return einbettungMarkdown(b, einb.links);
      // Ticket 204: Abschnitt und Diagramm der Mitschrift. Den Namen des Abschnitts in der Sprache der Person setzt
      // `alsMarkdown` in `mitschrift-inhalt.ts`; hier, etwa in einer eigenen Notiz, steht er auf Deutsch.
      case ABSCHNITT_BLOCK: {
        const a = abschnittVon(b);
        return a === null ? "" : `## ${ABSCHNITT_NAMEN.de[a]}`;
      }
      case DIAGRAMM_BLOCK:
        return diagrammMarkdown(z.string().catch("").parse(b.props.mermaid));
      case FACHZEICHEN_BLOCK:
        return fachzeichenMarkdown({ art: z.enum(FACHZEICHEN_ARTEN).catch("formel").parse(b.props.art), quelltext: z.string().catch("").parse(b.props.quelltext) });
      default:
        return zeile;
    }
  })();
  const kinder = folge(b.children, einb);
  if (kinder === "") return kopf;
  // Unter einer Überschrift gliedert die Überschrift selbst, Einzug machte aus dem Inhalt nur Fliesstext.
  if (b.type === "heading") return kopf === "" ? kinder : `${kopf}\n\n${kinder}`;
  const einzug = " ".repeat(LISTEN.has(b.type) ? kopf.indexOf(" ") + 1 : 2);
  const eingerueckt = kinder
    .split("\n")
    .map((z) => (z === "" ? z : einzug + z))
    .join("\n");
  return kopf === "" ? eingerueckt : `${kopf}\n${eingerueckt}`;
}

const stileSchema = z
  .object({
    bold: z.literal(true).optional(),
    italic: z.literal(true).optional(),
    strike: z.literal(true).optional(),
    code: z.literal(true).optional(),
    underline: z.literal(true).optional(),
    textColor: z.string().optional(),
    backgroundColor: z.string().optional(),
  })
  .catch({});
const textSchema = z.object({ type: z.literal("text"), text: z.string(), styles: stileSchema.optional() });
const linkSchema = z.object({ type: z.literal("link"), href: z.string(), content: z.array(textSchema) });

/** Inline-Inhalt von BlockNote als Markdown. Unbekannte Teile behalten ihren Text, falls sie einen haben. */
function inline(content: unknown, links: Linknamen): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((teil: unknown) => {
      const t = textSchema.safeParse(teil);
      if (t.success) return gestylt(t.data.text, t.data.styles ?? {});
      const l = linkSchema.safeParse(teil);
      if (l.success) return `[${inline(l.data.content, links)}](${l.data.href})`;
      const n = alsNotizLink(teil);
      if (n) return notizLinkMarkdown(n, links.notizen);
      const ziel = alsZielLink(teil);
      if (ziel) {
        const name = links.ziele.get(zielSchluessel(ziel));
        return name === undefined ? "" : `[[${name}]]`;
      }
      const sonst = z.object({ text: z.string() }).safeParse(teil);
      return sonst.success ? sonst.data.text : "";
    })
    .join("");
}

/** Text mit Auszeichnung. Leerzeichen am Rand bleiben ausserhalb der Zeichen, sonst gilt die Auszeichnung nicht. */
function gestylt(text: string, stile: z.infer<typeof stileSchema>): string {
  const [, vorne = "", kern = "", hinten = ""] = /^(\s*)(.*?)(\s*)$/s.exec(text) ?? [];
  if (kern === "") return text;
  if (stile.code) return `${vorne}\`${kern}\`${hinten}`;
  let aussen = kern;
  // HTML innen, Markdown aussen: So bleibt `**` am Wort und Obsidian erkennt die Auszeichnung.
  if (stile.underline) aussen = `<u>${aussen}</u>`;
  if (istHervorhebenFarbe(stile.textColor)) aussen = `<span style="color: ${OBSIDIAN_HEX[stile.textColor]}">${aussen}</span>`;
  if (stile.strike) aussen = `~~${aussen}~~`;
  if (stile.italic) aussen = `*${aussen}*`;
  if (stile.bold) aussen = `**${aussen}**`;
  if (istHervorhebenFarbe(stile.backgroundColor)) aussen = `==${aussen}==`;
  return vorne + aussen + hinten;
}

/** Text eines Codeblocks: BlockNote speichert ihn als Liste von Textteilen ohne Auszeichnung. */
function klartext(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((teil: unknown) => z.object({ text: z.string() }).catch({ text: "" }).parse(teil).text).join("");
}

const tabelleSchema = z.object({
  type: z.literal("tableContent"),
  rows: z.array(z.object({ cells: z.array(z.unknown()) })),
});

/** Tabelle als GFM. Die erste Zeile ist immer der Kopf, weil GFM ohne Kopf keine Tabelle kennt. */
function tabelle(content: unknown, links: Linknamen): string {
  const t = tabelleSchema.safeParse(content);
  if (!t.success || t.data.rows.length === 0) return "";
  const zeilen = t.data.rows.map((r) => r.cells.map((c) => zelle(c, links)));
  const breite = Math.max(...zeilen.map((z) => z.length));
  const zeile = (zellen: string[]) =>
    `| ${Array.from({ length: breite }, (_, i) => zellen[i] ?? "").join(" | ")} |`;
  const [kopf = [], ...rest] = zeilen;
  return [zeile(kopf), zeile(Array<string>(breite).fill("---")), ...rest.map(zeile)].join("\n");
}

/** Eine Zelle: entweder Inline-Inhalt oder ein Objekt `tableCell` mit Inline-Inhalt. Ohne Zeilenumbruch und mit `\|`. */
function zelle(z: unknown, links: Linknamen): string {
  const inhalt = Array.isArray(z) ? z : (z as { content?: unknown } | null)?.content;
  return inline(inhalt, links).replace(/\n/g, " ").replace(/\|/g, "\\|");
}

/** Ticket 100: Link auf eine eigene Notiz als `[[Name]]` oder `[[Name#Überschrift]]` wie in Obsidian. */
function notizLinkMarkdown(link: NotizLinkZiel, links: ReadonlyMap<string, LinkName>): string {
  const ziel = links.get(link.notizId);
  if (!ziel) return "";
  const ueberschrift = link.ueberschriftId === "" ? undefined : linkTeil(ziel.ueberschriften.get(link.ueberschriftId) ?? "");
  return ueberschrift ? `[[${ziel.name}#${ueberschrift}]]` : `[[${ziel.name}]]`;
}

/**
 * Ticket 106: eine eingebettete Notiz, ein Abschnitt oder eine Seite eines PDFs als `![[…]]` wie in Obsidian, mit dem Namen
 * des Links auf dasselbe Ziel. Ein fremdes Ziel fällt weg wie sein Link.
 */
function einbettungMarkdown(b: NotizBlock, links: Linknamen): string {
  const notizZiel = alsNotizEinbettung(b);
  const link = notizZiel ? notizLinkMarkdown(notizZiel, links.notizen) : (andereEinbettung(b, links.ziele) ?? seitenName(alsSeitenEinbettung(b), links.ziele));
  return link === "" ? "" : `!${link}`;
}

/**
 * Ticket 220: eine eingebettete Mitschrift als `[[mitschrift:<Session>]]`, ihr Abschnitt mit `#<Überschrift>`, ein
 * Diagramm als `[[diagramm:<Titel>]]`. Fehlt die Überschrift, zeigt der Verweis auf die ganze Mitschrift. undefined bei
 * anderen Blöcken.
 */
function andereEinbettung(b: NotizBlock, ziele: ReadonlyMap<string, string>): string | undefined {
  const mitschrift = alsMitschriftEinbettung(b);
  const diagramm = alsDiagrammEinbettung(b);
  if (!mitschrift && !diagramm) return undefined;
  const name = mitschrift
    ? ((mitschrift.ueberschriftId === "" ? undefined : ziele.get(abschnittSchluessel(mitschrift.mitschriftId, mitschrift.ueberschriftId))) ??
      ziele.get(zielSchluessel({ art: "mitschrift", zielId: mitschrift.mitschriftId, seite: 0 })))
    : ziele.get(zielSchluessel({ art: "diagramm", zielId: diagramm ?? "", seite: 0 }));
  return name === undefined ? "" : `[[${name}]]`;
}

function seitenName(ziel: ReturnType<typeof alsSeitenEinbettung>, ziele: ReadonlyMap<string, string>): string {
  const name = ziel ? ziele.get(zielSchluessel(ziel)) : undefined;
  return name === undefined ? "" : `[[${name}]]`;
}

/** Ein Text als Teil von `[[…]]`: Zeichen, die in Obsidian einen Link beenden oder teilen, werden Leerzeichen. */
export function linkTeil(text: string): string {
  return text.replace(/[[\]|#^\n]/g, " ").replace(/\s+/g, " ").trim();
}

/** Bild als Bild, andere Dateien als Link. Ohne Adresse gibt es nichts zu zeigen. */
function datei(b: NotizBlock, bilder: ReadonlyMap<string, string>): string {
  const url = z.string().catch("").parse(b.props.url);
  if (url === "") return "";
  const beschriftung = z.string().catch("").parse(b.props.caption);
  const eingebettet = b.type === "image" ? bilder.get(url) : undefined;
  if (eingebettet !== undefined) return beschriftung === "" ? `![[${eingebettet}]]` : `![[${eingebettet}]]\n${beschriftung}`;
  // Beim Bild ist der Dateiname keine Beschreibung des Bildes, darum ohne Beschriftung leer.
  if (b.type === "image") return `![${beschriftung}](${url})`;
  return `[${beschriftung || z.string().catch("").parse(b.props.name) || url}](${url})`;
}

/** Skizze als Einbettung wie in Obsidian (Ticket 102), mit dem Namen aus `skizzenNamen`. */
function skizzeMarkdown(b: NotizBlock, skizzen: ReadonlyMap<string, string>): string {
  const name = skizzen.get(z.string().catch("").parse(b.props.skizzeId));
  return name === undefined ? "" : `![[${name}]]`;
}

/**
 * Namen der Skizzen einer Notiz in `![[…]]`, auch für die PNGs, die mit der Notiz an Turny gehen. `ids` in der Reihenfolge
 * der Notiz, `titel` ordnet jeder Skizze der Person ihren Titel zu; fehlt eine, fehlt auch ihr Name. Turny unterscheidet
 * Skizzen nur am Namen, darum trägt jede einen anderen (Ticket 131): Ohne Titel heisst sie "Skizze 1", "Skizze 2" in der
 * Reihenfolge der Notiz, ein Titel, den eine frühere Skizze schon trägt, bekommt " (2)", " (3)". Ein Titel geht dabei
 * jeder Nummer vor. Zeichen, die in Obsidian einen Link beenden oder teilen, werden Leerzeichen.
 */
export function skizzenNamen(ids: readonly string[], titel: ReadonlyMap<string, string>): Map<string, string> {
  const namen = new Map<string, string>();
  const vergeben = new Set<string>();
  const bereinigt = (id: string) => (titel.get(id) ?? "").replace(/[[\]|#^\n]/g, " ").trim();
  for (const id of ids) {
    const name = bereinigt(id);
    if (name !== "" && titel.has(id) && !vergeben.has(name)) {
      namen.set(id, name);
      vergeben.add(name);
    }
  }
  let nummer = 0;
  for (const id of ids) {
    if (namen.has(id) || !titel.has(id)) continue;
    const name = bereinigt(id);
    let neu: string;
    if (name === "") {
      do neu = `Skizze ${String(++nummer)}`;
      while (vergeben.has(neu));
    } else {
      let zusatz = 1;
      do neu = `${name} (${String(++zusatz)})`;
      while (vergeben.has(neu));
    }
    namen.set(id, neu);
    vergeben.add(neu);
  }
  return namen;
}
