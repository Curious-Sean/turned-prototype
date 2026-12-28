import { alleOriginalseiten } from "../shared/seitenbereich";
import { useCallback, useContext, useRef, useState } from "react";
import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs, defaultStyleSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from "@blocknote/core";
import type { PartialBlock } from "@blocknote/core";
import type { Theme } from "@blocknote/mantine";
import {
  BlockTypeSelect,
  blockTypeSelectItems,
  DragHandleMenu,
  FileCaptionButton,
  FileDeleteButton,
  FilePanelController,
  type FilePanelProps,
  FormattingToolbar,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  RemoveBlockItem,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  useActiveStyles,
  useBlockNoteEditor,
  useComponentsContext,
  useSelectedBlocks,
  UploadTab,
  type BlockTypeSelectItem,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { HERVORHEBEN_FARBEN, hervorhebenGrund, OBSIDIAN_HEX, type HervorhebenFarbe } from "../shared/hervorheben";
import type { Sprache } from "../shared/schemas";
import { uebersetzen, type Schluessel } from "../shared/woerterbuch";
import { SuggestionMenu } from "@blocknote/core/extensions";
import { kopfzeilenIn, type ZielLink } from "../shared/notiz-links";
import type { LinkZiele } from "../shared/schemas";
import { kuerzen, NotizLinkKontext, notizLinkInline, zielLinkInline } from "./NotizLink";
import { skizzeBlock, Skizzenwahl } from "./SkizzeInNotiz";
import { diagrammEinbettungBlock, mitschriftEinbettungBlock, notizEinbettungBlock, seitenEinbettungBlock } from "./NotizEinbettung";
import { ABSCHNITT_SCHLUESSEL, abschnittBlock, diagrammBlock, fachzeichenBlock } from "./MitschriftBloecke";
import { mitschriftLaden, notizBildHochladen } from "./api";
import { de as bnDe, en as bnEn } from "@blocknote/core/locales";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import type { NotizBlock } from "../shared/schemas";
import { inhaltFuerEditor } from "./notiz-inhalt";
import { useSprache, useT } from "./sprache";

/**
 * Editor der eigenen Notiz im Design von turned (Tickets 97 und 112). Das Schema enthält nur, was `out/04-oberflaeche.md`
 * in der Zeile "Eigene Notiz" nennt: Überschriften in 6 Ebenen, auch als Toggle, Listen, Toggle-Listen, Tabellen, Bilder,
 * Trennlinien, eingebettete Skizzen (Ticket 102); im Text fett, kursiv, unterstrichen, durchgestrichen, Textfarbe und Hervorheben, beides in der Palette von
 * Obsidian. Code, Zitat und Blockfarben fehlen im Schema, damit auch Tastenkürzel und Einfügen sie nicht erzeugen.
 * Emoji sind Zeichen im Text und brauchen nichts im Schema. Menüs mit Texten aus dem Wörterbuch von turned; Aussehen
 * über das Theme unten und `stil.css`.
 */
const { paragraph, heading, bulletListItem, numberedListItem, checkListItem, toggleListItem, table, image, divider } =
  defaultBlockSpecs;
const { bold, italic, underline, strike, textColor, backgroundColor } = defaultStyleSpecs;
export const editorSchema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph,
    heading,
    bulletListItem,
    numberedListItem,
    checkListItem,
    toggleListItem,
    table,
    image,
    divider,
    skizze: skizzeBlock(),
    // Ticket 106: eingebettete Notiz, Abschnitt und Seite eines PDFs, eingefügt über "/" oder "![[".
    notizEinbettung: notizEinbettungBlock(),
    seitenEinbettung: seitenEinbettungBlock(),
    // Ticket 220: eingebettete Mitschrift, ganz oder ein Abschnitt, und eingebettetes Diagramm.
    mitschriftEinbettung: mitschriftEinbettungBlock(),
    diagrammEinbettung: diagrammEinbettungBlock(),
    // Ticket 204: die festen Abschnitte und die Diagramme der Mitschrift, die eine Notiz ist. Nicht im Menü "/".
    mitschriftAbschnitt: abschnittBlock(),
    diagramm: diagrammBlock(),
    // Ticket 555: Formel, Strukturformel oder Noten.
    fachzeichen: fachzeichenBlock(),
  },
  // Ticket 100: Links auf eigene Notizen, gesetzt über "[[". Ticket 101: ebenso auf Lernziele, Mitschriften, Seiten und Markierungen.
  inlineContentSpecs: { ...defaultInlineContentSpecs, notizLink: notizLinkInline, zielLink: zielLinkInline },
  styleSpecs: { bold, italic, underline, strike, textColor, backgroundColor },
});
type Editor = typeof editorSchema.BlockNoteEditor;

