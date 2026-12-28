import { istHervorhebenFarbe } from "../shared/hervorheben";
import { alsDiagrammEinbettung, alsMitschriftEinbettung, alsNotizEinbettung, alsNotizLink, alsSeitenEinbettung, alsZielLink } from "../shared/notiz-links";
import type { NotizBlock } from "../shared/schemas";

/**
 * Blockarten im Editor der eigenen Notiz (Tickets 97 und 112), die Liste aus `out/04-oberflaeche.md`, Zeile
 * "Eigene Notiz", dazu die eingebettete Skizze (Ticket 102). Was BlockNote sonst kann (Zitat, Code, Video, Audio, Datei), bietet turned nicht an.
 */
export const BLOCKARTEN = [
  "paragraph",
  "heading",
  "bulletListItem",
  "numberedListItem",
  "checkListItem",
  "toggleListItem",
  "table",
  "image",
  "divider",
  "skizze",
  "notizEinbettung",
  "seitenEinbettung",
  "mitschriftEinbettung",
  "diagrammEinbettung",
  "mitschriftAbschnitt",
  "diagramm",
  "fachzeichen",
] as const;

/** Adresse der Bilder, die turned selbst ablegt. Bilder von anderswo lädt der Editor nicht (Ticket 112). */
export const NOTIZ_BILD_PFAD = "/api/notiz-bilder/";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Auszeichnungen im Text. Code gibt es nicht, Textfarbe und Hintergrund nur in der Palette von Obsidian. */
const STILE = new Set(["bold", "italic", "underline", "strike"]);

/**
 * Macht gespeicherte Blöcke passend für den Editor. Notizen aus Ticket 96 können Blockarten, Farben und Auszeichnungen
 * enthalten, die der Editor nicht mehr kennt; BlockNote bricht beim Laden solcher Blöcke ab. Fremde Blockarten werden
 * Absätze mit ihrem Text, fremde Auszeichnungen und Farben fallen weg. Ein Bild mit fremder Adresse, etwa aus
 * eingefügtem HTML, wird ein Absatz mit Link: So lädt der Browser beim Öffnen nichts von fremden Servern.
 */
export function inhaltFuerEditor(bloecke: NotizBlock[]): NotizBlock[] {
  return bloecke.map(block);
}

function block(b: NotizBlock): NotizBlock {
  const props = { ...b.props };
  delete props.textColor;
  delete props.backgroundColor;
  if (b.type === "image" && !(typeof props.url === "string" && props.url.startsWith(NOTIZ_BILD_PFAD))) {
    const url = typeof props.url === "string" ? props.url : "";
    const name = typeof props.caption === "string" && props.caption !== "" ? props.caption : url;
    const content = url === "" ? [] : [{ type: "link", href: url, content: [{ type: "text", text: name, styles: {} }] }];
    return { id: b.id, type: "paragraph", props: {}, content, children: b.children.map(block) };
  }
  // Ticket 102: Eine Skizze nennt nur ihre ID. Ohne gültige ID bleibt ein leerer Absatz.
  if (b.type === "skizze") {
    const skizzeId = b.props.skizzeId;
    if (typeof skizzeId === "string" && UUID.test(skizzeId)) return { id: b.id, type: "skizze", props: { skizzeId }, children: [] };
    return { id: b.id, type: "paragraph", props: {}, content: [], children: b.children.map(block) };
  }
  // Ticket 106: Eingebettetes nennt nur sein Ziel. Ohne gültiges Ziel bleibt ein leerer Absatz.
  if (b.type === "notizEinbettung" || b.type === "seitenEinbettung") {
    const notizZiel = alsNotizEinbettung(b);
    if (notizZiel) return { id: b.id, type: b.type, props: { ...notizZiel }, children: [] };
    const seite = alsSeitenEinbettung(b);
    if (seite) return { id: b.id, type: b.type, props: { dokumentId: seite.zielId, seite: seite.seite }, children: [] };
    return { id: b.id, type: "paragraph", props: {}, content: [], children: b.children.map(block) };
  }
  // Ticket 220: ebenso eine eingebettete Mitschrift oder ein eingebettetes Diagramm.
  if (b.type === "mitschriftEinbettung") {
    const ziel = alsMitschriftEinbettung(b);
    return ziel ? { id: b.id, type: b.type, props: { ...ziel }, children: [] } : { id: b.id, type: "paragraph", props: {}, content: [], children: b.children.map(block) };
  }
  if (b.type === "diagrammEinbettung") {
    const diagrammId = alsDiagrammEinbettung(b);
    return diagrammId ? { id: b.id, type: b.type, props: { diagrammId }, children: [] } : { id: b.id, type: "paragraph", props: {}, content: [], children: b.children.map(block) };
  }
  // Ticket 204: Abschnitt, Diagramm und Fachzeichen (Ticket 555) haben keinen Text und keine Kinder.
  if (b.type === "mitschriftAbschnitt" || b.type === "diagramm" || b.type === "fachzeichen") return { id: b.id, type: b.type, props, children: [] };
  if ((BLOCKARTEN as readonly string[]).includes(b.type)) {
    if (b.type === "image" || b.type === "divider") return { ...b, props, children: b.children.map(block) };
    const content = b.type === "table" ? tabelle(b.content) : inline(b.content);
    return { ...b, props, content, children: b.children.map(block) };
  }
  return { id: b.id, type: "paragraph", props: {}, content: inline(b.content), children: b.children.map(block) };
}

