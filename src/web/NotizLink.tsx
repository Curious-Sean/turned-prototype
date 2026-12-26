import { createContext, useContext, useEffect } from "react";
import { createReactInlineContentSpec } from "@blocknote/react";
import type { ZielLink, ZielLinkArt } from "../shared/notiz-links";
import type { LinkZiele } from "../shared/schemas";
import { useT } from "./sprache";

/** Was ein Link über sein Ziel zeigt: der aktuelle Titel der Notiz und die Texte ihrer Überschriften nach Block-ID. */
export interface LinkZiel {
  titel: string;
  ueberschriften?: ReadonlyMap<string, string>;
}

/**
 * Was die Links im Text brauchen (Ticket 100): die Ziele nach ID der Notiz, `null` solange die Liste lädt, und was ein
 * Klick tut. Die Notizansicht stellt beides bereit, so zeigt ein Link immer den aktuellen Titel seines Ziels.
 */
export interface NotizLinks {
  ziele: ReadonlyMap<string, LinkZiel> | null;
  oeffnen: (notizId: string, ueberschriftId: string | null) => void;
  /** Lädt die eigenen Notizen frisch für das Menü nach "[[", älteste zuerst, und nimmt ihre Titel in `ziele` auf. */
  notizenLaden: () => Promise<{ id: string; titel: string }[]>;
  /** Lädt die Überschriften dieser Notiz frisch und nimmt sie in `ziele` auf. Leer, wenn es die Notiz nicht gibt. */
  ueberschriftenLaden: (notizId: string) => Promise<{ id: string; text: string }[]>;
  /** Ticket 101: Lernziele, Mitschriften, PDFs und Markierungen, `null` solange die Liste lädt. */
  andere: LinkZiele | null;
  /** Lädt `andere` frisch für das Menü nach "[[". */
  andereLaden: () => Promise<LinkZiele | null>;
  /** Ticket 101: Ein Klick auf einen Link auf ein Lernziel, eine Mitschrift, eine Dokumentseite oder Markierung. */
  zielOeffnen: (link: ZielLink) => void;
  /** Ticket 99: Notizen im Papierkorb mit ihrem Titel, nach ID. Ein Link darauf zeigt "Im Papierkorb". */
  imPapierkorb: ReadonlyMap<string, string>;
  /** Ticket 99: holt die Notiz aus dem Papierkorb und lädt die Ziele frisch. */
  wiederherstellen: (notizId: string) => Promise<void>;
  /** Ticket 197: holt das Dokument aus dem Papierkorb und lädt `andere` frisch. */
  dokumentWiederherstellen: (dokumentId: string) => Promise<void>;
  /**
   * Ticket 220: holt eine Session, ein Thema, einen Ordner oder ein Diagramm aus dem Papierkorb und lädt `andere`
   * frisch. So kommt eine eingebettete Mitschrift mit ihrer Wurzel zurück.
   */
  andereWiederherstellen: (art: "session" | "thema" | "ordner" | "diagramm", id: string) => Promise<void>;
}

export const NotizLinkKontext = createContext<NotizLinks>({
  ziele: null,
  oeffnen: () => undefined,
  notizenLaden: () => Promise.resolve([]),
  ueberschriftenLaden: () => Promise.resolve([]),
  andere: null,
  andereLaden: () => Promise.resolve(null),
  zielOeffnen: () => undefined,
  imPapierkorb: new Map(),
  wiederherstellen: () => Promise.resolve(),
  dokumentWiederherstellen: () => Promise.resolve(),
  andereWiederherstellen: () => Promise.resolve(),
});

/**
 * Link auf eine eigene Notiz oder eine Überschrift darin (Ticket 100). Der Link nennt nur die ID der Notiz und, bei
 * einer Überschrift, die ID ihres Blocks. Titel und Text der Überschrift liest er beim Zeigen, darum bricht Umbenennen
 * keinen Link. Gesetzt wird er nur von der Person über "[[" (ADR 0003). Ticket 99: Liegt das Ziel im Papierkorb, zeigt
 * der Link "Im Papierkorb" mit "Wiederherstellen".
 */
export const notizLinkInline = createReactInlineContentSpec(
  {
    type: "notizLink",
    propSchema: { notizId: { default: "" }, ueberschriftId: { default: "" } },
    content: "none",
  },
  {
    render: (props) => <LinkImText notizId={props.inlineContent.props.notizId} ueberschriftId={props.inlineContent.props.ueberschriftId} />,
  },
);

function LinkImText(props: { notizId: string; ueberschriftId: string }) {
  const t = useT();
  const { ziele, oeffnen, ueberschriftenLaden, imPapierkorb, wiederherstellen } = useContext(NotizLinkKontext);
  const ziel = ziele?.get(props.notizId);
  const geloescht = ziel === undefined ? imPapierkorb.get(props.notizId) : undefined;
  const fehlen = ziel !== undefined && props.ueberschriftId !== "" && ziel.ueberschriften === undefined;
  useEffect(() => {
    if (fehlen) void ueberschriftenLaden(props.notizId);
  }, [fehlen, ueberschriftenLaden, props.notizId]);
  const titel = ziele === null ? "…" : ziel ? ziel.titel || t("notiz.unbenannt") : t("notiz.link.fehlt");
  const ueberschrift = props.ueberschriftId === "" ? undefined : ziel?.ueberschriften?.get(props.ueberschriftId);
  if (geloescht !== undefined) {
    return (
      <span className="notiz-link im-papierkorb" contentEditable={false}>
        {geloescht || t("notiz.unbenannt")} · {t("link.im_papierkorb")}{" "}
        <button
          type="button"
          className="link"
          onClick={() => {
            void wiederherstellen(props.notizId);
          }}
        >
          {t("papierkorb.wiederherstellen")}
        </button>
      </span>
    );
  }
  return (
    <a
      className="notiz-link"
      href={`#notiz-${props.notizId}`}
      onClick={(e) => {
        e.preventDefault();
        if (ziel) oeffnen(props.notizId, props.ueberschriftId === "" ? null : props.ueberschriftId);
      }}
    >
      {ueberschrift === undefined ? titel : `${titel} > ${ueberschrift}`}
    </a>
  );
}

