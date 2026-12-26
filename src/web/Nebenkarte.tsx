import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { useT } from "./sprache";
import { useEscape } from "./escape";

// Ticket 321, entschieden am 21.12.2026 vom Gründer: Nebenfrage und "Plan ändern" öffnen eine Karte direkt unter der
// Nachricht, an der die Frage entstand, statt im Nebenfenster rechts. Aussehen nach LearnHarness (floating-window.tsx):
// Radius 12, seit Ticket 472 deckend, Schatten, Kopfzeile mit Griff, Titel, Anheften und Schliessen.

/** Ticket 376: Stelle im Fenster (Pixel), an der die Person ein Symbol gedrückt hat. */
export type Ort = { links: number; oben: number; unten: number };

/** Abstand zwischen der Nachricht und der Karte. */
const ABSTAND = 12;
/** Um so viel ist die Karte beidseits schmaler als der Verlauf. */
const EINZUG = 24;
/** Schmaler wird die Karte nur, wenn das Fenster es ist. Kopfzeile, Feld und Knöpfe brauchen den Platz. */
const SCHMAL = 360;

/** Ticket 476: die Grösse, die die Person am Griff unten rechts zieht. Sie gilt auch für die nächste Karte. */
type Groesse = { breite: number; hoehe: number };
const SPEICHER = "turned.session.kartengroesse";
const KLEINSTE: Groesse = { breite: 280, hoehe: 160 };
const FENSTERRAND = 8;
const SCHRITT = 20;

function gemerkteGroesse(): Groesse | null {
  const [breite, hoehe] = (localStorage.getItem(SPEICHER) ?? "").split("x").map(Number);
  return breite && hoehe ? { breite, hoehe } : null;
}
const zwischen = (klein: number, wert: number, gross: number) => Math.round(Math.max(klein, Math.min(wert, gross)));

/**
 * Die Karte zum Verlauf. Sie steht unter der Nachricht, liegt aber in `document.body` und ist `position: fixed` (Ticket 371,
 * entschieden am 22.12.2026 vom Gründer): Der Verlauf rollt und schneidet sonst ab, was die Person über den Plan zieht.
 * Ein verstecktes Element im Verlauf zeigt, wo er liegt.
 * `anker`: die Nachricht, unter der sie steht; null: oben im Verlauf. `anheften` dockt sie rechts im Nebenfenster an.
 * Escape und ein Klick daneben schliessen sie. Ein Klick, der Text auswählt, oder einer in der Leiste zum Anstreichen
 * zählt nicht als Klick daneben, damit die Person aus dem Verlauf in die Karte zitieren kann.
 */
