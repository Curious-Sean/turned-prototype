import { useEffect, useRef, useState } from "react";
import {
  ORDNEN_ANWEISUNG_ZEICHEN,
  ordnenArtSchema,
  type Auswahlstelle,
  type Mitschrift,
  type NotizBlock,
  type OrdnenArt,
} from "../shared/schemas";
import { alleBloecke, hatFormatierung, inlineText, nurGanz, satzbereiche } from "../shared/mitschrift-auswahl";
import { abschnittVon } from "../shared/mitschrift-inhalt";
import { useEscape } from "./escape";
import { Icon } from "./Icon";
import type { useNotizEditor } from "./NotizEditor";
import { useT } from "./sprache";

// Ticket 201: "Neu ordnen" in der Mitschrift (03-lernablauf.md, "Mitschrift", "Neu ordnen"). Solange die Leiste offen ist,
// nimmt der Text keine Eingabe an, und Anstreichen wählt: Sätze im Absatz, Zellen in der Tabelle, sonst ganze Blöcke.

type Editor = ReturnType<typeof useNotizEditor>;

/** Name der Hervorhebung im Browser, siehe `::highlight` in stil.css. */
const HERVORHEBUNG = "mitschrift-auswahl";

/** Die Stellen im Dokument des Editors, an denen der Text eines Absatzes und jede Zelle einer Tabelle steht. */
function textstellen(editor: Editor): Map<string, { art: string; anfang: number; ende: number; zellen: { von: number; bis: number }[] }> {
  const stellen = new Map<string, { art: string; anfang: number; ende: number; zellen: { von: number; bis: number }[] }>();
  editor.prosemirrorState.doc.descendants((knoten, pos) => {
    if (knoten.type.name !== "blockContainer") return;
    const inhalt = knoten.firstChild;
    if (!inhalt) return;
    const zellen: { von: number; bis: number }[] = [];
    inhalt.descendants((k, p) => {
      const name = k.type.name;
      if (name === "tableCell" || name === "tableHeader") zellen.push({ von: pos + 2 + p, bis: pos + 2 + p + k.nodeSize });
    });
    stellen.set(String(knoten.attrs.id), { art: inhalt.type.name, anfang: pos + 2, ende: pos + 1 + inhalt.nodeSize - 1, zellen });
  });
  return stellen;
}

const elementVon = (editor: Editor, id: string) => editor.prosemirrorView.dom.querySelector(`[data-id="${CSS.escape(id)}"] > .bn-block-content`);

/** Wo die Maus drückte und losliess. */
export interface Zug {
  von: { x: number; y: number; ziel: Element | null };
  bis: { x: number; y: number; ziel: Element | null };
}

/** Von wo bis wo im Dokument des Editors die Person angestrichen hat. null: nichts in der Mitschrift. */
function streckeLesen(editor: Editor, zug?: Zug): { von: number; bis: number } | null {
  const view = editor.prosemirrorView;
  if (zug && Math.hypot(zug.bis.x - zug.von.x, zug.bis.y - zug.von.y) > 4) {
    // Beginnt der Zug über einer Tabelle und endet darin, kürzt der Editor die Auswahl des Fensters auf die Tabelle. Die
    // Orte der Maus kennt er nicht.
    const innen = (o: Zug["von"]) => (view.dom.contains(o.ziel) ? view.posAtCoords({ left: o.x, top: o.y })?.pos : undefined);
    const a = innen(zug.von);
    const b = innen(zug.bis);
    if (a !== undefined && b !== undefined) return { von: Math.min(a, b), bis: Math.max(a, b) };
  }
  const bereich = document.getSelection();
  if (!bereich || bereich.rangeCount === 0 || bereich.isCollapsed) return null;
  const stueck = bereich.getRangeAt(0);
  if (!stueck.intersectsNode(view.dom)) return null;
  const stelle = (knoten: Node, versatz: number, sonst: number) => (view.dom.contains(knoten) ? view.posAtDOM(knoten, versatz) : sonst);
  return {
    von: stelle(stueck.startContainer, stueck.startOffset, 0),
    bis: stelle(stueck.endContainer, stueck.endOffset, editor.prosemirrorState.doc.content.size),
  };
}

/**
 * Was die Person in der Mitschrift angestrichen hat, eingerastet auf Sätze, Zellen und ganze Blöcke. null: nichts. Bild,
 * Skizze und Diagramm haben keinen Text zum Anstreichen: Dort genügt ein Klick.
 */
