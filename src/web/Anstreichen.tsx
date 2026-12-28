import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { MitschriftWeg, Zitat, ZitatQuelle } from "../shared/schemas";
import { useT } from "./sprache";
import { Icon } from "./Icon";
import { useEscape } from "./escape";

// Ticket 263: Wer in einer Session Text anstreicht, bekommt eine Leiste mit "Zitieren" und "In die Mitschrift"
// (03-lernablauf.md, "Text anstreichen"). Aussehen wie der Prototyp work/stufe-1/prototyp-zitieren, Fassung 1A und 2B.

export type Zitatziel = "hauptchat" | "nebenfrage";

/** Woher der Text für die Mitschrift stammt: aus einer Antwort von Turny oder aus einer anderen Quelle. */
export type Herkunft = { nachrichtId: string } | { quelle: ZitatQuelle };

/** Was die Session mit angestrichenem Text tun kann. Ausserhalb einer Session fehlt der Kontext, dann fehlt die Leiste. */
export interface Anstreichaktionen {
  /** Welches Eingabefeld es gerade gibt. Ohne Feld ist das Ziel gesperrt. */
  ziele: Record<Zitatziel, boolean>;
  /** Ticket 554: Das zweite Ziel ist das Feld im grauen Block statt das der Nebenfrage. */
  imBlock?: boolean;
  zitieren: (ziel: Zitatziel, zitat: Zitat) => void;
  /** Meldet, ob der Text in der Mitschrift steht. Danach zeigt die Session die Mitschrift. null: noch nicht geladen. */
  inMitschrift: ((weg: MitschriftWeg, text: string, herkunft: Herkunft) => Promise<boolean>) | null;
  /** Ticket 201: öffnet "Neu ordnen" mit dem Text, den die Person in der Mitschrift angestrichen hat. null: gesperrt. */
  neuOrdnen: (() => void) | null;
}

export const AnstreichKontext = createContext<Anstreichaktionen | null>(null);

/** Der Name des Dokuments, in dem die Person gerade anstreicht, für die Quelle eines Zitats aus dem PDF. */
export const DokumentnameKontext = createContext<string | null>(null);

/**
 * Die Aktionen der Leiste, je Icon und Wort. "Zitieren" klappt zu den zwei Zielen auf, "In die Mitschrift" zu den
 * zwei Wegen. In der Mitschrift kommt "Neu ordnen" dazu (Ticket 201). `davor`: steht über den zwei Knöpfen, solange nichts aufgeklappt ist, etwa die Farben im PDF.
 * `fertig`: schliesst die Leiste.
 */
