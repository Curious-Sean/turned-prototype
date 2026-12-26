import { useLayoutEffect, useRef, useState, type RefObject, type SyntheticEvent } from "react";
import { diagrammArtSchema, type DiagrammArt, type DiagrammEingabe, type TurnyEreignis, type Zitat } from "../shared/schemas";
import { Zitatkarten } from "./Anstreichen";
import { nebenfrageSenden } from "./api";
import { alsAnhang, anhangText, bildEinfuegen, Bildkarte, bilderSpeichern, ohneGesendete, OHNE_BILDER, type Bildstand } from "./Bildanhang";
import { mermaidZeichnen } from "./diagramm";
import { useSprache, useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";
import { useSchliessenDaneben } from "./escape";

// Ticket 120: "Turny fragen" wie im Mockup. Der Knopf öffnet "Turny soll …" mit zwei Wegen: als Diagramm erklären und
// eine Nebenfrage beantworten. Siehe 03-lernablauf.md, "Nebenfrage und Visualisieren".

/** Die zwei Wege hinter "Turny fragen". */
export type TurnyFragenWeg = "diagramm" | "nebenfrage";

/** Das Dropdown "Turny soll …" unter dem Pfeil, rechtsbündig. Es liegt in der Pille um den Pfeil (`.senden-gruppe`). */
export function TurnyFragenMenue(props: { waehlen: (weg: TurnyFragenWeg) => void }) {
  const t = useT();
  return (
    <div className="menue turny-menue" role="menu" aria-label={t("turny_fragen.soll")}>
      <span className="turny-menue-titel">{t("turny_fragen.soll")}</span>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          props.waehlen("diagramm");
        }}
      >
        <Icon name="schema" groesse={18} className="menue-symbol" />
        {t("turny_fragen.diagramm")}
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          props.waehlen("nebenfrage");
        }}
      >
        <Icon name="contact_support" groesse={18} className="menue-symbol" />
        {t("turny_fragen.nebenfrage")}
      </button>
    </div>
  );
}

/**
 * Ticket 374: Der Pfeil neben "Senden" mit seinem Dropdown, im Hauptchat und im Feld der Nebenfrage. Klick daneben und
 * Escape schliessen das Dropdown. Escape schliesst nur das Dropdown, nicht auch die Karte darunter. `waehlen` wird
 * nach dem Schliessen gerufen.
 */
export function TurnyFragenPfeil(props: { waehlen: (weg: TurnyFragenWeg) => void }) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const huelle = useRef<HTMLSpanElement>(null);

  useSchliessenDaneben(
    offen,
    () => huelle.current,
    () => {
      setOffen(false);
    },
  );

  return (
    <span ref={huelle} className="turny-fragen-huelle">
      <button
        type="button"
        className="turny-fragen-knopf"
        title={t("turny_fragen.hilfe")}
        aria-label={t("turny_fragen.knopf")}
        aria-expanded={offen}
        onClick={() => {
          setOffen(!offen);
        }}
      >
        <Icon name="reply" groesse={19} />
      </button>
      {offen && (
        <TurnyFragenMenue
          waehlen={(weg) => {
            setOffen(false);
            props.waehlen(weg);
          }}
        />
      )}
    </span>
  );
}

/** Was in der Nebenfrage gerade läuft: die eigene Zeile und Turnys Text bis hierher. */
export interface NebenfrageLaufend {
  eigene: string;
  zitate: Zitat[];
  /** Tickets 264 und 278: die eingefügten Bilder der Zeile, abgelegt als Skizzen. */
  bilder: string[];
  turny: string;
}