/** Warum ein Bild nicht hochkam, als Text für die Person. */
function bildFehlerText(code: string | null): Schluessel {
  if (code === "format_unbekannt") return "notiz.bild.fehler.format";
  if (code === "datei_zu_gross") return "notiz.bild.fehler.gross";
  if (code === "svg_unlesbar") return "notiz.bild.fehler.svg";
  return "notiz.bild.fehler";
}

/**
 * Der Editor zum Schreiben, für die eigene Notiz und die Mitschrift. `notizId`: die Notiz, zu der ein eingefügtes Bild
 * gehört. `inhalt`: die Blöcke zu Beginn, undefined für eine leere Notiz.
 */
export function useNotizEditor(notizId: string, inhalt: NotizBlock[] | undefined, bildFehler: (schluessel: Schluessel) => void) {
  const t = useT();
  const { sprache } = useSprache();
  const bnWoerterbuch = sprache === "en" ? bnEn : bnDe;
  // Als Ref, weil BlockNote `uploadFile` nur beim Anlegen des Editors übernimmt.
  const melden = useRef(bildFehler);
  melden.current = bildFehler;
  return useCreateBlockNote({
    schema: editorSchema,
    dictionary: {
      ...bnWoerterbuch,
      placeholders: { ...bnWoerterbuch.placeholders, emptyDocument: t("notiz.platzhalter") },
      suggestion_menu: { ...bnWoerterbuch.suggestion_menu, no_items_title: t("notiz.menue.leer") },
    },
    // BlockNote verlangt mindestens einen Block oder nichts. Die Blöcke stammen aus BlockNote selbst.
    initialContent: inhalt as never,
    uploadFile: async (datei) => {
      const ergebnis = await notizBildHochladen(notizId, datei);
      if (ergebnis.ok) return ergebnis.wert.url;
      melden.current(bildFehlerText(ergebnis.code));
      throw new Error(`Bild nicht hochgeladen: ${String(ergebnis.status)}`);
    },
  });
}

const FARBNAME: Record<HervorhebenFarbe, Schluessel> = {
  red: "notiz.farbe.rot",
  orange: "notiz.farbe.orange",
  yellow: "notiz.farbe.gelb",
  green: "notiz.farbe.gruen",
  blue: "notiz.farbe.blau",
  purple: "notiz.farbe.lila",
};

/** Farben, Schrift und Ecken von turned aus `stil.css` und dem Mockup. Menüs weiss mit Rand wie die kleinen Menüs dort. */
export const notizTheme: Theme = {
  colors: {
    editor: { text: "var(--tinte)", background: "transparent" },
    menu: { text: "var(--tinte)", background: "#fff" },
    // Auch Grund der Symbole im Menü "/": hell wie die Flächen des Mockups, nicht dunkel.
    tooltip: { text: "var(--tinte)", background: "var(--flaeche-tief)" },
    hovered: { text: "var(--tinte)", background: "var(--flaeche-tief)" },
    selected: { text: "var(--gruen)", background: "var(--gruen-flaeche)" },
    disabled: { text: "var(--tinte-aus)", background: "var(--flaeche)" },
    shadow: "rgba(0, 0, 0, .15)",
    border: "var(--linie)",
    sideMenu: "var(--tinte-aus)",
    // `text` ist die Textfarbe, `background` der Grund beim Hervorheben.
    highlights: Object.fromEntries(
      HERVORHEBEN_FARBEN.map((f) => [f, { text: OBSIDIAN_HEX[f], background: hervorhebenGrund(f) }]),
    ),
  },
  borderRadius: 5,
  fontFamily: "var(--schrift)",
};