export function auswahlLesen(editor: Editor, zug?: Zug): Auswahlstelle[] | null {
  const ziele = zug ? [zug.von.ziel, zug.bis.ziel] : [];
  const strecke = streckeLesen(editor, zug);
  const { von, bis } = strecke ?? { von: 0, bis: 0 };
  const stellen = textstellen(editor);
  const beruehrt = (a: number, b: number) => a < bis && b > von;
  const ergebnis: Auswahlstelle[] = [];
  /** Ein ganzer Block nimmt mit, was unter ihm eingerückt ist. */
  const gehen = (liste: NotizBlock[]) => {
    for (const b of liste) {
      const s = stellen.get(b.id);
      if (!s || abschnittVon(b) !== null) continue;
      if (b.type === "table") {
        const teile = s.zellen.flatMap((z, i) => (beruehrt(z.von + 1, z.bis - 1) ? [i] : []));
        if (teile.length > 0) ergebnis.push({ blockId: b.id, teile });
      } else if (b.type === "paragraph") {
        const teile = satzbereiche(inlineText(b.content)).flatMap((r, i) => (beruehrt(s.anfang + r.von, s.anfang + r.bis) ? [i] : []));
        if (teile.length > 0) ergebnis.push({ blockId: b.id, teile });
      } else {
        const mitText = Array.isArray(b.content);
        const element = mitText ? null : elementVon(editor, b.id);
        if (mitText ? inlineText(b.content) !== "" && beruehrt(s.anfang, s.ende) : beruehrt(s.anfang - 1, s.anfang) || ziele.some((z) => element?.contains(z))) {
          ergebnis.push({ blockId: b.id });
          continue;
        }
      }
      gehen(b.children);
    }
  };
  gehen(editor.document);
  return ergebnis.length > 0 ? ergebnis : null;
}

/**
 * Bei "Neu gruppieren" zählt der ganze Eintrag, sobald etwas darin gewählt ist: Verschieben lässt sich nur er. Gibt die
 * IDs seiner Blöcke.
 */
function ganzeEintraege(m: Mitschrift, inhalt: NotizBlock[], auswahl: Auswahlstelle[]): string[] {
  const ids = new Set(auswahl.map((s) => s.blockId));
  const oberste = new Set(inhalt.filter((b) => alleBloecke([b]).some((x) => ids.has(x.id))).map((b) => b.id));
  return m.bloecke.filter((e) => e.blockIds.some((id) => oberste.has(id))).flatMap((e) => e.blockIds);
}

/**
 * Zeigt die Auswahl im Text: ganze Blöcke und Zellen über die Regeln, die sie zurückgibt, Sätze über die Hervorhebung
 * des Browsers, die den Text des Editors nicht anfasst.
 */
export function auswahlZeigen(editor: Editor, m: Mitschrift, art: OrdnenArt, auswahl: Auswahlstelle[]): string {
  const inhalt = editor.document as unknown as NotizBlock[];
  const wahl: Auswahlstelle[] = art === "gruppieren" ? ganzeEintraege(m, inhalt, auswahl).map((blockId) => ({ blockId })) : auswahl;
  const view = editor.prosemirrorView;
  const stellen = textstellen(editor);
  const nachId = new Map(alleBloecke(inhalt).map((b) => [b.id, b]));
  const regeln: string[] = [];
  const bereiche: Range[] = [];
  for (const { blockId, teile } of wahl) {
    const block = nachId.get(blockId);
    const s = stellen.get(blockId);
    if (!block || !s) continue;
    const ort = `.mitschrift-text [data-id="${CSS.escape(blockId)}"]`;
    if (teile === undefined) regeln.push(`${ort} > .bn-block-content`, ...(nurGanz(block.type) || art === "gruppieren" ? [`${ort} .bn-block-content`] : []));
    else if (block.type === "table") {
      const reihen = (block.content as { rows: { cells: unknown[] }[] }).rows;
      const orte = reihen.flatMap((r, i) => r.cells.map((_, j) => `${ort} tr:nth-child(${String(i + 1)}) > :nth-child(${String(j + 1)})`));
      regeln.push(...teile.flatMap((nr) => orte[nr] ?? []));
    } else {
      const saetze = satzbereiche(inlineText(block.content));
      for (const nr of teile) {
        const satz = saetze[nr];
        if (!satz) continue;
        const a = view.domAtPos(s.anfang + satz.von, 1);
        const b = view.domAtPos(s.anfang + satz.bis, -1);
        const r = document.createRange();
        r.setStart(a.node, a.offset);
        r.setEnd(b.node, b.offset);
        bereiche.push(r);
      }
    }
  }
  if ("highlights" in CSS) {
    if (bereiche.length > 0) CSS.highlights.set(HERVORHEBUNG, new Highlight(...bereiche));
    else CSS.highlights.delete(HERVORHEBUNG);
  }
  return regeln.length === 0 ? "" : `${regeln.join(",\n")} { background: var(--gruen-marke); }`;
}