/** Inline-Inhalt: Text und Links bleiben, mit den erlaubten Auszeichnungen. Text als Zeichenkette wird ein Textteil. */
function inline(content: unknown): unknown[] {
  if (typeof content === "string") return content === "" ? [] : [{ type: "text", text: content, styles: {} }];
  if (!Array.isArray(content)) return [];
  return content.flatMap((teil: unknown): unknown[] => {
    if (typeof teil !== "object" || teil === null) return [];
    const t = teil as { type?: unknown; text?: unknown; styles?: unknown; href?: unknown; content?: unknown };
    if (t.type === "link" && typeof t.href === "string") return [{ type: "link", href: t.href, content: inline(t.content) }];
    // Ticket 100: Link auf eine eigene Notiz, nur mit gültiger ID. Sonst fällt er weg.
    if (t.type === "notizLink") {
      const link = alsNotizLink(teil);
      return link ? [{ type: "notizLink", props: link }] : [];
    }
    // Ticket 101: Link auf ein Lernziel, eine Mitschrift, eine Dokumentseite oder Markierung, ebenso nur gültig.
    if (t.type === "zielLink") {
      const link = alsZielLink(teil);
      return link ? [{ type: "zielLink", props: link }] : [];
    }
    if (typeof t.text !== "string") return [];
    return [{ type: "text", text: t.text, styles: stile(t.styles) }];
  });
}

function stile(styles: unknown): Record<string, unknown> {
  if (typeof styles !== "object" || styles === null) return {};
  const ergebnis: Record<string, unknown> = {};
  for (const [name, wert] of Object.entries(styles)) {
    if (STILE.has(name) && wert === true) ergebnis[name] = true;
    if ((name === "backgroundColor" || name === "textColor") && istHervorhebenFarbe(wert)) ergebnis[name] = wert;
  }
  return ergebnis;
}

/** Tabelle: Zellen behalten Text und erlaubte Auszeichnungen, Zellfarben fallen weg. */
function tabelle(content: unknown): unknown {
  if (typeof content !== "object" || content === null) return content;
  const t = content as { rows?: unknown };
  if (!Array.isArray(t.rows)) return content;
  return {
    ...t,
    rows: t.rows.map((zeile: unknown) => {
      const z = zeile as { cells?: unknown };
      if (!Array.isArray(z.cells)) return zeile;
      return {
        ...z,
        cells: z.cells.map((zelle: unknown) => {
          if (Array.isArray(zelle)) return inline(zelle);
          if (typeof zelle !== "object" || zelle === null) return zelle;
          const c = zelle as { props?: Record<string, unknown>; content?: unknown };
          const props = { ...c.props };
          delete props.textColor;
          delete props.backgroundColor;
          return { ...c, props, content: inline(c.content) };
        }),
      };
    }),
  };
}