export function Nebenkarte(props: {
  titel: string;
  anker: HTMLElement | null;
  /** Ticket 376: Ist der Ort gesetzt, steht die Karte unter diesem Symbol statt unter der Nachricht. */
  ort?: Ort | null;
  schliessen: () => void;
  /**
   * Ticket 379: Escape fragt zuerst hier nach. `true`: Es hat etwas abgebrochen, was in der Karte läuft, und die Karte
   * bleibt offen. Erst ein zweites Escape schliesst sie.
   */
  beiEscape?: () => boolean;
  anheften: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const karte = useRef<HTMLElement>(null);
  const platzhalter = useRef<HTMLSpanElement>(null);
  const [lage, setLage] = useState({ oben: ABSTAND, links: 0, breite: 0 });
  const [versatz, setVersatz] = useState({ x: 0, y: 0 });
  const [groesse, setGroesse] = useState<Groesse | null>(gemerkteGroesse);
  /** Nach dem Ziehen am Griff bleibt die linke obere Ecke stehen, statt der Nachricht zu folgen. */
  const [fest, setFest] = useState<{ oben: number; links: number } | null>(null);
  const eckzug = useRef<{ x: number; y: number; start: DOMRect } | null>(null);
  const zug = useRef<{ x: number; y: number; start: { x: number; y: number } } | null>(null);
  const { anker, schliessen } = props;
  const ort = props.ort ?? null;

  // Unter der Nachricht, auch wenn sie wächst oder der Verlauf rollt. Die Lage ist die im Fenster des Browsers.
  useLayoutEffect(() => {
    const verlauf = platzhalter.current?.parentElement;
    if (!verlauf) return;
    const messen = () => {
      if (ort) {
        // Ticket 376: unter dem gedrückten Symbol, ganz im Fenster. Passt die Karte nicht darunter, steht sie darüber
        // oder am unteren Rand.
        const RAND = 8;
        const breite = Math.min(560, window.innerWidth - 2 * RAND);
        const hoehe = karte.current?.offsetHeight ?? 0;
        let oben = ort.unten + ABSTAND;
        if (oben + hoehe > window.innerHeight - RAND) {
          oben = ort.oben - ABSTAND - hoehe >= RAND ? ort.oben - ABSTAND - hoehe : Math.max(RAND, window.innerHeight - RAND - hoehe);
        }
        setLage({ oben, links: Math.max(RAND, Math.min(ort.links, window.innerWidth - breite - RAND)), breite });
        return;
      }
      const v = verlauf.getBoundingClientRect();
      const a = anker?.getBoundingClientRect();
      const hoehe = karte.current?.offsetHeight ?? 0;
      const wunsch = (a ? a.bottom : v.top) + ABSTAND;
      // Im Verlauf bleiben und im Fenster, damit die Karte nach dem Rollen nicht aus dem Bild läuft.
      const oben = Math.max(v.top, Math.min(wunsch, window.innerHeight - hoehe - ABSTAND));
      const breite = v.width - 2 * EINZUG;
      // Ticket 473: Ist der Verlauf schmal wie am Handy, nutzt die Karte die Breite des Fensters.
      const imFenster = Math.min(SCHMAL, window.innerWidth - 16);
      if (breite < imFenster) setLage({ oben, links: Math.max(8, Math.min(v.left, window.innerWidth - imFenster - 8)), breite: imFenster });
      else setLage({ oben, links: v.left + EINZUG, breite });
    };
    messen();
    const beobachter = new ResizeObserver(messen);
    beobachter.observe(verlauf);
    if (anker) beobachter.observe(anker);
    if (karte.current) beobachter.observe(karte.current);
    verlauf.addEventListener("scroll", messen);
    window.addEventListener("resize", messen);
    return () => {
      beobachter.disconnect();
      verlauf.removeEventListener("scroll", messen);
      window.removeEventListener("resize", messen);
    };
  }, [anker, ort]);

  /** Die Karte hält ihre linke obere Ecke und endet spätestens am Rand des Fensters. */
  function groesseSetzen(start: DOMRect, breite: number, hoehe: number) {
    const neu = {
      breite: zwischen(KLEINSTE.breite, breite, window.innerWidth - FENSTERRAND - start.left),
      hoehe: zwischen(KLEINSTE.hoehe, hoehe, window.innerHeight - FENSTERRAND - start.top),
    };
    setFest({ oben: start.top, links: start.left });
    setVersatz({ x: 0, y: 0 });
    setGroesse(neu);
    localStorage.setItem(SPEICHER, `${String(neu.breite)}x${String(neu.hoehe)}`);
  }
  const ecke = fest ?? lage;
  const breite = groesse ? Math.min(groesse.breite, window.innerWidth - 2 * FENSTERRAND) : lage.breite;
  const hoehe = groesse ? Math.min(groesse.hoehe, window.innerHeight - 2 * FENSTERRAND) : null;
  const links = groesse ? Math.max(FENSTERRAND, Math.min(ecke.links, window.innerWidth - FENSTERRAND - breite)) : ecke.links;
  const oben = hoehe === null ? ecke.oben : Math.max(FENSTERRAND, Math.min(ecke.oben, window.innerHeight - FENSTERRAND - hoehe));

  useEscape(true, () => {
    if (!props.beiEscape?.()) schliessen();
  });
  useEffect(() => {
    const klick = (e: MouseEvent) => {
      const ziel = e.target;
      if (!(ziel instanceof Element) || !ziel.isConnected) return;
      if (karte.current?.contains(ziel) || ziel.closest(".anstreichleiste")) return;
      if (window.getSelection()?.isCollapsed === false) return;
      schliessen();
    };
    // Erst nach dem Klick, der die Karte öffnete, sonst schlösse sie derselbe Klick gleich wieder.
    const uhr = window.setTimeout(() => {
      document.addEventListener("click", klick);
    }, 0);
    return () => {
      window.clearTimeout(uhr);
      document.removeEventListener("click", klick);
    };
  }, [schliessen]);

  return (
    <>
    <span ref={platzhalter} hidden />
    {createPortal(
    <section
      ref={karte}
      className="nebenkarte"
      aria-label={props.titel}
      style={{
        top: `${String(oben)}px`,
        left: `${String(links)}px`,
        width: `${String(breite)}px`,
        ...(hoehe === null ? {} : { height: `${String(hoehe)}px`, maxHeight: "none" }),
        transform: `translate(${String(versatz.x)}px, ${String(versatz.y)}px)`,
      }}
    >
      <div
        className="nebenkarte-kopf"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          zug.current = { x: e.clientX, y: e.clientY, start: versatz };
        }}
        onPointerMove={(e) => {
          const z = zug.current;
          if (!z) return;
          setVersatz({ x: z.start.x + e.clientX - z.x, y: z.start.y + e.clientY - z.y });
        }}
        onPointerUp={() => {
          zug.current = null;
        }}
        onLostPointerCapture={() => {
          zug.current = null;
        }}
      >
        <span className="nebenkarte-griff" title={t("karte.verschieben")}>
          <Icon name="drag_indicator" groesse={15} />
        </span>
        <span className="nebenkarte-titel">{props.titel}</span>
        <button type="button" title={t("karte.anheften")} aria-label={t("karte.anheften")} onClick={props.anheften}>
          <Icon name="keep" groesse={15} />
        </button>
        <button type="button" title={t("karte.schliessen")} aria-label={t("karte.schliessen")} onClick={props.schliessen}>
          <Icon name="close" groesse={16} />
        </button>
      </div>
      <div className="nebenkarte-inhalt">{props.children}</div>
      <div
        className="eckgriff"
        role="separator"
        aria-label={t("neben.groesse")}
        aria-valuenow={breite}
        title={t("neben.groesse_ziehen")}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0 || !karte.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          eckzug.current = { x: e.clientX, y: e.clientY, start: karte.current.getBoundingClientRect() };
        }}
        onPointerMove={(e) => {
          const z = eckzug.current;
          if (z) groesseSetzen(z.start, z.start.width + e.clientX - z.x, z.start.height + e.clientY - z.y);
        }}
        onLostPointerCapture={() => {
          eckzug.current = null;
        }}
        onKeyDown={(e) => {
          const schritt = { ArrowRight: [SCHRITT, 0], ArrowLeft: [-SCHRITT, 0], ArrowDown: [0, SCHRITT], ArrowUp: [0, -SCHRITT] }[e.key];
          if (!schritt || !karte.current) return;
          e.preventDefault();
          const start = karte.current.getBoundingClientRect();
          groesseSetzen(start, start.width + (schritt[0] ?? 0), start.height + (schritt[1] ?? 0));
        }}
      >
        <span />
      </div>
    </section>,
    document.body,
    )}
    </>
  );
}