/**
 * Einträge im Menü "/" in fester Reihenfolge. `key` ist der Schlüssel von BlockNote für das Symbol. Ohne `block` macht
 * der Eintrag, was der Eintrag von BlockNote mit demselben Schlüssel macht: beim Bild die Fläche zum Hochladen öffnen,
 * beim Emoji die Auswahl wie nach ":". Ausnahme ist "skizze": Der Eintrag öffnet die Auswahl der Skizzen (Ticket 102).
 * "einbetten" öffnet die Liste wie nach "![[" (Ticket 106).
 */
interface Eintrag {
  key: string;
  gruppe: Schluessel;
  titel: Schluessel;
  ebene?: number;
  block?: PartialBlock<typeof editorSchema.blockSchema, typeof editorSchema.inlineContentSchema, typeof editorSchema.styleSchema>;
}
const EBENEN = [1, 2, 3, 4, 5, 6] as const;
const EINTRAEGE: Eintrag[] = [
  { key: "paragraph", gruppe: "notiz.menue.gruppe.text", titel: "notiz.menue.text", block: { type: "paragraph" } },
  ...EBENEN.map(
    (ebene): Eintrag => ({
      key: ebene === 1 ? "heading" : `heading_${String(ebene)}`,
      gruppe: "notiz.menue.gruppe.ueberschriften",
      titel: "notiz.menue.ueberschrift",
      ebene,
      block: { type: "heading", props: { level: ebene } },
    }),
  ),
  { key: "bullet_list", gruppe: "notiz.menue.gruppe.listen", titel: "notiz.menue.aufzaehlung", block: { type: "bulletListItem" } },
  { key: "numbered_list", gruppe: "notiz.menue.gruppe.listen", titel: "notiz.menue.nummeriert", block: { type: "numberedListItem" } },
  { key: "check_list", gruppe: "notiz.menue.gruppe.listen", titel: "notiz.menue.checkliste", block: { type: "checkListItem" } },
  { key: "toggle_list", gruppe: "notiz.menue.gruppe.toggles", titel: "notiz.menue.toggle_liste", block: { type: "toggleListItem" } },
  ...([1, 2, 3] as const).map(
    (ebene): Eintrag => ({
      key: ebene === 1 ? "toggle_heading" : `toggle_heading_${String(ebene)}`,
      gruppe: "notiz.menue.gruppe.toggles",
      titel: "notiz.menue.toggle_ueberschrift",
      ebene,
      block: { type: "heading", props: { level: ebene, isToggleable: true } },
    }),
  ),
  {
    key: "table",
    gruppe: "notiz.menue.gruppe.tabellen",
    titel: "notiz.menue.tabelle",
    block: { type: "table", content: { type: "tableContent", rows: [{ cells: ["", "", ""] }, { cells: ["", "", ""] }] } },
  },
  { key: "image", gruppe: "notiz.menue.gruppe.weitere", titel: "notiz.menue.bild" },
  { key: "skizze", gruppe: "notiz.menue.gruppe.weitere", titel: "notiz.menue.skizze" },
  { key: "einbetten", gruppe: "notiz.menue.gruppe.weitere", titel: "notiz.menue.einbetten" },
  { key: "divider", gruppe: "notiz.menue.gruppe.weitere", titel: "notiz.menue.trennlinie", block: { type: "divider" } },
  { key: "emoji", gruppe: "notiz.menue.gruppe.weitere", titel: "notiz.menue.emoji" },
];

/**
 * Menü "/": Titel und Gruppe in der Sprache der Oberfläche, der Titel der anderen Sprache als Suchwort, damit "Table"
 * auch auf Deutsch die Tabelle findet. Symbole und Tastenkürzel von BlockNote.
 */
