import { ABSCHNITT_BLOCK, abschnittVon } from "./mitschrift-inhalt";
import type { MitschriftAbschnitt, NotizBlock } from "./schemas";

/**
 * Links zwischen eigenen Notizen im BlockNote-JSON (Ticket 100). Ein Link ist Inline-Inhalt der Art `notizLink` und nennt
 * nur die ID der Zielnotiz und, bei einem Link auf eine Überschrift, die ID ihres Blocks. Leer heisst: auf die Notiz.
 */
export interface NotizLinkZiel {
  notizId: string;
  ueberschriftId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ein Teil des Inline-Inhalts als Link auf eine Notiz, sonst null. */
export function alsNotizLink(teil: unknown): NotizLinkZiel | null {
  if (typeof teil !== "object" || teil === null) return null;
  const t = teil as { type?: unknown; props?: unknown };
  if (t.type !== "notizLink" || typeof t.props !== "object" || t.props === null) return null;
  const p = t.props as { notizId?: unknown; ueberschriftId?: unknown };
  if (typeof p.notizId !== "string" || !UUID.test(p.notizId)) return null;
  return { notizId: p.notizId.toLowerCase(), ueberschriftId: typeof p.ueberschriftId === "string" ? p.ueberschriftId : "" };
}

/**
 * Alle Links auf Notizen in den Blöcken, auch in eingerückten und in Tabellen, in der Reihenfolge des Textes, ohne
 * Doppelte. Ticket 106: Eine eingebettete Notiz zählt wie ein Link auf sie.
 */
export function notizLinksIn(bloecke: NotizBlock[]): NotizLinkZiel[] {
  const gefunden = new Map<string, NotizLinkZiel>();
  inlineDurchgehen(bloecke, (teil) => {
    const link = alsNotizLink(teil) ?? alsNotizEinbettung(teil);
    if (link) gefunden.set(`${link.notizId}#${link.ueberschriftId}`, link);
    return link !== null;
  });
  return [...gefunden.values()];
}

/**
 * Ticket 106: Block einer eingebetteten Notiz. Er nennt wie der Link nur die ID der Notiz und, bei einem Abschnitt, die
 * Block-ID seiner Überschrift. Leer heisst: die ganze Notiz.
 */
export const NOTIZ_EINBETTUNG = "notizEinbettung";
/** Ticket 106: Block einer eingebetteten Seite eines PDFs, mit der ID des PDFs und der Seite, gezählt wie im Viewer. */
export const SEITEN_EINBETTUNG = "seitenEinbettung";

/** Ein Block als eingebettete Notiz oder eingebetteter Abschnitt, sonst null. */
export function alsNotizEinbettung(block: unknown): NotizLinkZiel | null {
  if (typeof block !== "object" || block === null) return null;
  const b = block as { type?: unknown; props?: unknown };
  if (b.type !== NOTIZ_EINBETTUNG) return null;
  return alsNotizLink({ type: "notizLink", props: b.props });
}

/** Ein Block als eingebettete Seite eines PDFs, als Link auf die Dokumentseite, sonst null. */
export function alsSeitenEinbettung(block: unknown): ZielLink | null {
  if (typeof block !== "object" || block === null) return null;
  const b = block as { type?: unknown; props?: unknown };
  if (b.type !== SEITEN_EINBETTUNG || typeof b.props !== "object" || b.props === null) return null;
  const p = b.props as { dokumentId?: unknown; seite?: unknown };
  return alsZielLink({ type: "zielLink", props: { art: "dokumentseite", zielId: p.dokumentId, seite: p.seite } });
}

/**
 * Ticket 220: Block einer eingebetteten Mitschrift, mit der ID der Mitschrift und, bei einem Abschnitt, der Block-ID
 * seiner Überschrift oder eines der drei festen Abschnitte. Leer heisst: die ganze Mitschrift.
 */
export const MITSCHRIFT_EINBETTUNG = "mitschriftEinbettung";
/** Ticket 220: Block eines eingebetteten gespeicherten Diagramms, mit seiner ID. */
export const DIAGRAMM_EINBETTUNG = "diagrammEinbettung";

/** Ticket 220: Ein Block als eingebettete Mitschrift oder eingebetteter Abschnitt daraus, sonst null. */
export function alsMitschriftEinbettung(block: unknown): { mitschriftId: string; ueberschriftId: string } | null {
  if (typeof block !== "object" || block === null) return null;
  const b = block as { type?: unknown; props?: unknown };
  if (b.type !== MITSCHRIFT_EINBETTUNG || typeof b.props !== "object" || b.props === null) return null;
  const p = b.props as { mitschriftId?: unknown; ueberschriftId?: unknown };
  if (typeof p.mitschriftId !== "string" || !UUID.test(p.mitschriftId)) return null;
  return { mitschriftId: p.mitschriftId.toLowerCase(), ueberschriftId: typeof p.ueberschriftId === "string" ? p.ueberschriftId : "" };
}

/** Ticket 220: die eingebetteten Abschnitte aus Mitschriften, auch in eingerückten Blöcken, in der Reihenfolge des Textes. */
export function mitschriftAbschnitteIn(bloecke: NotizBlock[]): { mitschriftId: string; ueberschriftId: string }[] {
  return bloecke.flatMap((b) => {
    const e = alsMitschriftEinbettung(b);
    return [...(e && e.ueberschriftId !== "" ? [e] : []), ...mitschriftAbschnitteIn(b.children)];
  });
}

/** Ein Schlüssel je eingebettetem Abschnitt einer Mitschrift, für den Namen im Markdown. */
export function abschnittSchluessel(mitschriftId: string, ueberschriftId: string): string {
  return `${zielSchluessel({ art: "mitschrift", zielId: mitschriftId, seite: 0 })}#${ueberschriftId}`;
}

/** Ticket 220: Ein Block als eingebettetes Diagramm, mit der ID des Diagramms, sonst null. */
export function alsDiagrammEinbettung(block: unknown): string | null {
  if (typeof block !== "object" || block === null) return null;
  const b = block as { type?: unknown; props?: unknown };
  if (b.type !== DIAGRAMM_EINBETTUNG || typeof b.props !== "object" || b.props === null) return null;
  const id = (b.props as { diagrammId?: unknown }).diagrammId;
  return typeof id === "string" && UUID.test(id) ? id.toLowerCase() : null;
}

/** Ticket 220: Eine eingebettete Mitschrift oder ein eingebettetes Diagramm als Link auf das Ziel, sonst null. */
function alsEinbettungsZiel(block: unknown): ZielLink | null {
  const mitschrift = alsMitschriftEinbettung(block);
  if (mitschrift) return { art: "mitschrift", zielId: mitschrift.mitschriftId, seite: 0 };
  const diagramm = alsDiagrammEinbettung(block);
  return diagramm ? { art: "diagramm", zielId: diagramm, seite: 0 } : null;
}

/**
 * Ticket 101: Ziele eines Links ausser eigenen Notizen. Im BlockNote-JSON Inline-Inhalt der Art `zielLink` mit `art`,
 * `zielId` und, nur bei einer Dokumentseite, `seite`, gezählt wie im Viewer. Sonst ist `seite` 0.
 */
export const ZIEL_LINK_ARTEN = ["lernziel", "mitschrift", "dokumentseite", "markierung", "diagramm"] as const;
export type ZielLinkArt = (typeof ZIEL_LINK_ARTEN)[number];
export interface ZielLink {
  art: ZielLinkArt;
  zielId: string;
  seite: number;
}

/** Ein Teil des Inline-Inhalts als Link auf ein Lernziel, eine Mitschrift, eine Dokumentseite oder Markierung, sonst null. */
export function alsZielLink(teil: unknown): ZielLink | null {
  if (typeof teil !== "object" || teil === null) return null;
  const t = teil as { type?: unknown; props?: unknown };
  if (t.type !== "zielLink" || typeof t.props !== "object" || t.props === null) return null;
  const p = t.props as { art?: unknown; zielId?: unknown; seite?: unknown };
  const art = ZIEL_LINK_ARTEN.find((a) => a === p.art);
  if (!art || typeof p.zielId !== "string" || !UUID.test(p.zielId)) return null;
  const seite = art === "dokumentseite" ? Number(p.seite) : 0;
  if (!Number.isInteger(seite) || seite < 0 || (art === "dokumentseite" && seite < 1)) return null;
  return { art, zielId: p.zielId.toLowerCase(), seite };
}

/** Ein Schlüssel je Ziel, für Zuordnungen wie die Namen im Markdown. */
export function zielSchluessel(link: ZielLink): string {
  return `${link.art}:${link.zielId}:${String(link.seite)}`;
}

/**
 * Alle Links auf Lernziele, Mitschriften, Dokumentseiten und Markierungen, in der Reihenfolge des Textes, ohne Doppelte.
 * Ticket 106: Eine eingebettete Seite zählt wie ein Link auf sie, Ticket 220 ebenso eine eingebettete Mitschrift und
 * ein eingebettetes Diagramm.
 */
export function zielLinksIn(bloecke: NotizBlock[]): ZielLink[] {
  const gefunden = new Map<string, ZielLink>();
  inlineDurchgehen(bloecke, (teil) => {
    const link = alsZielLink(teil) ?? alsSeitenEinbettung(teil) ?? alsEinbettungsZiel(teil);
    if (link) gefunden.set(zielSchluessel(link), link);
    return link !== null;
  });
  return [...gefunden.values()];
}

/**
 * Ruft `besuchen` für jeden Teil des Inline-Inhalts auf, auch in eingerückten Blöcken und in Tabellen. Gibt `besuchen`
 * true zurück, war der Teil ein Link, und es geht nicht in ihn hinein. Ticket 106: auch für jeden Block selbst, vor
 * seinem Inhalt, damit Einbettungen als Links zählen.
 */
function inlineDurchgehen(bloecke: NotizBlock[], besuchen: (teil: unknown) => boolean): void {
  const teile = (content: unknown) => {
    if (Array.isArray(content)) {
      for (const teil of content) {
        if (besuchen(teil)) continue;
        // Zellen einer Tabelle sind Listen von Inline-Inhalt oder Objekte mit `content`.
        if (Array.isArray(teil)) teile(teil);
        else if (typeof teil === "object" && teil !== null && "content" in teil) teile((teil as { content: unknown }).content);
      }
    } else if (typeof content === "object" && content !== null && "rows" in content) {
      const rows = content.rows;
      if (Array.isArray(rows)) for (const r of rows) teile((r as { cells?: unknown } | null)?.cells);
    }
  };
  const bloeckeDurchgehen = (liste: NotizBlock[]) => {
    for (const b of liste) {
      besuchen(b);
      teile(b.content);
      bloeckeDurchgehen(b.children);
    }
  };
  bloeckeDurchgehen(bloecke);
}

/** Die Überschriften einer Notiz mit Block-ID und Text ohne Auszeichnung, in der Reihenfolge des Textes. Leere fallen weg. */
export function ueberschriftenIn(bloecke: NotizBlock[]): { id: string; text: string }[] {
  const liste: { id: string; text: string }[] = [];
  const durchgehen = (bs: NotizBlock[]) => {
    for (const b of bs) {
      const text = klartext(b.content).trim();
      if (b.type === "heading" && text !== "") liste.push({ id: b.id, text });
      durchgehen(b.children);
    }
  };
  durchgehen(bloecke);
  return liste;
}

/**
 * Ticket 220: Überschriften und die drei festen Abschnitte einer Mitschrift, in der Reihenfolge des Textes. `abschnitt`
 * nennt den festen Abschnitt, dessen Name von der Sprache abhängt; bei einer Überschrift ist er null.
 */
export function kopfzeilenIn(bloecke: NotizBlock[]): { id: string; text: string; abschnitt: MitschriftAbschnitt | null }[] {
  const liste: { id: string; text: string; abschnitt: MitschriftAbschnitt | null }[] = [];
  const durchgehen = (bs: NotizBlock[]) => {
    for (const b of bs) {
      const abschnitt = abschnittVon(b);
      const text = klartext(b.content).trim();
      if (abschnitt !== null) liste.push({ id: b.id, text: "", abschnitt });
      else if (b.type === "heading" && text !== "") liste.push({ id: b.id, text, abschnitt: null });
      durchgehen(b.children);
    }
  };
  durchgehen(bloecke);
  return liste;
}

/** Der Text eines Blocks ohne Auszeichnung, auch der Text in Links. */
export function klartext(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((teil: unknown) => {
      if (typeof teil !== "object" || teil === null) return "";
      const t = teil as { text?: unknown; content?: unknown };
      if (typeof t.text === "string") return t.text;
      return klartext(t.content);
    })
    .join("");
}

/**
 * Ticket 106: ein Abschnitt zum Einbetten, die Überschrift mit dieser Block-ID und die Blöcke ihrer Ebene danach bis vor
 * die nächste Überschrift derselben oder einer höheren Ebene, wie ein Abschnitt in Obsidian. Auch eine eingerückte
 * Überschrift; ihr Abschnitt bleibt in ihrer Ebene. null, wenn es keine Überschrift mit dieser ID gibt. Ticket 220: In
 * einer Mitschrift auch einer der drei festen Abschnitte, bis vor den nächsten.
 */
export function abschnittAus(bloecke: NotizBlock[], ueberschriftId: string): NotizBlock[] | null {
  // Ticket 220: Einer der drei festen Abschnitte der Mitschrift steht über jeder Überschrift darin.
  const stufe = (b: NotizBlock) => (b.type === ABSCHNITT_BLOCK ? 0 : typeof b.props.level === "number" ? b.props.level : 1);
  const kopfArt = (b: NotizBlock) => b.type === "heading" || b.type === ABSCHNITT_BLOCK;
  const index = bloecke.findIndex((b) => b.id === ueberschriftId && kopfArt(b));
  if (index >= 0) {
    const kopf = bloecke[index] as NotizBlock;
    const ende = bloecke.findIndex((b, i) => i > index && kopfArt(b) && stufe(b) <= stufe(kopf));
    return bloecke.slice(index, ende < 0 ? undefined : ende);
  }
  for (const b of bloecke) {
    const innen = abschnittAus(b.children, ueberschriftId);
    if (innen) return innen;
  }
  return null;
}