export function Anstreichknoepfe(props: {
  text: string;
  quelle: ZitatQuelle;
  nachrichtId?: string;
  davor?: ReactNode;
  fertig: () => void;
}) {
  const t = useT();
  const aktionen = useContext(AnstreichKontext);
  const [stand, setStand] = useState<"start" | "ziele" | "wege" | "laeuft" | "fehler">("start");
  if (!aktionen) return <>{props.davor}</>;
  const { ziele, zitieren, inMitschrift, neuOrdnen, imBlock } = aktionen;
  const knopf = "neben klein-knopf";

  if (stand === "ziele") {
    return (
      <>
        <span className="klein leise">{t("zitat.zitieren_in")}</span>
        <div className="markierungsmenue-zeile">
          {(["hauptchat", "nebenfrage"] as const).map((ziel) => (
            <button
              key={ziel}
              type="button"
              className={knopf}
              disabled={!ziele[ziel]}
              title={ziele[ziel] ? undefined : t("zitat.ziel_fehlt")}
              onClick={() => {
                zitieren(ziel, { text: props.text, quelle: props.quelle });
                props.fertig();
              }}
            >
              <Icon name={ziel === "hauptchat" ? "chat_bubble" : "contact_support"} groesse={16} /> {t(`zitat.ziel.${imBlock && ziel === "nebenfrage" ? "block" : ziel}`)}
            </button>
          ))}
        </div>
      </>
    );
  }
  if (stand === "wege" || stand === "fehler") {
    return (
      <>
        <span className="klein leise">{t("mitschrift.hinein")}</span>
        <div className="anstreich-wege">
          {(["woertlich", "umformuliert"] as const).map((weg) => (
            <Wegzeile
              key={weg}
              weg={weg}
              waehlen={() => {
                if (!inMitschrift) return;
                setStand("laeuft");
                const herkunft = props.nachrichtId === undefined ? { quelle: props.quelle } : { nachrichtId: props.nachrichtId };
                void inMitschrift(weg, props.text, herkunft).then((ok) => {
                  if (ok) props.fertig();
                  else setStand("fehler");
                });
              }}
            />
          ))}
        </div>
        {stand === "fehler" && <span className="klein fehler">{t("mitschrift.fehler")}</span>}
      </>
    );
  }
  if (stand === "laeuft") return <span className="klein gruen">{t("mitschrift.schreibt")}</span>;
  return (
    <>
      {props.davor}
      <div className={props.davor ? "markierungsmenue-zeile trenner" : "markierungsmenue-zeile"}>
        <button
          type="button"
          className={knopf}
          aria-expanded={false}
          onClick={() => {
            setStand("ziele");
          }}
        >
          <Icon name="format_quote" groesse={16} /> {t("zitat.zitieren")}
        </button>
        <button
          type="button"
          className={knopf}
          aria-expanded={false}
          disabled={!inMitschrift}
          onClick={() => {
            setStand("wege");
          }}
        >
          <Icon name="edit_note" groesse={16} /> {t("mitschrift.hinein")}
        </button>
        {props.quelle.art === "mitschrift" && (
          <button
            type="button"
            className={knopf}
            disabled={!neuOrdnen}
            title={neuOrdnen ? undefined : t("mitschrift.ordnen.gesperrt")}
            onClick={() => {
              neuOrdnen?.();
              props.fertig();
            }}
          >
            <Icon name="autorenew" groesse={16} /> {t("mitschrift.ordnen")}
          </button>
        )}
      </div>
    </>
  );
}

function Wegzeile(props: { weg: MitschriftWeg; waehlen: () => void }) {
  const t = useT();
  return (
    <>
      <button type="button" className="neben klein-knopf" onClick={props.waehlen}>
        <Icon name={props.weg === "woertlich" ? "edit_note" : "autorenew"} groesse={16} /> {t(`mitschrift.weg.${props.weg}`)}
      </button>
      <p className="weg-hilfe">{t(`mitschrift.weg.${props.weg}_hilfe`)}</p>
    </>
  );
}

/** Text von Turny in einer gespeicherten Antwort. Die laufende Antwort hat noch keine Nachricht und zählt nicht. */
const TURNY_TEXT = ".schritt-turny, .hinweiskarte, .widerspruch";

/** Die Antwort von Turny, in deren Text das Element liegt. Vor jeder Nachricht steht im Gespräch ein Anker `nachricht-<id>`. */
function nachrichtIdVon(element: Element): string | null {
  const text = element.closest(TURNY_TEXT);
  if (!text || text.closest("[aria-live]")) return null;
  for (let e = text.previousElementSibling; e; e = e.previousElementSibling) {
    if (e.id.startsWith("nachricht-")) return e.id.slice("nachricht-".length);
  }
  return null;
}

interface Auswahl {
  text: string;
  quelle: ZitatQuelle;
  nachrichtId?: string;
  /** Der Rand der Auswahl im Fenster. Die Leiste steht darunter, fehlt dort der Platz, darüber. */
  links: number;
  oben: number;
  unten: number;
}

/**
 * Liest die Auswahl im Fenster. Sie zählt, wenn sie in einer Antwort von Turny beginnt oder in einem Element mit
 * `data-anstreichbar`: einer eigenen Nachricht, einer Zeile der Nebenfrage, einer Notiz oder der Mitschrift. Das PDF hat
 * seine eigene Leiste (`Markierungsmenue`), weil Lector die Auswahl dort selbst liest.
 */