/** Nimmt die Hervorhebung der Sätze weg. */
export function auswahlVerbergen(): void {
  if ("highlights" in CSS) CSS.highlights.delete(HERVORHEBUNG);
}

/** Was in der Leiste gewählt ist. `auswahl` null: die ganze Mitschrift. */
export interface Ordnenwahl {
  art: OrdnenArt;
  auswahl: Auswahlstelle[] | null;
}

/** Die Leiste "Neu ordnen" unter den Knöpfen der Mitschrift. */
export function OrdnenLeiste(props: {
  wahl: Ordnenwahl;
  setzen: (wahl: Ordnenwahl) => void;
  /** Der Text, wie der Editor ihn zeigt, für die Warnung zur Formatierung. */
  inhalt: NotizBlock[];
  laeuft: boolean;
  fehler: string | null;
  starten: (anweisung: string) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const [anweisung, setAnweisung] = useState("");
  const { art, auswahl } = props.wahl;
  useEscape(!props.laeuft, props.schliessen);
  // Geöffnet aus dem Text weiter unten, steht die Leiste sonst über dem Rand des Fensters.
  const leiste = useRef<HTMLFormElement>(null);
  useEffect(() => {
    leiste.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const gewaehlt = auswahl === null ? "mitschrift.ordnen.ganze" : art === "gruppieren" ? "mitschrift.ordnen.bloecke" : "mitschrift.ordnen.text";
  return (
    <form
      ref={leiste}
      className="mitschrift-ordnen"
      aria-label={t("mitschrift.ordnen")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!props.laeuft) props.starten(anweisung.trim());
      }}
    >
      <div className="wahl" role="group" aria-label={t("mitschrift.ordnen.art")}>
        {ordnenArtSchema.options.map((a) => (
          <button
            key={a}
            type="button"
            className={a === art ? "an" : ""}
            aria-pressed={a === art}
            disabled={props.laeuft}
            onClick={() => {
              props.setzen({ art: a, auswahl });
            }}
          >
            {t(`mitschrift.ordnen.${a}`)}
            <span className="wahl-hilfe">{t(`mitschrift.ordnen.${a}_hilfe`)}</span>
          </button>
        ))}
      </div>
      <p className="klein mitschrift-ordnen-auswahl" role="status">
        <span>{t(gewaehlt)}</span>{" "}
        {auswahl === null ? (
          <span className="leise">{t("mitschrift.ordnen.anstreichen")}</span>
        ) : (
          <button
            type="button"
            className="text-knopf"
            disabled={props.laeuft}
            onClick={() => {
              props.setzen({ art, auswahl: null });
            }}
          >
            {t("mitschrift.ordnen.zur_ganzen")}
          </button>
        )}
      </p>
      <label className="klein">
        {t("mitschrift.ordnen.anweisung")}
        <input
          type="text"
          value={anweisung}
          maxLength={ORDNEN_ANWEISUNG_ZEICHEN}
          disabled={props.laeuft}
          placeholder={t(`mitschrift.ordnen.${art}_beispiel`)}
          onChange={(e) => {
            setAnweisung(e.target.value);
          }}
        />
      </label>
      {art === "schreiben" && hatFormatierung(props.inhalt, auswahl) && (
        <p className="klein mitschrift-ordnen-warnung" role="status">
          <Icon name="info" groesse={16} /> {t("mitschrift.ordnen.formatierung")}
        </p>
      )}
      {props.fehler !== null && (
        <p className="klein fehler" role="alert">
          {props.fehler}
        </p>
      )}
      <div className="mitschrift-ordnen-knoepfe">
        {props.laeuft && <span className="klein gruen wachsen">{t(`mitschrift.ordnen.${art}_laeuft`)}</span>}
        <button type="button" className="neben klein-knopf" disabled={props.laeuft} onClick={props.schliessen}>
          {t("mitschrift.ordnen.abbrechen")}
        </button>
        <button type="submit" className="haupt klein-knopf" disabled={props.laeuft}>
          {t(`mitschrift.ordnen.${art}`)}
        </button>
      </div>
    </form>
  );
}