function menueEintraege(editor: Editor, sprache: Sprache, skizzeWaehlen: () => void): DefaultReactSuggestionItem[] {
  const andere: Sprache = sprache === "de" ? "en" : "de";
  const standard = new Map(
    getDefaultReactSlashMenuItems(editor).map((e) => [(e as DefaultReactSuggestionItem & { key: string }).key, e]),
  );
  return EINTRAEGE.map((e) => {
    const werte = e.ebene === undefined ? undefined : { ebene: String(e.ebene) };
    return {
      title: uebersetzen(sprache, e.titel, werte),
      aliases: [uebersetzen(andere, e.titel, werte), ...(e.ebene !== undefined && e.block?.type === "heading" ? [`h${String(e.ebene)}`] : [])],
      group: uebersetzen(sprache, e.gruppe),
      icon: e.key === "skizze" ? <Stiftsymbol /> : e.key === "einbetten" ? <Einbettsymbol /> : standard.get(e.key)?.icon,
      badge: standard.get(e.key)?.badge,
      onItemClick: () => {
        if (e.block) insertOrUpdateBlockForSlashMenu(editor, e.block);
        else if (e.key === "skizze") skizzeWaehlen();
        else if (e.key === "einbetten") editor.getExtension(SuggestionMenu)?.openSuggestionMenu("![[", { deleteTriggerCharacter: true, ignoreQueryLength: true });
        else standard.get(e.key)?.onItemClick();
      },
    };
  });
}

/** Symbol des Eintrags "Skizze": ein Stift wie "draw" im Mockup, in Grösse und Farbe der Symbole von BlockNote. */
function Stiftsymbol() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
    </svg>
  );
}

/** Symbol des Eintrags "Einbetten": ein Rahmen mit Zeilen darin, in Grösse und Farbe der Symbole von BlockNote. */
function Einbettsymbol() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 9h10M7 13h10M7 17h6" />
    </svg>
  );
}

/**
 * Ticket 106: Blöcke einer anderen Notiz nur lesend, im Schema und Aussehen des Editors, für eine Einbettung. Ohne
 * Menüs; Links und Einbettungen darin sehen den Kontext der Notizansicht.
 */
export function NotizLesen(props: { bloecke: NotizBlock[] }) {
  const editor = useCreateBlockNote({
    schema: editorSchema,
    initialContent: props.bloecke.length > 0 ? (inhaltFuerEditor(props.bloecke) as never) : undefined,
  });
  return (
    <BlockNoteView
      editor={editor}
      editable={false}
      theme={notizTheme}
      formattingToolbar={false}
      sideMenu={false}
      slashMenu={false}
      filePanel={false}
    />
  );
}

/** Auswahl der Blockart in der Formatleiste: dieselben Blöcke und Namen wie im Menü "/", Symbole von BlockNote. */
function blockarten(editor: Editor, sprache: Sprache): BlockTypeSelectItem[] {
  return blockTypeSelectItems(editor).flatMap((b): BlockTypeSelectItem[] => {
    const toggle = (props: Record<string, unknown> | undefined) => props?.isToggleable === true;
    const eintrag = EINTRAEGE.find(
      (e) =>
        e.block !== undefined &&
        e.block.type === b.type &&
        (b.type !== "heading" || (e.ebene === b.props?.level && toggle(e.block.props) === toggle(b.props))),
    );
    if (!eintrag) return [];
    const werte = eintrag.ebene === undefined ? undefined : { ebene: String(eintrag.ebene) };
    return [{ ...b, name: uebersetzen(sprache, eintrag.titel, werte) }];
  });
}