/**
 * Das Eingabefeld der Nebenfrage, ausserhalb des Hauptchats. Ticket 222: Es steht unten im Nebenfenster, die Zeilen
 * der Nebenfrage stehen darüber im Verlauf des Fensters. Turny fragt einmal zurück, was die Person selbst denkt, dann
 * antwortet er. `text`: vorausgefüllt, etwa aus "Turny fragen" von aussen. `geschickt`: lädt das Gespräch neu.
 * `laufend` hält das Fenster, damit es die Zeilen zeigt, solange Turny schreibt.
 * Ticket 263: `zitate` liegen als Kärtchen über dem Feld und gehen mit der nächsten Frage mit.
 * Ticket 264: ebenso `bild`, das eingefügte Bild. `ohneBilder`: Das gewählte Modell liest keine Bilder.
 */
export function Nebenfrageform(props: {
  sessionId: string;
  text: string;
  zitate: Zitat[];
  zitateSetzen: (neu: (alt: Zitat[]) => Zitat[]) => void;
  bild: Bildstand;
  bildSetzen: (neu: (alt: Bildstand) => Bildstand) => void;
  ohneBilder: boolean;
  laufend: NebenfrageLaufend | null;
  laufendSetzen: (neu: (alt: NebenfrageLaufend | null) => NebenfrageLaufend | null) => void;
  geschickt: () => Promise<void>;
  /** Ticket 379: hält den Abbruch der laufenden Anfrage, damit auch Escape in der Karte sie abbricht. */
  abbruch: RefObject<AbortController | null>;
  /** Ticket 379: lädt das Gespräch nach einem Abbruch, bis Turnys Text bis hierher darin steht. */
  abgebrochen: (teil: string) => Promise<void>;
}) {
  const t = useT();
  const [eingabe, setEingabe] = useState(props.text);
  const [fehler, setFehler] = useState<boolean | "kein_schluessel" | "bilder_abgelehnt">(false);
  /** Ticket 439: Das Kostenlimit ist erreicht, Turny antwortet ab diesem Zeitpunkt wieder. Wie im Hauptchat. */
  const [pausiertBis, setPausiertBis] = useState<string | null>(null);
  const { sprache } = useSprache();
  // Ticket 374: "als Diagramm erklären" zeigt die Auswahl der Art in der Karte, "Erzeugen" schickt die Bitte als Nebenfrage.
  const [auswahl, setAuswahl] = useState(false);
  const { laufend, laufendSetzen } = props;
  const feld = useRef<HTMLTextAreaElement>(null);

  // Ticket 476: Das Feld wächst mit dem Text, bis die Obergrenze im Stil es rollen lässt. Die Breite zählt mit: Die Karte
  // bekommt sie erst nach dem ersten Zeichnen, und die Person zieht daran.
  useLayoutEffect(() => {
    const f = feld.current;
    if (!f) return;
    let breite = -1;
    const messen = () => {
      if (f.offsetWidth === breite) return;
      breite = f.offsetWidth;
      f.style.height = "auto";
      f.style.height = `${String(f.scrollHeight + f.offsetHeight - f.clientHeight)}px`;
    };
    messen();
    const beobachter = new ResizeObserver(messen);
    beobachter.observe(f);
    return () => {
      beobachter.disconnect();
    };
  }, [eingabe]);

  function senden(e: SyntheticEvent) {
    e.preventDefault();
    void abschicken();
  }

  async function abschicken(diagramm?: DiagrammEingabe) {
    const { bilder } = diagramm ? OHNE_BILDER : props.bild;
    const text = diagramm
      ? t("diagramm.bitte", { art: t(`diagramm.art.${diagramm.art}`), worueber: diagramm.worueber })
      : eingabe.trim() || anhangText(bilder, t);
    if (text === "" || laufend) return;
    setAuswahl(false);
    setFehler(false);
    setPausiertBis(null);
    const zitate = diagramm ? [] : props.zitate;
    laufendSetzen(() => ({ eigene: text, zitate, bilder: [], turny: "" }));
    const ids = await bilderSpeichern(bilder, t("bild.karte"));
    if (!ids) {
      setFehler(true);
      laufendSetzen(() => null);
      return;
    }
    if (ids.length > 0) laufendSetzen(() => ({ eigene: text, zitate, bilder: ids, turny: "" }));
    const abbruch = new AbortController();
    props.abbruch.current = abbruch;
    let teil = "";
    await nebenfrageSenden(props.sessionId, { text, ...(zitate.length > 0 ? { zitate } : {}), ...alsAnhang(ids), ...(diagramm ? { diagramm } : {}) }, (ereignis: TurnyEreignis) => {
      if (ereignis.art === "stueck") {
        teil += ereignis.text;
        laufendSetzen((l) => l && { ...l, turny: l.turny + ereignis.text });
      }
      else if (ereignis.art === "fertig") {
        if (!diagramm) setEingabe("");
        props.zitateSetzen((alt) => alt.filter((z) => !zitate.includes(z)));
        props.bildSetzen((alt) => ohneGesendete(alt, bilder));
      }
      else if (ereignis.art === "fehler") setFehler(ereignis.code === "turny_fehler" ? true : ereignis.code);
      else if (ereignis.art === "pausiert") setPausiertBis(ereignis.bis);
    }, abbruch.signal).catch(() => {
      if (!abbruch.signal.aborted) setFehler(true);
    });
    if (props.abbruch.current === abbruch) props.abbruch.current = null;
    if (abbruch.signal.aborted) {
      // Die Frage ist beim Server angekommen und steht dort: Das Feld ist leer, die Person schreibt gleich weiter.
      setEingabe("");
      props.zitateSetzen((alt) => alt.filter((z) => !zitate.includes(z)));
      props.bildSetzen((alt) => ohneGesendete(alt, bilder));
      await props.abgebrochen(teil);
    } else await props.geschickt();
    laufendSetzen(() => null);
  }

  return (
    <>
      <Zitatkarten
        zitate={laufend ? [] : props.zitate}
        entfernen={(stelle) => {
          props.zitateSetzen((alt) => alt.filter((_, i) => i !== stelle));
        }}
      />
      <Bildkarte
        stand={laufend ? OHNE_BILDER : props.bild}
        entfernen={(stelle) => {
          props.bildSetzen((alt) => ({ ...alt, bilder: alt.bilder.filter((_, i) => i !== stelle) }));
        }}
        grundSchliessen={() => {
          props.bildSetzen((alt) => ({ ...alt, grund: null }));
        }}
      />
      <form className="nebenfrage-form" onSubmit={senden}>
        {/* Ticket 476: Enter sendet, Umschalt+Enter macht eine neue Zeile, wie im Hauptfeld. */}
        <textarea
          ref={feld}
          rows={1}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) senden(e);
          }}
          aria-label={t("nebenfrage.eingabe")}
          placeholder={t("nebenfrage.eingabe")}
          onPaste={(e) => {
            bildEinfuegen(e, props.ohneBilder, props.bildSetzen);
          }}
          value={eingabe}
          onChange={(e) => {
            setEingabe(e.target.value);
          }}
        />
        {/* Ticket 321: der runde Pfeil nach oben wie im Hauptchat. Ticket 379: Solange Turny antwortet, das Viereck. */}
        <span className="senden-gruppe">
          <TurnyFragenPfeil
            waehlen={(weg) => {
              if (weg === "diagramm") setAuswahl(true);
              else setAuswahl(false);
            }}
          />
          {laufend ? (
            <button
              className="senden-knopf abbrechen-knopf"
              type="button"
              title={t("schritt.abbrechen")}
              aria-label={t("schritt.abbrechen")}
              onClick={() => props.abbruch.current?.abort()}
            >
              <span className="abbrechen-viereck" />
            </button>
          ) : (
            <button
              className="senden-knopf"
              type="submit"
              title={t("nebenfrage.fragen")}
              aria-label={t("nebenfrage.fragen")}
              disabled={eingabe.trim() === "" && props.bild.bilder.length === 0}
            >
              <Icon name="arrow_upward" groesse={20} />
            </button>
          )}
        </span>
      </form>
      {auswahl && (
        <Visualisierungsauswahl
          text={eingabe.trim()}
          schritt={null}
          erzeugen={(d) => void abschicken(d)}
          schliessen={() => {
            setAuswahl(false);
          }}
        />
      )}
      {pausiertBis !== null && (
        <p className="hinweis" role="status">
          {t("turny.pausiert", {
            bis: new Intl.DateTimeFormat(sprache, { dateStyle: "full", timeStyle: "short" }).format(new Date(pausiertBis)),
          })}
        </p>
      )}
      {fehler && (
        <Fehlermeldung
          text={t(fehler === true ? "turny.fehler" : `turny.${fehler}`)}
          meldbar={fehler === true}
        />
      )}
    </>
  );
}

