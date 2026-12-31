import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { POMODORO_PAUSE_MAX, POMODORO_PAUSE_MIN } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { befindenSenden, strickstueckFertig } from "./api";
import { useEnergiefrage } from "./energiefrage";
import { Atemuebung } from "./Atemuebung";
import { Pausenideen } from "./Guttun";
import { Icon } from "./Icon";
import {
  abbrechen,
  energieSetzen,
  LERNBLOCK_MAX,
  LERNBLOCK_SCHRITT,
  LERNZEIT_SCHRITT,
  lernblockAus,
  lernzeitMoeglich,
  losgehen,
  PLAN_START,
  raetZurPause,
  sekundeWeiter,
  sessionVerlassen,
  standVon,
  UHR_START,
  umschalten,
  vonVorn,
  type Phase,
  sekundenSeit,
} from "./pomodorouhr";
import { signaltonFreigeben, signaltonSpielen } from "./signalton";
import { useT } from "./sprache";
import type { Sessionsteuerung } from "./SessionAnsicht";
import { TurnyFigur, type Figur } from "./TurnyFigur";

/** Die Pausenlänge, eine Einstellung der Person (Ticket 37). Sie steht auch im Fenster "Einstellungen" (Ticket 40). */
export interface Zeiteinstellungen {
  pomodoroPause: number;
  /** Ticket 470: Signalton am Anfang und Ende der Pause. */
  pausenton: boolean;
  /** Ticket 227: "Turny strickt" in den Einstellungen. */
  stricken: boolean;
}

const STUFEN = [1, 2, 3, 4, 5] as const;

/** Ticket 239: ob die Zeit oben steht. Die Wahl bleibt in diesem Browser. */
const ZEIT_SPEICHER = "turned.pomodoro.zeit";

/** Was Turny im Fenster zuletzt mit seinem Strickstück erlebt hat, bis er ein neues anfängt. */
type Strickstand = "fertig" | "weg" | null;