function auswahlLesen(): Auswahl | null {
  const bereich = document.getSelection();
  if (!bereich || bereich.rangeCount === 0 || bereich.isCollapsed) return null;
  const stueck = bereich.getRangeAt(0);
  const start = stueck.startContainer instanceof Element ? stueck.startContainer : stueck.startContainer.parentElement;
  if (!start) return null;
  // Ticket 201: Solange "Neu ordnen" offen ist, wählt das Anstreichen dort.
  if (start.closest(".mitschrift-waehlt")) return null;
  const ort = stueck.getBoundingClientRect();
  const rand = { links: ort.left, oben: ort.top, unten: ort.bottom };
  const wurzel = start.closest<HTMLElement>("[data-anstreichbar]");
  if (wurzel) {
    // Reicht die Auswahl über das Element hinaus, etwa nach einem Dreifachklick, zählt nur der Teil darin.
    const innen = stueck.cloneRange();
    if (!wurzel.contains(stueck.endContainer)) innen.setEndAfter(wurzel);
    const text = innen.toString().trim();
    const art = wurzel.dataset.anstreichbar;
    if (text === "" || (art !== "du" && art !== "turny" && art !== "notiz" && art !== "mitschrift")) return null;
    const name = wurzel.dataset.name;
    return { text, quelle: { art, ...(name ? { name } : {}) }, ...rand };
  }
  const nachrichtId = nachrichtIdVon(start);
  const text = bereich.toString().trim();
  // Eine einzige Antwort: Die Auswahl beginnt in Turnys Text und reicht nicht über den Anker der nächsten Nachricht.
  // Ihr Ende darf hinter dem Text liegen, dort setzt es der Browser bei einem Dreifachklick hin.
  if (nachrichtId === null || text === "" || [...document.querySelectorAll('[id^="nachricht-"]')].some((anker) => stueck.intersectsNode(anker))) return null;
  return { text, quelle: { art: "turny" }, nachrichtId, ...rand };
}

/**
 * Die Leiste nach dem Anstreichen, für alles ausser dem PDF. Sie steht unter der Auswahl, damit sie den angestrichenen
 * Text nicht verdeckt.
 */