/** Das Icon je Art wie im Mockup. */
const ART_SYMBOL: Record<DiagrammArt, IconName> = {
  ablauf: "account_tree",
  mindmap: "hub",
  sequenz: "swap_horiz",
  einordnen: "grid_view",
  zeitstrahl: "timeline",
  zustaende: "cycle",
};

/**
 * "Visualisieren als …" wie im Mockup: sechs Arten, das Feld "Worüber?" und "Erzeugen". `text`: vorausgefüllt, etwa von
 * aussen. `schritt`: der Name des laufenden Schritts, er gilt, wenn "Worüber?" leer bleibt.
 */
export function Visualisierungsauswahl(props: {
  text: string;
  schritt: string | null;
  erzeugen: (eingabe: DiagrammEingabe) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const [art, setArt] = useState<DiagrammArt>("ablauf");
  const [worueber, setWorueber] = useState(props.text);
  return (
    <section className="visualisieren" aria-label={t("diagramm.titel")}>
      <div className="nebenfrage-kopf">
        <span className="nebenfrage-titel wachsen">{t("diagramm.titel")}</span>
        <button type="button" className="zug-rund" title={t("nebenfrage.schliessen")} aria-label={t("nebenfrage.schliessen")} onClick={props.schliessen}>
          <Icon name="close" groesse={18} />
        </button>
      </div>
      <div className="visualisieren-arten">
        {diagrammArtSchema.options.map((a) => (
          <button
            key={a}
            type="button"
            className="visualisieren-art"
            aria-pressed={art === a}
            aria-label={t(`diagramm.art.${a}`)}
            onClick={() => {
              setArt(a);
            }}
          >
            <Icon name={ART_SYMBOL[a]} groesse={18} className="menue-symbol" />
            <span>
              <span className="visualisieren-name">{t(`diagramm.art.${a}`)}</span>
              <span className="klein leise">{t(`diagramm.art.${a}_hilfe`)}</span>
            </span>
          </button>
        ))}
      </div>
      <form
        className="nebenfrage-form"
        onSubmit={(e) => {
          e.preventDefault();
          props.erzeugen({ art, worueber: worueber.trim() });
        }}
      >
        <input
          aria-label={t("diagramm.worueber", { schritt: props.schritt ?? "" })}
          placeholder={t("diagramm.worueber", { schritt: props.schritt ?? "" })}
          value={worueber}
          onChange={(e) => {
            setWorueber(e.target.value);
          }}
        />
        <button className="haupt" type="submit">
          {t("diagramm.erzeugen")}
        </button>
      </form>
      <span className="klein leise">{t("diagramm.hinweis")}</span>
    </section>
  );
}

/** Ein Diagramm von Turny im Gespräch. Rendert Pele nicht, steht der Mermaid-Text da (04-oberflaeche.md). */
export function Diagramm(props: { quelltext: string }) {
  const t = useT();
  const zeichnung = mermaidZeichnen(props.quelltext);
  if (zeichnung.art === "quelltext") return <pre className="diagramm-quelltext">{zeichnung.quelltext}</pre>;
  // Pele maskiert jeden Text im SVG, das Diagramm enthält also kein HTML aus Turnys Antwort.
  return <div className="diagramm" role="img" aria-label={t("diagramm.bild")} dangerouslySetInnerHTML={{ __html: zeichnung.svg }} />;
}
