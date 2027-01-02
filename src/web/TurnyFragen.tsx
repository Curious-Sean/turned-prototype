import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type Dispatch, type RefObject, type SetStateAction, type SyntheticEvent } from "react";
import { machartSchema, type DiagrammArt, type DiagrammEingabe, type DiagrammWahl, type Machart, type TurnyEreignis, type Zitat } from "../shared/schemas";
import { zitateFuerSenden } from "../shared/zitat";
import { diagrammBitte } from "../shared/diagrammbitte";
import { istSvgDiagramm, svgBereinigen, svgTexte } from "../shared/svg-diagramm";
import { Zitatfeld } from "./Zitatfeld";
import type { Schluessel } from "../shared/woerterbuch";
import { nebenfrageSenden, skizzeSpeichern, zeichnungAnfordern } from "./api";
import { alsAnhang, anhangText, bildEinfuegen, Bildkarte, bilderSpeichern, ohneGesendete, OHNE_BILDER, type Bildstand } from "./Bildanhang";
import { mermaidZeichnen } from "./diagramm";
import { machartLesen, machartMerken } from "./machart";
import { GespeicherteSkizze } from "./Skizzeneditor";
import { useSprache, useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";
import { useSchliessenDaneben } from "./escape";

// Ticket 120: "Turny fragen" wie im Mockup. Der Knopf öffnet "Turny soll …" mit drei Wegen: eine Nebenfrage
// beantworten, einfacher erklären (Ticket 763) und als Diagramm erklären. Siehe 03-lernablauf.md, "Nebenfrage und Visualisieren".

/** Die Wege hinter "Turny fragen", in der Reihenfolge des Gründers vom 01.01.2027. */
const WEGE = [
  { weg: "nebenfrage", icon: "contact_support" },
  { weg: "einfacher", icon: "lightbulb" },
  { weg: "diagramm", icon: "schema" },
] as const satisfies { weg: string; icon: IconName }[];
export type TurnyFragenWeg = (typeof WEGE)[number]["weg"];

/** Das Dropdown "Turny soll …" unter dem Pfeil, rechtsbündig. Es liegt in der Pille um den Pfeil (`.senden-gruppe`). */
export function TurnyFragenMenue(props: { waehlen: (weg: TurnyFragenWeg) => void }) {
  const t = useT();
  return (
    <div className="menue turny-menue" role="menu" aria-label={t("turny_fragen.soll")}>
      <span className="turny-menue-titel">{t("turny_fragen.soll")}</span>
      {WEGE.map(({ weg, icon }) => (
        <button
          key={weg}
          type="button"
          role="menuitem"
          onClick={() => {
            props.waehlen(weg);
          }}
        >
          <Icon name={icon} groesse={18} className="menue-symbol" />
          {t(`turny_fragen.${weg}`)}
        </button>
      ))}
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
  /** Ticket 766: Die Antwort gilt. Vorher steht sie nur eingeklappt unter "Turny schreibt …". */
  fertig?: boolean;
  /** Ticket 602: Turny zeichnet ein Diagramm. */
  zeichnet?: boolean;
}

/**
 * Das Eingabefeld der Nebenfrage, ausserhalb des Hauptchats. Ticket 222: Es steht unten im Nebenfenster, die Zeilen
 * der Nebenfrage stehen darüber im Verlauf des Fensters. Turny fragt einmal zurück, was die Person selbst denkt, dann
 * antwortet er. `text`: was im Feld steht, auch vorausgefüllt aus dem Hauptchat. `geschickt`: lädt das Gespräch neu.
 * `laufend` hält das Fenster, damit es die Zeilen zeigt, solange Turny schreibt.
 * Ticket 264: `bild`, das eingefügte Bild, liegt als Kärtchen über dem Feld und geht mit der nächsten Frage mit. `ohneBilder`: Das gewählte Modell liest keine Bilder.
 */
export function Nebenfrageform(props: {
  sessionId: string;
  text: string;
  /** Ticket 668: Der Text liegt bei der Ansicht. So überlebt er Schliessen und Andocken, und Tippen zählt nicht als Stille. */
  textSetzen: Dispatch<SetStateAction<string>>;
  /** Ticket 766: der Wortlaut der Zitate, die im Text als Marken stehen. */
  zitate: Zitat[];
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
  /** Ticket 763: Die Person wählte "einfacher erklären" im Hauptchat. Das Feld schickt die Bitte ab und meldet es. */
  einfacher: boolean;
  einfacherBegonnen: () => void;
}) {
  const t = useT();
  const { text: eingabe, textSetzen: setEingabe } = props;
  const [fehler, setFehler] = useState<boolean | "kein_schluessel" | "bilder_abgelehnt" | "diagramm_unbrauchbar">(false);
  /** Ticket 602: die letzte Bitte um ein Diagramm, für "Nochmal versuchen". */
  const [letztesDiagramm, setLetztesDiagramm] = useState<DiagrammEingabe | null>(null);
  /** Ticket 439: Das Kostenlimit ist erreicht, Turny antwortet ab diesem Zeitpunkt wieder. Wie im Hauptchat. */
  const [pausiertBis, setPausiertBis] = useState<string | null>(null);
  const { sprache } = useSprache();
  // Ticket 374: "als Diagramm erklären" zeigt die Auswahl der Art in der Karte, "Erzeugen" schickt die Bitte als Nebenfrage.
  const [auswahl, setAuswahl] = useState(false);
  const { laufend, laufendSetzen } = props;

  function senden(e: SyntheticEvent) {
    e.preventDefault();
    void abschicken();
  }

  // Ticket 763: `genommen` verhindert ein zweites Abschicken, bis die Ansicht `einfacher` zurücksetzt.
  const genommen = useRef(false);
  useEffect(() => {
    if (!props.einfacher) genommen.current = false;
    else if (!genommen.current) {
      genommen.current = true;
      props.einfacherBegonnen();
      void abschicken(undefined, "hauptchat");
    }
  });

  /** `diagramm` und `einfacher` sind Bitten aus dem Menü. Was im Feld steht, bleibt dabei stehen. */
  async function abschicken(diagramm?: DiagrammEingabe, einfacher?: "hauptchat" | "nebenfrage") {
    const ausMenue = diagramm !== undefined || einfacher !== undefined;
    const { bilder } = ausMenue ? OHNE_BILDER : props.bild;
    const { text, zitate } = zitateFuerSenden(diagramm
      ? diagrammBitte(t, diagramm, "")
      : einfacher
        ? t("turny_fragen.einfacher_bitte")
        : eingabe.trim() || anhangText(bilder, t), ausMenue ? [] : props.zitate);
    if (text === "" || laufend) return;
    setAuswahl(false);
    setFehler(false);
    setPausiertBis(null);
    setLetztesDiagramm(diagramm ?? null);
    laufendSetzen(() => ({ eigene: text, zitate, bilder: [], turny: "", zeichnet: diagramm !== undefined }));
    // Ticket 767: Das Feld ist gleich beim Senden leer. Kommt die Frage nicht an, steht sie wieder da, vor dem, was die
    // Person inzwischen schrieb.
    if (!ausMenue) setEingabe("");
    props.bildSetzen((alt) => ohneGesendete(alt, bilder));
    const zuruecklegen = () => {
      if (!ausMenue) setEingabe((neu) => [eingabe, neu].filter((x) => x.trim() !== "").join("\n"));
      props.bildSetzen((alt) => ({ ...alt, bilder: [...bilder, ...alt.bilder] }));
    };
    const ids = await bilderSpeichern(bilder, t("bild.karte"));
    if (!ids) {
      setFehler(true);
      zuruecklegen();
      laufendSetzen(() => null);
      return;
    }
    if (ids.length > 0) laufendSetzen(() => ({ eigene: text, zitate, bilder: ids, turny: "" }));
    const abbruch = new AbortController();
    props.abbruch.current = abbruch;
    let teil = "";
    let angekommen = false as boolean;
    await nebenfrageSenden(props.sessionId, { text, ...(zitate.length > 0 ? { zitate } : {}), ...alsAnhang(ids), ...(diagramm ? { diagramm } : {}), ...(einfacher ? { einfacher } : {}) }, (ereignis: TurnyEreignis) => {
      if (ereignis.art === "stueck") {
        teil += ereignis.text;
        laufendSetzen((l) => l && { ...l, turny: l.turny + ereignis.text });
      }
      else if (ereignis.art === "neu") {
        teil = "";
        laufendSetzen((l) => l && { ...l, turny: "" });
      }
      else if (ereignis.art === "fertig") {
        angekommen = true;
        laufendSetzen((l) => l && { ...l, fertig: true });
      }
      else if (ereignis.art === "fehler") setFehler(ereignis.code === "turny_fehler" ? true : ereignis.code);
      else if (ereignis.art === "pausiert") setPausiertBis(ereignis.bis);
    }, abbruch.signal).catch(() => {
      if (!abbruch.signal.aborted) setFehler(true);
    });
    if (props.abbruch.current === abbruch) props.abbruch.current = null;
    if (abbruch.signal.aborted) {
      // Die Frage ist beim Server angekommen und steht dort: Das Feld bleibt leer.
      await props.abgebrochen(teil);
    } else {
      if (!angekommen) zuruecklegen();
      await props.geschickt();
    }
    laufendSetzen(() => null);
  }

  return (
    <>
      <Bildkarte
        stand={props.bild}
        entfernen={(stelle) => {
          props.bildSetzen((alt) => ({ ...alt, bilder: alt.bilder.filter((_, i) => i !== stelle) }));
        }}
        grundSchliessen={() => {
          props.bildSetzen((alt) => ({ ...alt, grund: null }));
        }}
      />
      <form className="nebenfrage-form" onSubmit={senden}>
        {/* Ticket 476: Enter sendet, Umschalt+Enter macht eine neue Zeile, wie im Hauptfeld. */}
        <Zitatfeld
          ziel="nebenfrage"
          text={eingabe}
          setzen={setEingabe}
          zitate={props.zitate}
          name={t("nebenfrage.eingabe")}
          platzhalter={t("nebenfrage.eingabe")}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) senden(e);
          }}
          onPaste={(e) => {
            bildEinfuegen(e, props.ohneBilder, props.bildSetzen);
          }}
        />
        {/* Ticket 321: der runde Pfeil nach oben wie im Hauptchat. Ticket 379: Solange Turny antwortet, das Viereck. */}
        <span className="senden-gruppe">
          <TurnyFragenPfeil
            waehlen={(weg) => {
              setAuswahl(weg === "diagramm");
              if (weg === "einfacher") void abschicken(undefined, "nebenfrage");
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
          sessionId={props.sessionId}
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
        >
          {fehler === "diagramm_unbrauchbar" && letztesDiagramm && <NochmalZeichnen klick={() => void abschicken(letztesDiagramm)} />}
        </Fehlermeldung>
      )}
    </>
  );
}