function uhrzeit(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function mmss(sekunden: number): string {
  const s = Math.max(0, sekunden);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function energieWort(energie: number): Schluessel {
  if (energie >= 80) return "pomodoro.energie.voll";
  if (energie >= 60) return "pomodoro.energie.gut";
  if (energie >= 40) return "pomodoro.energie.mittel";
  if (energie >= 20) return "pomodoro.energie.tief";
  return "pomodoro.energie.leer";
}

/**
 * Turny fliegt zwischen seinem kleinen Kopf im Timer und seinem Fenster, gemessen im Mockup (Ticket 140). Eine Kopie von
 * Turny fliegt fest über der Seite, so blendet sie nicht mit dem Fenster ein. Während des Flugs sind Kopf und Turny im
 * Fenster unsichtbar. Unterwegs erscheint oder verschwindet sein Körper, der Kopf im Timer hat keinen. `start`: Turnys
 * Platz im Fenster, gemessen bevor das Fenster einblendet. So landet die Kopie genau dort, wo Turny danach steht.
 */
function fliegen(figur: SVGSVGElement, kopf: SVGSVGElement, richtung: "hin" | "zurueck", start = figur.getBoundingClientRect()) {
  const ziel = kopf.getBoundingClientRect();
  const beimKopf = `translate3d(${String(Math.round(ziel.left - start.left))}px,${String(Math.round(ziel.top - start.top))}px,0) scale(${String(ziel.width / start.width)})`;
  const imFenster = "translate3d(0px,0px,0) scale(1)";
  const kopie = figur.cloneNode(true) as SVGSVGElement;
  kopie.setAttribute("class", "pomodoro-flug");
  kopie.setAttribute("aria-hidden", "true");
  Object.assign(kopie.style, {
    left: `${String(start.left)}px`,
    top: `${String(start.top)}px`,
    width: `${String(start.width)}px`,
    height: `${String(start.height)}px`,
  });
  document.body.append(kopie);
  figur.style.visibility = "hidden";
  kopf.style.opacity = "0";
  const hin = richtung === "hin";
  const flug = kopie.animate([{ transform: hin ? beimKopf : imFenster }, { transform: hin ? imFenster : beimKopf }], {
    duration: hin ? 520 : 380,
    easing: hin ? "cubic-bezier(.22,1.2,.36,1)" : "cubic-bezier(.55,0,.35,1)",
    fill: "forwards",
  });
  kopie
    .querySelector(".pomodoro-koerper")
    ?.animate(
      hin ? [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: 0.6 }, { opacity: 0 }],
      { duration: hin ? 520 : 380, fill: "forwards" },
    );
  const ende = () => {
    kopie.remove();
    figur.style.visibility = "";
    kopf.style.opacity = "";
  };
  flug.onfinish = ende;
  flug.oncancel = ende;
}

function energieFarbe(energie: number): string {
  if (energie < 20) return "var(--fehler)";
  if (energie < 40) return "#E0A030";
  return "var(--gruen-hell)";
}

/**
 * Ticket 252, entschieden am 20.12.2026 vom Gründer: Es gibt einen Pausenknopf. In einer laufenden Session hält das
 * Pausezeichen den Timer an, unterbricht die Session und führt zu ihrem Thema oder zur Übersicht. "Abschliessen" steht
 * im Fenster neben "Anhalten", mit Rückfrage. Steht der Timer in einer laufenden Session, pausiert "Session pausieren".
 *
 * Pomodoro mit Lernzeit-Batterie in der oberen Leiste, Ticket 37 (04-oberflaeche.md, "Timer und Energie"). Der Timer
 * startet, sobald die Person in einer Session lernt (`lernt`), und stoppt beim Verlassen oder Unterbrechen, ausser in
 * der Pause: Sie läuft weiter bis zu ihrem Ende (Ticket 547). Solange er
 * nicht läuft, tippt sie die Minuten direkt in den Timer. Ein Klick auf Turnys Kopf öffnet das Fenster wie im Mockup:
 * Energie zum Antippen, Lernblock und Pause mit − und +, Zurücksetzen, Starten. Die Pausenlänge ist eine Einstellung
 * und wird gespeichert. Den Countdown pro Frage schaltet die Person in den Einstellungen (Ticket 40), wie im Mockup.
 *
 * Ticket 140: Während der Wartezeit der Zwischenfrage fliegt Turny ins Fenster und stellt die Energiefrage. Antippen der
 * Batterie beantwortet sie, das Fenster bleibt offen. Ohne Antwort fliegt Turny zurück, sobald seine Antwort da ist. Wie
 * im Mockup fliegt Turny bei jedem Öffnen und Schliessen.
 */
export function Pomodoro(props: {
  lernt: boolean;
  /** Die offene Session. Darin schreibt die Batterie die Energie als Befinden (Ticket 140). null: keine Session offen. */
  sessionId: string | null;
  einstellungen: Zeiteinstellungen;
  aendern: (neu: Partial<Zeiteinstellungen>) => void;
  melden: (text: string, stoerung?: boolean) => void;
  /** Ticket 172: true, solange die Pause läuft. Dann fragt Turny bei Stille nicht nach, und keine Minute zählt. */
  pause?: (pause: boolean) => void;
  /**
   * Ticket 227: zählt jeden Abbruch der Person in einer Session: "Abschliessen" und Verlassen. Jede
   * Erhöhung kostet Turny sein angefangenes Strickstück, ausser die Batterie ist tief. Das Anhalten mit dem
   * Pausezeichen (Ticket 231) zählt der Pomodoro selbst.
   */
  abbrueche?: number;
  /**
   * Ticket 252: die offene Session. Läuft sie, unterbricht das Pausezeichen sie mit dem Timer, und das Fenster zeigt
   * "Abschliessen". null: keine Session offen, das Pausezeichen hält nur den Timer an.
   */
  session?: Sessionsteuerung | null;
  /**
   * Ticket 327, entschieden am 21.12.2026 vom Gründer: Ausserhalb einer Session öffnet "Weiter" die zuletzt geöffnete
   * Session, der Timer läuft dort weiter. Ticket 631: ebenso den zuletzt offenen Durchgang
   * mit Karten. null: nichts, wohin "Weiter" führt.
   */
  zurSession?: (() => void) | null;
  /**
   * Ticket 388: Nach einem Neustart steht der Timer auf null. Auch dann führt der Start in die gemerkte Session, bis die
   * Person eine Session öffnet.
   */
  zurSessionBeiNull?: boolean;
}) {
  const t = useT();
  const pause = props.einstellungen.pomodoroPause;
  const [lernblock, setLernblock] = useState(PLAN_START.lernblock);
  const [lernzeit, setLernzeit] = useState(PLAN_START.lernzeit);
  const [uhr, setUhr] = useState(UHR_START);
  const [strickstand, setStrickstand] = useState<Strickstand>(null);
  // Ticket 227: Turny strickt, solange der Pomodoro in einer Session im Lernblock läuft und das Stricken an ist.
  const { lernt } = props;
  const strickt = props.einstellungen.stricken && lernt;
  const [offen, setOffen] = useState(false);
  const [zeitSichtbar, setZeitSichtbar] = useState(() => localStorage.getItem(ZEIT_SPEICHER) !== "aus");
  /** Der getippte Text im Timer, solange die Person tippt. */
  const [getippt, setGetippt] = useState<string | null>(null);
  /** Turny stellt im Fenster gerade die Energiefrage, unbeantwortet. */
  const [fragt, setFragt] = useState(false);
  /** Ticket 252: Die Rückfrage vor dem Abschliessen steht im Fenster. */
  const [abschlussFrage, setAbschlussFrage] = useState(false);
  /** Die Energiefrage hat das Fenster geöffnet, nicht die Person: Dann schliesst es mit Turnys Antwort. */
  const vonFrageGeoeffnet = useRef(false);
  const fensterRef = useRef<HTMLDivElement>(null);
  const figurRef = useRef<SVGSVGElement>(null);
  const kopfRef = useRef<SVGSVGElement>(null);
  const energiefrage = useEnergiefrage();
  const plan = { lernzeit, lernblock, pause };
  const stand = standVon(uhr, plan);

  // Öffnen wie im Mockup: Das Fenster blendet ein, Turny fliegt aus dem Timer hinein.
  useLayoutEffect(() => {
    const fenster = fensterRef.current;
    const figur = figurRef.current;
    const kopf = kopfRef.current;
    if (!offen || !fenster || !figur || !kopf) return;
    const platz = figur.getBoundingClientRect();
    fenster.animate([{ opacity: 0, transform: "translate3d(0,-6px,0)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
    fliegen(figur, kopf, "hin", platz);
  }, [offen]);

  function schliessen() {
    if (figurRef.current && kopfRef.current) fliegen(figurRef.current, kopfRef.current, "zurueck");
    setOffen(false);
    setFragt(false);
    setAbschlussFrage(false);
    vonFrageGeoeffnet.current = false;
  }
  /**
   * Ticket 336, entschieden am 21.12.2026 vom Gründer: Schliesst die Person das Fenster selbst, ist Turny beim nächsten
   * Öffnen nicht mehr traurig. Schliesst die App es, etwa bei der Pause der Session, bleibt er traurig.
   */
  function selbstSchliessen() {
    schliessen();
    setStrickstand((s) => (s === "weg" ? null : s));
  }

  // Die Energiefrage kommt mit der Wartezeit und geht mit Turnys Antwort. Ist das Fenster schon offen, fragt Turny darin.
  useEffect(() => {
    if (energiefrage) {
      setFragt(true);
      if (!offen) {
        vonFrageGeoeffnet.current = true;
        setOffen(true);
      }
      return;
    }
    setFragt(false);
    if (vonFrageGeoeffnet.current) schliessen();
    // Nur der Wechsel der Energiefrage zählt, nicht ob das Fenster offen ist.
  }, [energiefrage]);

  /** Die Person tippt an, wie sie sich fühlt: Das setzt die Batterie und geht in einer Session als Befinden an Turny. */
  function energieAntippen(stufe: (typeof STUFEN)[number]) {
    setUhr((u) => energieSetzen(u, stufe * 20));
    setFragt(false);
    vonFrageGeoeffnet.current = false;
    if (props.sessionId) void befindenSenden(props.sessionId, { energie: stufe });
  }

  // Startet mit dem Lernen in einer Session, stoppt beim Verlassen oder Unterbrechen. Nur beim Wechsel, so kann die
  // Person den Timer dazwischen selbst anhalten.
  const bisher = useRef(props.lernt);
  useEffect(() => {
    if (props.lernt === bisher.current) return;
    bisher.current = props.lernt;
    setUhr((u) => (props.lernt ? losgehen(u, plan) : sessionVerlassen(u, plan)));
    // Nur der Wechsel von `lernt` zählt.
  }, [props.lernt]);

  useEffect(() => {
    if (!uhr.laeuft) return;
    let letzter = Date.now();
    const takt = window.setInterval(() => {
      const jetzt = Date.now();
      const sekunden = sekundenSeit(letzter, jetzt);
      // Um ganze Sekunden weiter, so geht der Rest nicht verloren. Nach einer grossen Lücke zählt die Uhr ab jetzt.
      letzter = jetzt - letzter > (sekunden + 1) * 1000 ? jetzt : letzter + sekunden * 1000;
      setUhr((u) => {
        let neu = u;
        for (let i = 0; i < sekunden && neu.laeuft; i++) neu = sekundeWeiter(neu, { lernzeit, lernblock, pause }, strickt, lernt);
        return neu;
      });
    }, 1000);
    return () => {
      window.clearInterval(takt);
    };
  }, [uhr.laeuft, lernzeit, lernblock, pause, strickt, lernt]);

  /** Ticket 205: Die Atemübung bleibt offen, wenn die Pause endet, und meldet es. */
  const [atmen, setAtmen] = useState(false);
  const pauseMelden = props.pause;
  const inPause = uhr.laeuft && stand.phase === "pause";
  useEffect(() => {
    pauseMelden?.(inPause);
  }, [pauseMelden, inPause]);

  // Wechsel der Phase, Ende der Lernzeit und tiefe Batterie meldet Turny, wie im Mockup.
  const { melden } = props;
  const phase = stand.um ? "um" : stand.phase;
  const phaseVorher = useRef(phase);
  const ton = useRef(props.einstellungen.pausenton);
  ton.current = props.einstellungen.pausenton;
  const laeuft = useRef(uhr.laeuft);
  laeuft.current = uhr.laeuft;
  useEffect(() => signaltonFreigeben(), []);
  useEffect(() => {
    const vorher = phaseVorher.current;
    if (phase === vorher) return;
    phaseVorher.current = phase;
    // Ticket 470: Setzt die Person die Uhr selbst zurück, steht sie, und es bleibt still. Das Ende der Pause meldet der
    // Effekt darunter.
    if (phase === "pause" && laeuft.current) {
      if (ton.current) void signaltonSpielen("pause");
      setOffen(true);
    }
    if (phase === "um") melden(t("pomodoro.lernzeit_um_meldung"));
    else if (phase === "pause") melden(t("pomodoro.zeit_fuer_pause", { minuten: String(Math.round(stand.abschnitt.laenge / 60)) }));
  }, [phase, stand.abschnitt.laenge, melden, t]);
  // Ticket 547, entschieden am 27.12.2026 vom Gründer: Am Anfang und am Ende der Pause klappt das Fenster auf, auch wenn
  // die Person die Session verlassen hat. Der Fokus bleibt, wo er ist. Gezählt wird das Ende, weil ein Tab im Hintergrund
  // eine kurze Pause in einem Takt überspringen kann.
  const pausenVorher = useRef(uhr.pausenVorbei);
  useEffect(() => {
    if (uhr.pausenVorbei === pausenVorher.current) return;
    pausenVorher.current = uhr.pausenVorbei;
    if (ton.current) void signaltonSpielen("lernen");
    setOffen(true);
    if (!stand.um) melden(t("pomodoro.pause_vorbei"));
  }, [uhr.pausenVorbei, stand.um, melden, t]);
  // Ticket 227: Ein fertiges Stück zählt der Server für das Profil. Turny meldet es wie den Wechsel der Phase.
  const fertigeVorher = useRef(uhr.fertige);
  useEffect(() => {
    if (uhr.fertige === fertigeVorher.current) return;
    fertigeVorher.current = uhr.fertige;
    setStrickstand("fertig");
    melden(t("pomodoro.stueck_fertig"));
    void strickstueckFertig();
  }, [uhr.fertige, melden, t]);
  useEffect(() => {
    if (uhr.stueck) setStrickstand(null);
  }, [uhr.stueck]);
  // Ticket 308: Eine andere Session fängt neu an, ohne traurigen Turny. Ticket 336: Die Pause der Session führt zum Thema,
  // ohne Session. Das ist kein Wechsel, Turny bleibt traurig, bis die Person das Fenster schliesst oder weitermacht.
  const letzteSession = useRef(props.sessionId ?? null);
  useEffect(() => {
    const neu = props.sessionId ?? null;
    if (neu === null) return;
    if (letzteSession.current !== null && neu !== letzteSession.current) setStrickstand((s) => (s === "weg" ? null : s));
    letzteSession.current = neu;
  }, [props.sessionId]);

  /** Ticket 227: Ein Abbruch vor Ablauf. `neuAnfangen`: Die Restzeit des Lernblocks fängt neu an, das kostet das Stück immer. */
  function stueckVerlieren(neuAnfangen: boolean) {
    if (abbrechen(uhr, plan, neuAnfangen) === uhr) return;
    setUhr((u) => ({ ...u, stueck: null }));
    if (!props.einstellungen.stricken) return;
    setStrickstand("weg");
    // Ticket 338, entschieden am 21.12.2026 vom Gründer: Bei jedem Abbruch geht das Fenster auf, und Turny sagt es in
    // seiner Sprechblase. Die Meldung am unteren Rand fällt weg.
    setOffen(true);
  }
  const abbrueche = props.abbrueche ?? 0;
  const abbruecheVorher = useRef(abbrueche);
  useEffect(() => {
    if (abbrueche === abbruecheVorher.current) return;
    abbruecheVorher.current = abbrueche;
    stueckVerlieren(false);
    // Nur die Zahl der Abbrüche zählt. Den Stand des Stücks liest `stueckVerlieren` beim Abbruch.
  }, [abbrueche]);

  const tiefVorher = useRef(uhr.tief);
  useEffect(() => {
    if (uhr.tief === tiefVorher.current) return;
    tiefVorher.current = uhr.tief;
    if (uhr.tief) melden(t("pomodoro.tief"));
  }, [uhr.tief, melden, t]);

  function lernblockSetzen(minuten: number) {
    if (!uhr.laeuft && stand.phase === "lernen") stueckVerlieren(true);
    setLernblock(minuten);
  }

  /** Ticket 228: Lernzeit wie im Mockup, nie kürzer als die schon abgelaufene Zeit. */
  function lernzeitSetzen(minuten: number) {
    setLernzeit(lernzeitMoeglich(uhr, minuten));
  }

  function getipptUebernehmen() {
    if (getippt === null) return;
    const minuten = lernblockAus(getippt);
    setGetippt(null);
    if (minuten === null) return;
    // Ticket 228: Die getippten Minuten sind der neue Lernblock, die Lernzeit beginnt damit von vorn.
    stueckVerlieren(true);
    setLernblock(minuten);
    setUhr(vonVorn);
  }

  const session = props.session ?? null;
  const pauseHilfe = t(session?.karten ? "pomodoro.anhalten_karten_hilfe" : "pomodoro.anhalten_session_hilfe");
  /** Ticket 252: Die Pause führt zum Thema oder zur Übersicht. Das Fenster schliesst, damit es die Seite nicht verdeckt. */
  function sessionPausieren() {
    session?.pausieren();
    if (offen) schliessen();
  }
  /**
   * Das Pausezeichen im Kopf und "Anhalten" im Fenster. Ticket 308, entschieden am 21.12.2026 vom Gründer: Beide wirken
   * gleich. Strickt Turny, ist das Fenster nach dem Anhalten offen, damit die Person seine Reaktion sieht, auch wenn sie
   * im Kopf angehalten hat. Startet sie wieder, ist Turny nicht mehr traurig.
   */
  function startenAnhalten() {
    const anhalten = uhr.laeuft;
    // Ticket 231: Anhalten mit dem Pausezeichen vor Ablauf des Lernblocks ist ein Abbruch, ausser die Batterie ist tief.
    if (anhalten && stand.phase === "lernen") stueckVerlieren(false);
    // Ticket 252: Das Pausezeichen unterbricht auch die laufende Session und führt zu ihrem Thema oder zur Übersicht.
    if (anhalten && session?.laeuft) {
      session.pausieren();
      if (!props.einstellungen.stricken && offen) schliessen();
    }
    if (anhalten && props.einstellungen.stricken && !offen) setOffen(true);
    if (!anhalten && strickstand === "weg") setStrickstand(null);
    getipptUebernehmen();
    // Ticket 327: "Weiter" ausserhalb der Session führt zurück in die zuletzt geöffnete. Das Fenster schliesst, damit es
    // die Session nicht verdeckt, wie bei der Pause.
    if (!anhalten && !stand.um && (uhr.vergangen > 0 || props.zurSessionBeiNull) && props.zurSession) {
      props.zurSession();
      if (offen) schliessen();
    }
    setUhr((u) => umschalten(u, plan));
  }

  /** Ticket 547, entschieden am 27.12.2026 vom Gründer: zurück zum Standard, 90 Minuten Lernzeit, 25 Lernblock, 5 Pause. */
  function zuruecksetzen() {
    stueckVerlieren(true);
    setGetippt(null);
    setLernzeit(PLAN_START.lernzeit);
    setLernblock(PLAN_START.lernblock);
    if (pause !== PLAN_START.pause) props.aendern({ pomodoroPause: PLAN_START.pause });
    setUhr((u) => ({ ...vonVorn(u), laeuft: false }));
  }

  const istPause = !stand.um && stand.phase === "pause";
  const minutenNoch = { minuten: String(Math.ceil(stand.rest / 60)) };
  const stricken = props.einstellungen.stricken;
  function blasentext(): string {
    if (fragt) return t("pomodoro.energiefrage");
    if (stand.um) return t("pomodoro.lernzeit_um");
    if (istPause) {
      const p = t(uhr.laeuft ? "pomodoro.nachricht.pause" : "pomodoro.nachricht.pause_angehalten", minutenNoch);
      return stricken && strickstand === "fertig" ? `${t("pomodoro.blase.fertig")} ${p}` : p;
    }
    if (raetZurPause(uhr)) return t("pomodoro.tief");
    if (stricken && strickstand === "weg") return t("pomodoro.blase.weg");
    if (stricken && strickstand === "fertig") return t("pomodoro.blase.fertig");
    if (stricken && uhr.stueck) return t("pomodoro.strickt");
    return t("pomodoro.nachricht.lernen");
  }
  const blase = blasentext();
  const wortId = "pomodoro-energie-wort";
  const jetzt = Date.now();
  const pausenzeit = stand.naechstePause && (
    <>
      <TassenSymbol />
      {uhrzeit(jetzt + (stand.naechstePause.start - uhr.vergangen) * 1000)}
    </>
  );
  const dauer =
    lernzeit >= 60
      ? lernzeit % 60
        ? t("pomodoro.stunden_minuten", { h: String(Math.floor(lernzeit / 60)), m: String(lernzeit % 60) })
        : t("pomodoro.stunden", { h: String(lernzeit / 60) })
      : t("pomodoro.minuten_kurz", { minuten: String(lernzeit) });
  // Ticket 228: Turnys Figur zeigt, was er mit seinem Strickstück tut.
  const figur: Figur = !stricken
    ? "aus"
    : strickstand === "weg"
      ? "traurig"
      : strickstand === "fertig"
        ? "fertig"
        : strickt && uhr.laeuft && !istPause && !stand.um
          ? "strickt"
          : "ruht";
  const anteil = uhr.stueck ? Math.min(uhr.stueck.gestrickt, uhr.stueck.ziel) / uhr.stueck.ziel : 0;
  const figurText =
    stricken && uhr.stueck
      ? { name: t("pomodoro.strickstueck"), stand: t("pomodoro.strickstueck_stand", { prozent: String(Math.floor(anteil * 100)) }) }
      : null;

  return (
    <>
      {atmen && (
        <Atemuebung
          meldung={istPause ? null : t("pomodoro.pause_vorbei")}
          weiter={t("planmodus.weiter")}
          schliessen={() => {
            setAtmen(false);
          }}
        />
      )}
      <div className="pomodoro">
        <button
          type="button"
          className="pomodoro-kopf"
          aria-label={t("pomodoro.oeffnen")}
          title={t(istPause ? "pomodoro.tipp.pause" : "pomodoro.tipp.lernen")}
          aria-expanded={offen}
          onClick={() => {
            if (offen) selbstSchliessen();
            else setOffen(true);
          }}
        >
          <svg ref={kopfRef} width="20" height="12" viewBox="0 -4 120 68" aria-hidden="true">
            <path d="M0 0 H120 A60 60 0 0 1 0 0 Z" fill="#00A676" />
            <circle cx="44" cy="22" r="7" fill="#0F2E27" />
            <circle cx="76" cy="22" r="7" fill="#0F2E27" />
            <path d="M51 36 Q60 44 69 36" fill="none" stroke="#0F2E27" strokeWidth="5" strokeLinecap="round" />
          </svg>
        </button>
        {zeitSichtbar && (
          <>
            {uhr.laeuft ? (
              <span className="pomodoro-zeit" role="timer" aria-label={t("pomodoro.timer")}>
                {mmss(stand.rest)}
              </span>
            ) : (
              <input
                className="pomodoro-zeit"
                aria-label={t("pomodoro.minuten")}
                title={t("pomodoro.minuten")}
                inputMode="numeric"
                value={getippt ?? mmss(stand.rest)}
                onFocus={(e) => {
                  e.currentTarget.select();
                }}
                onChange={(e) => {
                  setGetippt(e.target.value);
                }}
                onBlur={getipptUebernehmen}
                onKeyDown={(e) => {
                  if (e.key === "Enter") getipptUebernehmen();
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  setGetippt(null);
                }}
              />
            )}
            {istPause && <span className="pomodoro-pause">{t("pomodoro.pause")}</span>}
            <button
              type="button"
              className="pomodoro-knopf"
              aria-label={t(uhr.laeuft ? "pomodoro.anhalten" : "pomodoro.starten")}
              title={uhr.laeuft && session?.laeuft ? pauseHilfe : t("pomodoro.starten_anhalten")}
              onClick={startenAnhalten}
            >
              {uhr.laeuft ? "❚❚" : "▶"}
            </button>
          </>
        )}
      </div>
      {offen &&
        createPortal(
          <div ref={fensterRef} className={fragt ? "pomodoro-fenster fragt" : "pomodoro-fenster"} role="dialog" aria-label={t("pomodoro.titel")}>
            <div className="pomodoro-turny">
              <TurnyFigur svgRef={figurRef} zustand={figur} anteil={anteil} beschriftung={figurText} />
              <span className="pomodoro-blase">{blase}</span>
              <button
                type="button"
                className="symbol"
                aria-label={t(zeitSichtbar ? "pomodoro.zeit_ausblenden" : "pomodoro.zeit_anzeigen")}
                title={t(zeitSichtbar ? "pomodoro.zeit_ausblenden" : "pomodoro.zeit_anzeigen")}
                onClick={() => {
                  localStorage.setItem(ZEIT_SPEICHER, zeitSichtbar ? "aus" : "an");
                  setZeitSichtbar(!zeitSichtbar);
                }}
              >
                <Icon name={zeitSichtbar ? "visibility_off" : "visibility"} groesse={19} />
              </button>
              <button type="button" className="symbol" aria-label={t("pomodoro.schliessen")} title={t("pomodoro.schliessen")} onClick={selbstSchliessen}>
                ×
              </button>
            </div>
            {istPause && (
              <Pausenideen
                atmen={() => {
                  setAtmen(true);
                }}
              />
            )}
            <div className="pomodoro-energie">
              <div className="pomodoro-zeile">
                <span className="pomodoro-marke wachsen" title={t("pomodoro.energie.hilfe")}>
                  {t("pomodoro.energie")}
                  <InfoSymbol />
                </span>
                <span id={wortId} className="pomodoro-wort">
                  {t(energieWort(uhr.energie))}
                </span>
              </div>
              <div className="pomodoro-akku">
                <div className="pomodoro-batterie" role="group" aria-label={t("pomodoro.energie")} aria-describedby={wortId}>
                  {STUFEN.map((stufe) => {
                    const fuellung = Math.max(0, Math.min(1, (uhr.energie - (stufe - 1) * 20) / 20)) * 100;
                    return (
                      <button
                        key={stufe}
                        type="button"
                        className="pomodoro-zelle"
                        aria-label={`${String(stufe * 20)} %`}
                        title={`${String(stufe * 20)} %`}
                        onClick={() => {
                          energieAntippen(stufe);
                        }}
                      >
                        <span style={{ width: `${String(fuellung)}%`, background: energieFarbe(uhr.energie) }} />
                      </button>
                    );
                  })}
                </div>
                <span className="pomodoro-pol" />
              </div>
            </div>
            <div className="pomodoro-lernzeit" role="group" aria-label={t("pomodoro.lernzeit")}>
              <div className="pomodoro-zeile">
                <span className="pomodoro-marke wachsen">{t("pomodoro.lernzeit")}</span>
                <button
                  type="button"
                  className="pomodoro-schritt"
                  aria-label={t("pomodoro.lernzeit_weniger")}
                  title={t("pomodoro.lernzeit_weniger")}
                  onClick={() => {
                    lernzeitSetzen(lernzeit - LERNZEIT_SCHRITT);
                  }}
                >
                  −
                </button>
                <span className="pomodoro-gesamt">{dauer}</span>
                <button
                  type="button"
                  className="pomodoro-schritt"
                  aria-label={t("pomodoro.lernzeit_mehr")}
                  title={t("pomodoro.lernzeit_mehr")}
                  onClick={() => {
                    lernzeitSetzen(lernzeit + LERNZEIT_SCHRITT);
                  }}
                >
                  +
                </button>
              </div>
              <div className="pomodoro-balken" aria-hidden="true">
                {stand.abschnitte.map((a) => (
                  <span key={a.start} className={a.phase} style={{ flex: a.laenge }}>
                    <span style={{ width: `${String(Math.max(0, Math.min(1, (uhr.vergangen - a.start) / a.laenge)) * 100)}%` }} />
                  </span>
                ))}
              </div>
              <div className="pomodoro-zeitmarken">
                {stand.naechstePause && (
                  <span
                    className="pomodoro-zeitmarke"
                    style={{ left: `${String((stand.naechstePause.start / stand.ende) * 100)}%` }}
                    title={t("pomodoro.naechste_pause")}
                  >
                    <span className="strich" />
                    <span className="zeit">{pausenzeit}</span>
                  </span>
                )}
                <span className="pomodoro-zeitmarke ende" title={t("pomodoro.ende")}>
                  <span className="strich" />
                  <span className="zeit">
                    <FlaggenSymbol />
                    {uhrzeit(jetzt + (stand.ende - uhr.vergangen) * 1000)}
                  </span>
                </span>
              </div>
              <div className="pomodoro-einstellen">
                <Stellrad
                  farbe="lernen"
                  name={t("pomodoro.lernen")}
                  wert={t("pomodoro.minuten_kurz", { minuten: String(lernblock) })}
                  weniger={{ text: t("pomodoro.lernen_weniger"), tun: () => { lernblockSetzen(Math.max(LERNBLOCK_SCHRITT, lernblock - LERNBLOCK_SCHRITT)); } }}
                  mehr={{ text: t("pomodoro.lernen_mehr"), tun: () => { lernblockSetzen(Math.min(LERNBLOCK_MAX, lernblock + LERNBLOCK_SCHRITT)); } }}
                />
                <Stellrad
                  farbe="pause"
                  name={t("pomodoro.pause")}
                  wert={t("pomodoro.minuten_kurz", { minuten: String(pause) })}
                  weniger={{ text: t("pomodoro.pause_weniger"), tun: () => { props.aendern({ pomodoroPause: Math.max(POMODORO_PAUSE_MIN, pause - 1) }); } }}
                  mehr={{ text: t("pomodoro.pause_mehr"), tun: () => { props.aendern({ pomodoroPause: Math.min(POMODORO_PAUSE_MAX, pause + 1) }); } }}
                />
              </div>
            </div>
            {strickt && uhr.laeuft && stand.fristRest > 0 && (
              <span className="pomodoro-frist" role="note">
                {t("pomodoro.frist", { sekunden: String(stand.fristRest) })}
              </span>
            )}
            {abschlussFrage && session?.abschliessbar ? (
              <div className="pomodoro-abschluss" role="dialog" aria-label={t("abschluss.frage")}>
                <strong className="klein">{t("abschluss.frage")}</strong>
                <span className="klein">{t("abschluss.frage_text")}</span>
                <div className="pomodoro-knoepfe">
                  <span className="wachsen" />
                  <button
                    type="button"
                    className="pomodoro-zuruecksetzen"
                    onClick={() => {
                      setAbschlussFrage(false);
                    }}
                  >
                    {t("abschluss.zurueck")}
                  </button>
                  <button
                    type="button"
                    className="pomodoro-abschliessen"
                    onClick={() => {
                      session.abschliessen();
                      schliessen();
                    }}
                  >
                    {t("abschluss.abschliessen")}
                  </button>
                </div>
              </div>
            ) : (
              <div className={session?.abschliessbar ? "pomodoro-knoepfe eng" : "pomodoro-knoepfe"}>
                <button
                  type="button"
                  className="pomodoro-zuruecksetzen"
                  aria-label={t("pomodoro.zuruecksetzen")}
                  title={t("pomodoro.zuruecksetzen_hilfe")}
                  onClick={zuruecksetzen}
                >
                  <span aria-hidden="true">↺</span>
                  {/* Ticket 252: Neben "Abschliessen" bleibt nur das Zeichen, sonst passen die drei Knöpfe nicht in die Zeile. */}
                  {!session?.abschliessbar && t("pomodoro.zuruecksetzen")}
                </button>
                {session?.abschliessbar && (
                  <button
                    type="button"
                    className="pomodoro-abschliessen"
                    title={t("abschluss.abschliessen_hilfe")}
                    onClick={() => {
                      setAbschlussFrage(true);
                    }}
                  >
                    {t("abschluss.abschliessen")}
                  </button>
                )}
                <button
                  type="button"
                  className="pomodoro-start"
                  title={uhr.laeuft && session?.laeuft ? pauseHilfe : undefined}
                  onClick={startenAnhalten}
                >
                  <span aria-hidden="true">{uhr.laeuft ? "❚❚" : "▶"}</span>
                  {t(stand.um ? "pomodoro.neu_starten" : uhr.laeuft ? "pomodoro.anhalten" : uhr.vergangen === 0 ? "pomodoro.starten" : "pomodoro.weiter")}
                </button>
              </div>
            )}
            {session?.laeuft && !uhr.laeuft && !abschlussFrage && (
              <button type="button" className="pomodoro-session-pause" title={pauseHilfe} onClick={sessionPausieren}>
                <Icon name="pause" groesse={15} />
                {t(session.karten ? "pomodoro.karten_pausieren" : "pomodoro.session_pausieren")}
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Kleine Zeichen wie die Material Symbols im Mockup: info, coffee und flag. */
function InfoSymbol() {
  return (
    <svg className="pomodoro-info" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 11 V17 M12 7.5 V8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function TassenSymbol() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8 H17 V14 A5 5 0 0 1 12 19 H9 A5 5 0 0 1 4 14 Z M17 9.5 H19 A2.5 2.5 0 0 1 19 14.5 H17 M4 21.5 H18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function FlaggenSymbol() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 21 V4 H15 L16 6 H20 V15 H14 L13 13 H6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

/** Eine Zeile mit Farbe, Name, − und + wie unter "Lernzeit" im Mockup. */
function Stellrad(props: {
  farbe: Phase;
  name: string;
  wert: string;
  weniger: { text: string; tun: () => void };
  mehr: { text: string; tun: () => void };
}) {
  return (
    <span className="pomodoro-stellrad">
      <span className="name">
        <span className={`pomodoro-farbe ${props.farbe}`} />
        {props.name}
      </span>
      <button type="button" aria-label={props.weniger.text} title={props.weniger.text} onClick={props.weniger.tun}>
        −
      </button>
      <strong>{props.wert}</strong>
      <button type="button" aria-label={props.mehr.text} title={props.mehr.text} onClick={props.mehr.tun}>
        +
      </button>
    </span>
  );
}