function Formatleiste() {
  const editor = useBlockNoteEditor(editorSchema);
  const Components = useComponentsContext();
  const stile = useActiveStyles(editor);
  const t = useT();
  const { sprache } = useSprache();
  const ausgewaehlt = useSelectedBlocks(editor);
  if (!Components) return null;
  // Bei einem Bild gibt es keinen Text zum Auszeichnen, nur Beschriftung und Löschen, mit Texten von BlockNote.
  // Eine Skizze bearbeitet die Person per Klick auf das Bild, die Leiste hat dafür nichts.
  if (ausgewaehlt.length === 1 && ausgewaehlt[0]?.type === "skizze") return null;
  // Ticket 106: Eingebettetes bearbeitet die Person an seinem Ursprung.
  if (ausgewaehlt.length === 1 && String(ausgewaehlt[0]?.type).endsWith("Einbettung")) return null;
  if (ausgewaehlt.length === 1 && ausgewaehlt[0]?.type === "image") {
    return (
      <FormattingToolbar>
        <FileCaptionButton />
        <FileDeleteButton />
      </FormattingToolbar>
    );
  }
  const Knopf = Components.FormattingToolbar.Button;
  const auszeichnung = (stil: "bold" | "italic" | "underline" | "strike", name: Schluessel, zeichen: string) => (
    <Knopf
      key={stil}
      className={`notiz-format ${stil}`}
      label={t(name)}
      mainTooltip={t(name)}
      isSelected={stile[stil] === true}
      onClick={() => {
        editor.focus();
        editor.toggleStyles({ [stil]: true });
      }}
      icon={<span aria-hidden="true">{zeichen}</span>}
    />
  );
  return (
    <FormattingToolbar>
      <BlockTypeSelect items={blockarten(editor, sprache)} />
      {auszeichnung("bold", "notiz.format.fett", "F")}
      {auszeichnung("italic", "notiz.format.kursiv", "K")}
      {auszeichnung("underline", "notiz.format.unterstrichen", "U")}
      {auszeichnung("strike", "notiz.format.durchgestrichen", "S")}
      {HERVORHEBEN_FARBEN.map((farbe) => {
        const name = t("notiz.textfarbe", { farbe: t(FARBNAME[farbe]) });
        const aktiv = stile.textColor === farbe;
        return (
          <Knopf
            key={`text-${farbe}`}
            className="notiz-textfarbe"
            label={name}
            mainTooltip={name}
            isSelected={aktiv}
            onClick={() => {
              editor.focus();
              // Ein Klick auf die aktive Farbe nimmt die Textfarbe weg.
              if (aktiv) editor.removeStyles({ textColor: farbe });
              else editor.addStyles({ textColor: farbe });
            }}
            icon={<span aria-hidden="true" style={{ color: OBSIDIAN_HEX[farbe] }}>{t("notiz.textfarbe.zeichen")}</span>}
          />
        );
      })}
      {HERVORHEBEN_FARBEN.map((farbe) => {
        const name = t("notiz.hervorheben", { farbe: t(FARBNAME[farbe]) });
        const aktiv = stile.backgroundColor === farbe;
        return (
          <Knopf
            key={farbe}
            className="notiz-hervorheben"
            label={name}
            mainTooltip={name}
            isSelected={aktiv}
            onClick={() => {
              editor.focus();
              // Ein Klick auf die aktive Farbe hebt das Hervorheben auf.
              if (aktiv) editor.removeStyles({ backgroundColor: farbe });
              else editor.addStyles({ backgroundColor: farbe });
            }}
            icon={<span className="hervorheben-punkt" style={{ backgroundColor: hervorhebenGrund(farbe), borderColor: OBSIDIAN_HEX[farbe] }} />}
          />
        );
      })}
    </FormattingToolbar>
  );
}

/** Menü am Griff links neben dem Block: nur Löschen. Blockfarben bietet turned nicht an. */
function Griffmenue() {
  const t = useT();
  return (
    <DragHandleMenu>
      <RemoveBlockItem>{t("notiz.block_loeschen")}</RemoveBlockItem>
    </DragHandleMenu>
  );
}

/**
 * Fläche zum Einfügen eines Bildes: nur Hochladen, ohne den Reiter von BlockNote für eine Adresse im Netz. So liegt jedes
 * Bild der Notiz bei turned und der Browser lädt beim Öffnen nichts von fremden Servern.
 */
function Bildflaeche(props: FilePanelProps) {
  const Components = useComponentsContext();
  const t = useT();
  const [laedt, setLaedt] = useState(false);
  if (!Components) return null;
  const name = t("notiz.bild.hochladen");
  return (
    <Components.FilePanel.Root
      className="bn-panel"
      tabs={[{ name, tabPanel: <UploadTab blockId={props.blockId} setLoading={setLaedt} /> }]}
      openTab={name}
      setOpenTab={() => undefined}
      defaultOpenTab={name}
      loading={laedt}
    />
  );
}