/** Hinter der Meldung, dass Turny das Diagramm nicht gelang. */
export function NochmalZeichnen(props: { klick: () => void }) {
  const t = useT();
  return (
    <>
      {" "}
      <button type="button" className="link" onClick={props.klick}>
        {t("session.nochmal")}
      </button>
    </>
  );
}

/** Ticket 602: die erste Frage der Auswahl. "bestimmt" öffnet darunter die Arten. */
const WAHL_SYMBOL = { automatisch: "lightbulb", ueberblick: "open_in_full", bestimmt: "account_tree" } as const;

type BestimmteArt = Exclude<DiagrammArt, "ueberblick">;
const ART_SYMBOL: Record<BestimmteArt, IconName> = {
  ablauf: "route",
  begriffe: "hub",
  ursachen: "alt_route",
  vergleich: "compare_arrows",
  zeit: "timeline",
  mengen: "monitoring",
  eigene: "edit",
};

/** Kacheln, von denen eine gewählt ist. */
function Kacheln<A extends keyof typeof WAHL_SYMBOL | BestimmteArt>(props: {
  name: Schluessel;
  arten: Record<A, IconName>;
  gewaehlt: A | null;
  gesperrt: boolean;
  waehlen: (art: A) => void;
}) {
  const t = useT();
  return (
    <div className="visualisieren-arten" role="group" aria-label={t(props.name)}>
      {(Object.entries(props.arten) as [A, IconName][]).map(([a, symbol]) => (
        <button
          key={a}
          type="button"
          className="visualisieren-art"
          aria-pressed={props.gewaehlt === a}
          disabled={props.gesperrt}
          aria-label={t(`diagramm.art.${a}`)}
          onClick={() => {
            props.waehlen(a);
          }}
        >
          <Icon name={symbol} groesse={18} className="menue-symbol" />
          <span>
            <span className="visualisieren-name">{t(`diagramm.art.${a}`)}</span>
            <span className="klein leise">{t(`diagramm.art.${a}_hilfe`)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * "Visualisieren als …" in zwei Schritten (Ticket 602): Automatisch, Überblicksdiagramm oder ein bestimmtes Diagramm,
 * dann dessen Art. Darunter das Feld "Worüber?" und "Erzeugen". `text`: vorausgefüllt, etwa von aussen. `schritt`: der
 * Name des laufenden Schritts, er gilt, wenn "Worüber?" leer bleibt. Die Machart steht als Zeile darunter (Ticket 604).
 * "Nachbearbeitbar" holt statt einer Antwort im Gespräch eine Zeichnung, legt sie unter Skizzen ab und öffnet sie im
 * Editor (Ticket 556). `sofort`: Eine getippte Bitte nennt die Art, die Zeichnung beginnt ohne Klick.
 */
export function Visualisierungsauswahl(props: {
  sessionId: string;
  text: string;
  schritt: string | null;
  sofort?: DiagrammWahl | undefined;
  erzeugen: (eingabe: DiagrammEingabe) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const { sofort } = props;
  const genannt = sofort === undefined || sofort === "automatisch" || sofort === "ueberblick" ? null : sofort;
  const [wahl, setWahl] = useState<keyof typeof WAHL_SYMBOL>(genannt ? "bestimmt" : sofort === "ueberblick" ? sofort : "automatisch");
  const [bestimmt, setBestimmt] = useState<BestimmteArt | null>(genannt);
  const [machart, setMachart] = useState<Machart>(sofort === undefined ? machartLesen : "nachbearbeitbar");
  const [form, setForm] = useState("");
  const art = wahl === "bestimmt" ? bestimmt : wahl;
  const [worueber, setWorueber] = useState(props.text.slice(0, 500));
  const [zeichnet, setZeichnet] = useState(false);
  const [skizzeId, setSkizzeId] = useState<string | null>(null);
  const [fehler, setFehler] = useState<{ text: Schluessel; meldbar: boolean } | null>(null);
  const platzhalter = t("diagramm.worueber", { schritt: art === "ueberblick" ? t("diagramm.ganze_session") : (props.schritt ?? "") });

  /** Was die Person will. null, solange im zweiten Schritt etwas fehlt. */
  const eingabe: Omit<DiagrammEingabe, "machart"> | null =
    art === null || (art === "eigene" && form.trim() === "") ? null : { art, worueber: worueber.trim(), form: art === "eigene" ? form.trim() : "" };

  function erzeugen() {
    if (!eingabe) return;
    machartMerken(machart);
    if (machart === "nachbearbeitbar") void zeichnen();
    else props.erzeugen({ ...eingabe, machart });
  }

  const begonnen = useRef(false);
  useEffect(() => {
    if (sofort === undefined || begonnen.current) return;
    begonnen.current = true;
    void zeichnen();
  }, []);

  /** Die Skizze liegt schon unter Skizzen, bevor der Editor aufgeht: Schliesst die Person ihn oder die Auswahl, bleibt sie. */
  async function zeichnen() {
    if (!eingabe) return;
    setZeichnet(true);
    setFehler(null);
    const zeichnung = await zeichnungAnfordern(props.sessionId, eingabe);
    if (zeichnung.ok) {
      const skizze = await import("./zeichnungAlsSkizze").then(({ alsSkizze }) => alsSkizze(zeichnung.wert)).catch(() => null);
      const titel = t("diagramm.zeichnung_titel", { titel: zeichnung.wert.titel });
      const gespeichert = skizze && (await skizzeSpeichern({ titel, ...skizze }, { unterSkizzen: true }));
      if (gespeichert?.ok) setSkizzeId(gespeichert.wert.id);
      else setFehler({ text: "diagramm.zeichnung_fehler", meldbar: true });
    } else if (zeichnung.code === "kostenlimit_erreicht") setFehler({ text: "diagramm.zeichnung_kostenlimit", meldbar: false });
    else if (zeichnung.code === "kein_schluessel") setFehler({ text: "turny.kein_schluessel", meldbar: false });
    else setFehler({ text: "diagramm.zeichnung_fehler", meldbar: true });
    setZeichnet(false);
  }

  return (
    <section className="visualisieren" aria-label={t("diagramm.titel")}>
      <div className="nebenfrage-kopf">
        <span className="nebenfrage-titel wachsen">{t("diagramm.titel")}</span>
        <button type="button" className="zug-rund" title={t("nebenfrage.schliessen")} aria-label={t("nebenfrage.schliessen")} onClick={props.schliessen}>
          <Icon name="close" groesse={18} />
        </button>
      </div>
      <Kacheln name="diagramm.titel" arten={WAHL_SYMBOL} gewaehlt={wahl} gesperrt={zeichnet} waehlen={setWahl} />
      {wahl === "bestimmt" && (
        <div className="visualisieren-zweiter">
          <Kacheln name="diagramm.art.bestimmt" arten={ART_SYMBOL} gewaehlt={bestimmt} gesperrt={zeichnet} waehlen={setBestimmt} />
          {bestimmt === "eigene" && (
            <input
              autoFocus
              aria-label={t("diagramm.eigene_form")}
              placeholder={t("diagramm.eigene_form")}
              maxLength={100}
              value={form}
              disabled={zeichnet}
              onChange={(e) => {
                setForm(e.target.value);
              }}
            />
          )}
        </div>
      )}
      <div className="visualisieren-macharten" role="group" aria-label={t("diagramm.machart")}>
        {machartSchema.options.map((m) => (
          <button
            key={m}
            type="button"
            className="visualisieren-art visualisieren-name"
            aria-pressed={machart === m}
            disabled={zeichnet}
            onClick={() => {
              setMachart(m);
            }}
          >
            {t(`diagramm.machart.${m}`)}
          </button>
        ))}
      </div>
      <form
        className="nebenfrage-form"
        onSubmit={(e) => {
          e.preventDefault();
          erzeugen();
        }}
      >
        <input
          aria-label={platzhalter}
          placeholder={platzhalter}
          value={worueber}
          disabled={zeichnet}
          onChange={(e) => {
            setWorueber(e.target.value);
          }}
        />
        <button className="haupt" type="submit" disabled={zeichnet || !eingabe}>
          {t("diagramm.erzeugen")}
        </button>
      </form>
      <span className="klein leise" role="status">
        {zeichnet && `${t("diagramm.zeichnet_gerade")} `}
        {t(machart === "nachbearbeitbar" ? "diagramm.hinweis_skizze" : "diagramm.hinweis")}
      </span>
      {fehler && <Fehlermeldung text={t(fehler.text)} meldbar={fehler.meldbar} />}
      {skizzeId && <GespeicherteSkizze id={skizzeId} schliessen={props.schliessen} />}
    </section>
  );
}

/** Ein Diagramm von Turny. Ein SVG geht auch hier durch die feste Liste (Ticket 602). Rendert Pele nicht, steht der Mermaid-Text da. */
export function Diagramm(props: { quelltext: string }) {
  return istSvgDiagramm(props.quelltext) ? <GezeichnetesDiagramm svg={props.quelltext} /> : <Mermaiddiagramm quelltext={props.quelltext} />;
}

/** Die eigene Breite des SVG. Der Stil macht es höchstens ein Fünftel kleiner, danach rollt es. */
const diagrammBreite = (svg: string) => ({ "--diagramm-breite": `${/ width="([\d.]+)"/.exec(svg)?.[1] ?? "720"}px` }) as CSSProperties;

function GezeichnetesDiagramm(props: { svg: string }) {
  const t = useT();
  // Die Ids im SVG gelten für die ganze Seite, darum trägt jedes Diagramm seine eigene Vorsilbe.
  const id = useId().replace(/[^\w-]/g, "");
  const ergebnis = useMemo(() => svgBereinigen(props.svg, `diagramm-${id}-`), [props.svg, id]);
  if (!ergebnis.ok) return <p className="diagramm leise">{t("diagramm.unlesbar")}</p>;
  const { titel, beschreibung } = svgTexte(ergebnis.svg);
  return (
    <div
      className="diagramm gezeichnet"
      role="img"
      aria-label={[titel, beschreibung].filter((x) => x !== "").join(". ") || t("diagramm.bild")}
      style={diagrammBreite(ergebnis.svg)}
      // Den Namen trägt der Rahmen, sonst lesen Screenreader das SVG mit seinem <title> ein zweites Mal.
      dangerouslySetInnerHTML={{ __html: ergebnis.svg.replace(/^<svg /, `<svg aria-hidden="true" `) }}
    />
  );
}

/** Solange Turny an einem SVG schreibt, steht an seiner Stelle diese Karte. */
export function Zeichnetkarte() {
  const t = useT();
  return <p className="diagramm leise" role="status">{t("diagramm.zeichnet_gerade")}</p>;
}

function Mermaiddiagramm(props: { quelltext: string }) {
  const t = useT();
  const zeichnung = mermaidZeichnen(props.quelltext);
  if (zeichnung.art === "quelltext") return <pre className="diagramm-quelltext">{zeichnung.quelltext}</pre>;
  // Pele maskiert jeden Text im SVG, das Diagramm enthält also kein HTML aus Turnys Antwort.
  return (
    <div
      className="diagramm gezeichnet"
      role="img"
      aria-label={t("diagramm.bild")}
      style={diagrammBreite(zeichnung.svg)}
      dangerouslySetInnerHTML={{ __html: zeichnung.svg }}
    />
  );
}