export function Anstreichleiste() {
  const t = useT();
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  /** Zählt jede neue Auswahl, damit die Knöpfe wieder zugeklappt beginnen. */
  const [nr, setNr] = useState(0);
  const leiste = useRef<HTMLDivElement>(null);
  const [ort, setOrt] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    /** Am Telefon wählt die Person mit den Griffen des Systems, ohne dass die Seite ein Loslassen erfährt. */
    let beruehrt = false;
    let uhr: number | undefined;
    const zeigen = () => {
      const neu = auswahlLesen();
      if (!neu) return;
      setAuswahl(neu);
      setNr((n) => n + 1);
    };
    const gewaehlt = () => {
      if (!beruehrt) return;
      window.clearTimeout(uhr);
      uhr = window.setTimeout(zeigen, 400);
    };
    const inLeiste = (e: Event) => e.target instanceof Element && e.target.closest(".markierungsmenue") !== null;
    const runter = (e: PointerEvent) => {
      beruehrt = e.pointerType === "touch";
      if (!inLeiste(e)) setAuswahl(null);
    };
    const hoch = (e: PointerEvent) => {
      if (beruehrt || inLeiste(e)) return;
      // Der Browser setzt die Auswahl erst nach dem Loslassen fertig.
      requestAnimationFrame(zeigen);
    };
    document.addEventListener("pointerdown", runter, true);
    document.addEventListener("pointerup", hoch, true);
    document.addEventListener("selectionchange", gewaehlt);
    return () => {
      window.clearTimeout(uhr);
      document.removeEventListener("selectionchange", gewaehlt);
      document.removeEventListener("pointerdown", runter, true);
      document.removeEventListener("pointerup", hoch, true);
    };
  }, []);

  useEscape(auswahl !== null, () => {
    setAuswahl(null);
  });

  // Die Leiste wächst beim Aufklappen. Nach jedem Zeichnen: unter der Auswahl, ohne über den Rand des Fensters zu ragen.
  useLayoutEffect(() => {
    const el = leiste.current;
    if (!auswahl || !el) return;
    const { offsetWidth: breite, offsetHeight: hoehe } = el;
    const left = Math.max(8, Math.min(auswahl.links, window.innerWidth - breite - 8));
    const passtUnten = auswahl.unten + 8 + hoehe <= window.innerHeight - 8;
    const top = passtUnten || auswahl.oben - 8 - hoehe < 8 ? auswahl.unten + 8 : auswahl.oben - 8 - hoehe;
    setOrt((alt) => (alt?.left === left && alt.top === top ? alt : { left, top }));
  });

  if (!auswahl) return null;
  const schliessen = () => {
    setAuswahl(null);
  };
  return (
    <div
      ref={leiste}
      className="markierungsmenue anstreichleiste"
      role="toolbar"
      aria-label={t("zitat.leiste")}
      style={ort ? { left: `${String(ort.left)}px`, top: `${String(ort.top)}px` } : { left: `${String(auswahl.links)}px`, top: `${String(auswahl.unten + 8)}px`, visibility: "hidden" }}
      // Ein Klick in der Leiste lässt die Auswahl im Text stehen.
      onPointerDown={(e) => {
        e.preventDefault();
      }}
    >
      <Anstreichknoepfe
        key={nr}
        text={auswahl.text}
        quelle={auswahl.quelle}
        {...(auswahl.nachrichtId === undefined ? {} : { nachrichtId: auswahl.nachrichtId })}
        fertig={() => {
          schliessen();
          document.getSelection()?.removeAllRanges();
        }}
      />
      <button type="button" className="symbol" title={t("markierung.schliessen")} aria-label={t("markierung.schliessen")} onClick={schliessen}>
        <Icon name="close" groesse={18} />
      </button>
    </div>
  );
}

/** Die Quelle eines Zitats, wie die Person sie liest. */
export function useQuellenname(): (quelle: ZitatQuelle) => string {
  const t = useT();
  return (q) => {
    if (q.art === "dokument") {
      const name = q.name ?? t("zitat.quelle.dokument");
      return q.seite === undefined ? name : t("zitat.quelle.seite", { name, seite: String(q.seite) });
    }
    if (q.art === "notiz") return q.name ? q.name : t("zitat.quelle.notiz");
    return t(`zitat.quelle.${q.art}`);
  };
}

/** Die Zitate über einem Eingabefeld, je ein Kärtchen mit Quelle und Kreuz. Sie gehen mit der nächsten Nachricht mit. */
export function Zitatkarten(props: { zitate: Zitat[]; entfernen: (stelle: number) => void }) {
  const t = useT();
  const quellenname = useQuellenname();
  return (
    <>
      {props.zitate.map((z, i) => (
        <div key={i} className="zitat-karte" role="group" aria-label={t("zitat.karte")}>
          <Icon name="format_quote" groesse={18} />
          <div className="zitat-inhalt">
            <span className="zitat-text">{z.text}</span>
            <span className="zitat-quelle">{quellenname(z.quelle)}</span>
          </div>
          <button
            type="button"
            className="symbol"
            title={t("zitat.entfernen")}
            aria-label={t("zitat.entfernen")}
            onClick={() => {
              props.entfernen(i);
            }}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
      ))}
    </>
  );
}

/** Die Zitate in einer gesendeten Nachricht. */
export function Zitate(props: { zitate: Zitat[] | undefined }) {
  const quellenname = useQuellenname();
  return (
    <>
      {(props.zitate ?? []).map((z, i) => (
        <blockquote key={i} className="zitat">
          {z.text}
          <span className="zitat-quelle">{quellenname(z.quelle)}</span>
        </blockquote>
      ))}
    </>
  );
}