/**
 * Menüs des Editors. In `BlockNoteView` gehören dazu `formattingToolbar`, `sideMenu`, `slashMenu` und `filePanel` auf
 * false. Die Auswahl der Emoji nach ":" ist die von BlockNote, mit Daten aus dem Paket statt aus dem Netz.
 */
export function NotizMenues() {
  const editor = useBlockNoteEditor(editorSchema);
  const { sprache } = useSprache();
  const t = useT();
  const links = useContext(NotizLinkKontext);
  // Ticket 102: der Block, in dem "/" und "Skizze" gewählt wurde. null: Die Auswahl der Skizzen ist zu.
  const [skizzeBei, setSkizzeBei] = useState<string | null>(null);

  /** Ticket 100: setzt den Link an die Stelle, an der "[[" und die Suche standen. Ein Leerzeichen trennt ihn vom Weiterschreiben. */
  function linkEinfuegen(notizId: string, ueberschriftId: string) {
    editor.insertInlineContent([{ type: "notizLink", props: { notizId, ueberschriftId } }, " "]);
  }

  /** Ticket 101: setzt einen Link auf ein Lernziel, eine Mitschrift, eine Dokumentseite oder Markierung. */
  function zielEinfuegen(link: ZielLink) {
    editor.insertInlineContent([{ type: "zielLink", props: { ...link } }, " "]);
  }

  /**
   * Ticket 101: die Seiten eines PDFs, gezählt wie im Viewer, und seine Markierungen, jede Art in ihrer Gruppe. Ticket 106:
   * Beim Einbetten nur die Seiten, eine Seite kommt als Bild in die Notiz.
   */
  function seitenEintraege(pdf: LinkZiele["dokumente"][number], andere: LinkZiele, einbettend: boolean): DefaultReactSuggestionItem[] {
    const seiten = alleOriginalseiten(pdf).map(
      (seite): DefaultReactSuggestionItem => ({
        title: t("link.seite", { n: String(seite) }),
        group: t("link.gruppe.seiten"),
        onItemClick: () => {
          if (einbettend) einbetten({ type: "seitenEinbettung", props: { dokumentId: pdf.id, seite } });
          else zielEinfuegen({ art: "dokumentseite", zielId: pdf.id, seite });
        },
      }),
    );
    if (einbettend) return seiten;
    const markierungen = andere.markierungen
      .filter((m) => m.dokumentId === pdf.id)
      .map(
        (m): DefaultReactSuggestionItem => ({
          title: kuerzen(m.text),
          subtext: t("markierung.seite", { n: String(m.seite) }),
          group: t("link.gruppe.markierungen"),
          onItemClick: () => {
            zielEinfuegen({ art: "markierung", zielId: m.id, seite: 0 });
          },
        }),
      );
    return [...seiten, ...markierungen];
  }

  function skizzeEinfuegen(skizzeId: string) {
    const ziel = skizzeBei === null ? undefined : editor.getBlock(skizzeBei);
    setSkizzeBei(null);
    blockEinfuegen(ziel, { type: "skizze" as const, props: { skizzeId } });
  }

  /** Wie die übrigen Einträge im Menü "/": Ein leerer Absatz wird der neue Block, sonst kommt er dahinter. */
  function blockEinfuegen(ziel: ReturnType<typeof editor.getBlock>, neu: Parameters<typeof editor.updateBlock>[1]) {
    if (ziel?.type === "paragraph" && Array.isArray(ziel.content) && ziel.content.length === 0) editor.updateBlock(ziel, neu);
    else {
      const danach = ziel ?? editor.document.at(-1);
      if (danach) editor.insertBlocks([neu], danach, "after");
    }
  }

  /**
   * Ticket 106: bettet die Notiz, einen Abschnitt oder eine Seite eines PDFs im Block ein, in dem "![[" stand. Ticket
   * 220: ebenso eine Mitschrift, einen Abschnitt daraus oder ein Diagramm.
   */
  function einbetten(
    neu:
      | { type: "notizEinbettung"; props: { notizId: string; ueberschriftId: string } }
      | { type: "seitenEinbettung"; props: { dokumentId: string; seite: number } }
      | { type: "mitschriftEinbettung"; props: { mitschriftId: string; ueberschriftId: string } }
      | { type: "diagrammEinbettung"; props: { diagrammId: string } },
  ) {
    blockEinfuegen(editor.getTextCursorPosition().block, neu);
  }

  /**
   * Ticket 220: die drei festen Abschnitte der Mitschrift in der Sprache der Oberfläche und ihre Überschriften, in der
   * Reihenfolge des Textes. Die Wahl bettet den Abschnitt ab dort ein.
   */
  async function mitschriftAbschnitte(m: LinkZiele["mitschriften"][number]): Promise<DefaultReactSuggestionItem[]> {
    const ergebnis = await mitschriftLaden(m.sessionId);
    if (!ergebnis.ok) return [];
    return kopfzeilenIn(ergebnis.wert.inhalt).map(
      (k): DefaultReactSuggestionItem => ({
        title: k.abschnitt === null ? k.text : t(ABSCHNITT_SCHLUESSEL[k.abschnitt]),
        onItemClick: () => {
          einbetten({ type: "mitschriftEinbettung", props: { mitschriftId: m.id, ueberschriftId: k.id } });
        },
      }),
    );
  }

  /**
   * Die Einträge nach "[[". Als gleich bleibende Funktion: BlockNote lädt die Einträge neu, sobald sich `getItems`
   * ändert, und das Laden ändert den Kontext der Links. Mit einer neuen Funktion je Darstellung liefe das im Kreis.
   * Ticket 106: Nach "![[" (`einbettend`) dieselbe Liste ohne Lernziele, Mitschriften und Markierungen; die Wahl bettet
   * die Notiz, den Abschnitt ab der Überschrift oder die Seite ein.
   */
  const linkEintraege = useRef<(suche: string, einbettend: boolean) => Promise<DefaultReactSuggestionItem[]>>(() => Promise.resolve([]));
  linkEintraege.current = async (suche: string, einbettend: boolean): Promise<DefaultReactSuggestionItem[]> => {
    const [notizen, andere] = await Promise.all([links.notizenLaden(), links.andereLaden()]);
    const pdfs = andere?.dokumente ?? [];
    const raute = suche.indexOf("#");
    if (raute >= 0) {
      // "[[Titel#": die Überschriften dieser Notiz, "[[Datei.pdf#" die Seiten und Markierungen des PDFs.
      const name = suche.slice(0, raute).trim().toLocaleLowerCase();
      const rest = suche.slice(raute + 1);
      const genau = (text: string) => text.trim().toLocaleLowerCase() === name;
      const enthaelt = (text: string) => text.toLocaleLowerCase().includes(name);
      const notiz = notizen.find((n) => genau(n.titel));
      const pdf = pdfs.find((d) => genau(d.dateiname));
      if (!notiz && pdf && andere) return filterSuggestionItems(seitenEintraege(pdf, andere, einbettend), rest);
      // Ticket 220: "![[Session#" die festen Abschnitte und Überschriften der Mitschrift.
      const mitschriften = einbettend ? (andere?.mitschriften ?? []) : [];
      const mitschrift = mitschriften.find((m) => genau(m.name));
      if (!notiz && mitschrift) return filterSuggestionItems(await mitschriftAbschnitte(mitschrift), rest);
      const ziel = notiz ?? notizen.find((n) => enthaelt(n.titel));
      if (!ziel) {
        const teil = pdfs.find((d) => enthaelt(d.dateiname));
        if (teil && andere) return filterSuggestionItems(seitenEintraege(teil, andere, einbettend), rest);
        const teilMitschrift = mitschriften.find((m) => enthaelt(m.name));
        return teilMitschrift ? filterSuggestionItems(await mitschriftAbschnitte(teilMitschrift), rest) : [];
      }
      const ueberschriften = await links.ueberschriftenLaden(ziel.id);
      const eintraege = ueberschriften.map(
        (u): DefaultReactSuggestionItem => ({
          title: u.text,
          onItemClick: () => {
            if (einbettend) einbetten({ type: "notizEinbettung", props: { notizId: ziel.id, ueberschriftId: u.id } });
            else linkEinfuegen(ziel.id, u.id);
          },
        }),
      );
      return filterSuggestionItems(eintraege, rest);
    }
    const eintraege: DefaultReactSuggestionItem[] = [
      ...notizen.map(
        (n): DefaultReactSuggestionItem => ({
          title: n.titel || t("notiz.unbenannt"),
          group: t("link.gruppe.notizen"),
          onItemClick: () => {
            if (einbettend) einbetten({ type: "notizEinbettung", props: { notizId: n.id, ueberschriftId: "" } });
            else linkEinfuegen(n.id, "");
          },
        }),
      ),
      ...(einbettend ? [] : andere?.lernziele ?? []).map(
        (l): DefaultReactSuggestionItem => ({
          title: l.wortlaut,
          subtext: l.thema ?? t("lernziel.ohne_thema"),
          group: t("link.gruppe.lernziele"),
          onItemClick: () => {
            zielEinfuegen({ art: "lernziel", zielId: l.id, seite: 0 });
          },
        }),
      ),
      ...(andere?.mitschriften ?? []).map(
        (m): DefaultReactSuggestionItem => ({
          title: m.name,
          group: t("link.gruppe.mitschriften"),
          onItemClick: () => {
            if (einbettend) einbetten({ type: "mitschriftEinbettung", props: { mitschriftId: m.id, ueberschriftId: "" } });
            else zielEinfuegen({ art: "mitschrift", zielId: m.id, seite: 0 });
          },
        }),
      ),
      // Ticket 220: Gespeicherte Diagramme gibt es nur zum Einbetten.
      ...(einbettend ? (andere?.diagramme ?? []) : []).map(
        (d): DefaultReactSuggestionItem => ({
          title: d.titel || t("diagramm.unbenannt"),
          group: t("link.gruppe.diagramme"),
          onItemClick: () => {
            einbetten({ type: "diagrammEinbettung", props: { diagrammId: d.id } });
          },
        }),
      ),
      ...pdfs.map(
        (d): DefaultReactSuggestionItem => ({
          title: d.dateiname,
          group: t("link.gruppe.dokumente"),
          onItemClick: () => {
            // Das Menü öffnet sich neu mit "[[Datei.pdf#", wie wenn die Person es getippt hätte.
            editor.getExtension(SuggestionMenu)?.openSuggestionMenu(einbettend ? "![[" : "[[", { deleteTriggerCharacter: true });
            editor.insertInlineContent(`${d.dateiname}#`);
          },
        }),
      ),
    ];
    return filterSuggestionItems(eintraege, suche);
  };
  const linkEintraegeStabil = useCallback((suche: string) => linkEintraege.current(suche, false), []);
  const einbettEintraegeStabil = useCallback((suche: string) => linkEintraege.current(suche, true), []);

  return (
    <>
      {skizzeBei !== null && (
        <Skizzenwahl
          gewaehlt={skizzeEinfuegen}
          abbrechen={() => {
            setSkizzeBei(null);
          }}
        />
      )}
      <FormattingToolbarController formattingToolbar={Formatleiste} />
      <SideMenuController sideMenu={(props) => <SideMenu {...props} dragHandleMenu={Griffmenue} />} />
      <FilePanelController filePanel={Bildflaeche} />
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={(suche) =>
          Promise.resolve(
            filterSuggestionItems(
              menueEintraege(editor, sprache, () => {
                setSkizzeBei(editor.getTextCursorPosition().block.id);
              }),
              suche,
            ),
          )
        }
      />
      {/*
        Ticket 100: "[[" öffnet die Liste der eigenen Notizen, Tippen filtert nach dem Titel. Ticket 101: dazu Lernziele,
        Mitschriften und PDFs, jede Art in ihrer Gruppe. Ein PDF öffnet "[[Datei.pdf#" mit seinen Seiten und Markierungen.
      */}
      <SuggestionMenuController triggerCharacter="[[" getItems={linkEintraegeStabil} />
      {/* Ticket 106: "![[" bettet eine Notiz, einen Abschnitt ab einer Überschrift oder eine Seite eines PDFs ein. */}
      <SuggestionMenuController triggerCharacter="![[" getItems={einbettEintraegeStabil} />
    </>
  );
}