/**
 * Link auf ein Lernziel, eine Mitschrift, eine Seite eines PDFs oder eine Markierung (Ticket 101). Wie der Link auf eine
 * Notiz nennt er nur die ID des Ziels und bei einer Dokumentseite die Seite, gezählt wie im Viewer; den Text liest er
 * beim Zeigen. Gesetzt wird er nur von der Person über "[[" (ADR 0003).
 */
export const zielLinkInline = createReactInlineContentSpec(
  {
    type: "zielLink",
    propSchema: { art: { default: "lernziel" }, zielId: { default: "" }, seite: { default: 0 } },
    content: "none",
  },
  {
    render: (props) => {
      const { art, zielId, seite } = props.inlineContent.props;
      return <ZielImText link={{ art: art as ZielLinkArt, zielId, seite }} />;
    },
  },
);

function ZielImText(props: { link: ZielLink }) {
  const t = useT();
  const { andere, zielOeffnen } = useContext(NotizLinkKontext);
  const text = andere === null ? "…" : (zielText(andere, props.link, t) ?? t("link.fehlt"));
  const gefunden = andere !== null && zielText(andere, props.link, t) !== undefined;
  const geloescht = andere === null || gefunden ? undefined : imPapierkorb(andere, props.link, t);
  if (geloescht) return <ImPapierkorb text={geloescht.text} dokumentId={geloescht.dokumentId} />;
  return (
    <a
      className="notiz-link"
      href={`#${props.link.art}-${props.link.zielId}`}
      onClick={(e) => {
        e.preventDefault();
        if (gefunden) zielOeffnen(props.link);
      }}
    >
      {text}
    </a>
  );
}

/**
 * Ticket 197: Ein Link auf eine Seite oder Markierung eines PDFs im Papierkorb zeigt seinen Text, "Im Papierkorb" und
 * "Wiederherstellen" wie der Link auf eine Notiz im Papierkorb (Ticket 99). Wiederhergestellt führt er wieder zur Seite.
 */
export function ImPapierkorb(props: { text: string; dokumentId: string }) {
  const t = useT();
  const { dokumentWiederherstellen } = useContext(NotizLinkKontext);
  return (
    <span className="notiz-link im-papierkorb" contentEditable={false}>
      {props.text} · {t("link.im_papierkorb")}{" "}
      <button
        type="button"
        className="link"
        onClick={() => {
          void dokumentWiederherstellen(props.dokumentId);
        }}
      >
        {t("papierkorb.wiederherstellen")}
      </button>
    </span>
  );
}

/** Ticket 197: Text und Dokument eines Links auf eine Seite oder Markierung eines PDFs im Papierkorb, sonst undefiniert. */
export function imPapierkorb(ziele: LinkZiele, link: ZielLink, t: ReturnType<typeof useT>): { text: string; dokumentId: string } | undefined {
  if (link.art !== "dokumentseite" && link.art !== "markierung") return undefined;
  const text = zielText(ziele.papierkorb, link, t);
  if (text === undefined) return undefined;
  const dokumentId = link.art === "dokumentseite" ? link.zielId : (ziele.papierkorb.markierungen.find((m) => m.id === link.zielId)?.dokumentId ?? "");
  return { text, dokumentId };
}

/** Der Text eines Links auf ein Ziel ausser einer Notiz. Undefiniert, wenn die Person das Ziel nicht hat. */
export function zielText(
  ziele: Pick<LinkZiele, "dokumente" | "markierungen"> &
    Partial<Pick<LinkZiele, "lernziele" | "diagramme"> & { mitschriften: Pick<LinkZiele["mitschriften"][number], "id" | "name">[] }>,
  link: ZielLink,
  t: ReturnType<typeof useT>,
): string | undefined {
  switch (link.art) {
    case "lernziel":
      return ziele.lernziele?.find((l) => l.id === link.zielId)?.wortlaut;
    case "mitschrift": {
      const m = ziele.mitschriften?.find((x) => x.id === link.zielId);
      return m && t("link.mitschrift", { name: m.name });
    }
    case "dokumentseite": {
      const d = ziele.dokumente.find((x) => x.id === link.zielId);
      return d && t("link.dokumentseite", { datei: d.dateiname, n: String(link.seite) });
    }
    case "markierung": {
      const m = ziele.markierungen.find((x) => x.id === link.zielId);
      return m && t("link.markierung", { text: kuerzen(m.text), n: String(m.seite) });
    }
    case "diagramm": {
      const d = ziele.diagramme?.find((x) => x.id === link.zielId);
      return d && (d.titel || t("diagramm.unbenannt"));
    }
  }
}

/** Längster Text einer Markierung im Link. Startwert ohne Evidenz. */
const MARKIERUNG_ZEICHEN = 40;

export function kuerzen(text: string): string {
  const eine = text.replace(/\s+/g, " ").trim();
  return eine.length > MARKIERUNG_ZEICHEN ? `${eine.slice(0, MARKIERUNG_ZEICHEN).trimEnd()}…` : eine;
}
