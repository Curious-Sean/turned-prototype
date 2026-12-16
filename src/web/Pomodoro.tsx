import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { POMODORO_PAUSE_MAX, POMODORO_PAUSE_MIN } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { befindenSenden, strickstueckFertig } from "./api";
import { useEnergiefrage } from "./energiefrage";
import { useT } from "./sprache";

/** Die Pausenlänge, eine Einstellung der Person (Ticket 37). Sie steht auch im Fenster "Einstellungen" (Ticket 40). */
export interface Zeiteinstellungen {
  pomodoroPause: number;
  /** Ticket 227: "Turny strickt" in den Einstellungen. */
  stricken: boolean;
}

// Startwerte und Kurve der Lernzeit-Batterie ohne Evidenz (04-oberflaeche.md, 06-offene-punkte.md), wie im Mockup.
/** Lernblock in Minuten zu Beginn. Die Person tippt eine andere Zahl in den Timer oder stellt sie mit − und +. */
const LERNBLOCK_START = 25;
const LERNBLOCK_MIN = 1;
const LERNBLOCK_MAX = 120;
/** Schritt von − und + beim Lernblock im Fenster. */
const LERNBLOCK_SCHRITT = 5;
const ENERGIE_START = 80;
/** Die Batterie sinkt beim Lernen um 0,5 % pro Minute und lädt in der Pause um 2 % pro Minute. */
const SINKT_PRO_SEKUNDE = 1 / 120;
const LAEDT_PRO_SEKUNDE = 1 / 30;
/** Unter diesem Stand rät Turny zur Pause. Erst ab `WIEDER_GUT` rät er beim nächsten Absinken erneut. */
const TIEF = 25;
const WIEDER_GUT = 40;
const STUFEN = [1, 2, 3, 4, 5] as const;

type Phase = "lernen" | "pause";

/** Ticket 228: Lernzeit zu Beginn in Minuten, wie im Mockup. − und + ändern sie um 15 Minuten, bis 4 Stunden. */
const LERNZEIT_START = 90;
const LERNZEIT_SCHRITT = 15;
const LERNZEIT_MAX = 240;

/** Ticket 228: ein Lernblock oder eine Pause der Lernzeit, in Sekunden ab ihrem Anfang. Wie `segsOf` im Mockup. */
interface Abschnitt {
  phase: Phase;
  start: number;
  laenge: number;
}

/** Teilt die Lernzeit in Lernblöcke und Pausen. Der letzte Abschnitt endet mit der Lernzeit, auch mitten im Block. */
function abschnitte(lernzeit: number, lernblock: number, pause: number): Abschnitt[] {
  const ende = lernzeit * 60;
  const liste: Abschnitt[] = [];
  let t = 0;
  while (t < ende) {
    const lernen = Math.min(lernblock * 60, ende - t);
    liste.push({ phase: "lernen", start: t, laenge: lernen });
    t += lernen;
    if (t >= ende) break;
    const p = Math.min(pause * 60, ende - t);
    liste.push({ phase: "pause", start: t, laenge: p });
    t += p;
  }
  return liste;
}

function abschnittBei(liste: Abschnitt[], sekunde: number): Abschnitt {
  return liste.find((a) => sekunde >= a.start && sekunde < a.start + a.laenge) ?? (liste[liste.length - 1] as Abschnitt);
}

/**
 * Ticket 227: Turnys angefangenes Strickstück. `ziel`: die Restzeit des Lernblocks beim Anfang, in Sekunden. So ist das
 * Stück mit dem Ende des Lernblocks fertig, auch wenn Turny nach einem Abbruch mitten im Block neu angefangen hat.
 */
interface Stueck {
  gestrickt: number;
  ziel: number;
}

/** Was Turny im Fenster zuletzt mit seinem Strickstück erlebt hat, bis er ein neues anfängt. */
type Strickstand = "fertig" | "weg" | null;

interface Uhr {
  /** Ticket 228: abgelaufene Sekunden der Lernzeit. Phase und Restzeit folgen daraus. */
  vergangen: number;
  laeuft: boolean;
  /** Energie in Prozent, 0 bis 100. */
  energie: number;
  /** Turny hat zur Pause geraten, seit die Batterie tief ist. */
  tief: boolean;
  /** Ticket 227: Turnys angefangenes Strickstück, null ohne. */
  stueck: Stueck | null;
  /** Ticket 227: fertige Strickstücke seit dem Laden der Seite. Jede Erhöhung meldet ein Stück an den Server. */
  fertige: number;
}

/** Wo die Lernzeit steht: Phase und Sekunden bis zu ihrem Ende. `um`: Die Lernzeit ist abgelaufen. */
interface Stand {
  phase: Phase;
  rest: number;
  um: boolean;
  abschnitt: Abschnitt;
}

function standVon(vergangen: number, liste: Abschnitt[]): Stand {
  const abschnitt = abschnittBei(liste, vergangen);
  const ende = abschnitt.start + abschnitt.laenge;
  const um = vergangen >= ende && abschnitt === liste[liste.length - 1];
  return { phase: abschnitt.phase, rest: um ? 0 : ende - vergangen, um, abschnitt };
}

/** Ticket 227: Die Batterie ist tief, und Turny rät zur Pause. Dann behält Turny bei einem Abbruch seine Arbeit. */
function istTief(u: Uhr): boolean {
  return u.tief || u.energie < TIEF;
}

/**
 * Eine Sekunde weiter: Die Batterie sinkt oder lädt, am Ende eines Abschnitts beginnt der nächste, am Ende der Lernzeit
 * hält die Uhr an. Ticket 227: `strickt`, Turny strickt in dieser Sekunde. Endet der Lernblock mit einem angefangenen
 * Stück, ist es fertig.
 */
function sekundeWeiter(u: Uhr, liste: Abschnitt[], strickt: boolean): Uhr {
  const jetzt = standVon(u.vergangen, liste);
  if (jetzt.um) return { ...u, laeuft: false };
  const vergangen = u.vergangen + 1;
  const danach = standVon(vergangen, liste);
  const lernt = jetzt.phase === "lernen";
  const energie = Math.max(0, Math.min(100, u.energie + (lernt ? -SINKT_PRO_SEKUNDE : LAEDT_PRO_SEKUNDE)));
  const tief = energie >= WIEDER_GUT ? false : u.tief || (danach.phase === "lernen" && !danach.um && energie < TIEF);
  const angefangen = strickt && lernt ? (u.stueck ?? { gestrickt: 0, ziel: jetzt.rest }) : u.stueck;
  const weiter = angefangen && strickt && lernt ? { ...angefangen, gestrickt: angefangen.gestrickt + 1 } : angefangen;
  // Ohne Stricken, etwa ausserhalb einer Session, endet ein ruhendes Stück mit dem Lernblock still.
  const blockEnde = lernt && (danach.um || danach.abschnitt !== jetzt.abschnitt);
  const fertig = weiter !== null && blockEnde && strickt;
  return {
    ...u,
    vergangen,
    laeuft: !danach.um,
    energie,
    tief,
    stueck: blockEnde ? null : weiter,
    fertige: u.fertige + (fertig ? 1 : 0),
  };
}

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
  if (energie < 20) return "#DC2626";
  if (energie < 40) return "#E0A030";
  return "#00A676";
}

/**
 * Pomodoro mit Lernzeit-Batterie in der oberen Leiste, Ticket 37 (04-oberflaeche.md, "Timer und Energie"). Der Timer
 * startet, sobald die Person in einer Session lernt (`lernt`), und stoppt beim Verlassen oder Unterbrechen. Solange er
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
   * Ticket 227: zählt jeden Abbruch der Person in einer Session: "Unterbrechen", "Abschliessen" und Verlassen. Jede
   * Erhöhung kostet Turny sein angefangenes Strickstück, ausser die Batterie ist tief. Das Anhalten mit dem
   * Pausezeichen (Ticket 231) zählt der Pomodoro selbst.
   */
  abbrueche?: number;
}) {
  const t = useT();
  const pause = props.einstellungen.pomodoroPause;
  const [lernblock, setLernblock] = useState(LERNBLOCK_START);
  const [lernzeit, setLernzeit] = useState(LERNZEIT_START);
  const [uhr, setUhr] = useState<Uhr>({
    vergangen: 0,
    laeuft: false,
    energie: ENERGIE_START,
    tief: false,
    stueck: null,
    fertige: 0,
  });
  const [strickstand, setStrickstand] = useState<Strickstand>(null);
  // Ticket 227: Turny strickt, solange der Pomodoro in einer Session im Lernblock läuft und das Stricken an ist.
  const strickt = props.einstellungen.stricken && props.lernt;
  const [offen, setOffen] = useState(false);
  /** Der getippte Text im Timer, solange die Person tippt. */
  const [getippt, setGetippt] = useState<string | null>(null);
  /** Turny stellt im Fenster gerade die Energiefrage, unbeantwortet. */
  const [fragt, setFragt] = useState(false);
  /** Die Energiefrage hat das Fenster geöffnet, nicht die Person: Dann schliesst es mit Turnys Antwort. */
  const vonFrageGeoeffnet = useRef(false);
  const fensterRef = useRef<HTMLDivElement>(null);
  const figurRef = useRef<SVGSVGElement>(null);
  const kopfRef = useRef<SVGSVGElement>(null);
  const energiefrage = useEnergiefrage();
  const liste = abschnitte(lernzeit, lernblock, pause);
  const stand = standVon(uhr.vergangen, liste);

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
    vonFrageGeoeffnet.current = false;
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
    setUhr((u) => ({ ...u, energie: stufe * 20, tief: false }));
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
    setUhr((u) => ({ ...u, laeuft: props.lernt, vergangen: props.lernt && standVon(u.vergangen, liste).um ? 0 : u.vergangen }));
    // Nur der Wechsel von `lernt` zählt.
  }, [props.lernt]);

  useEffect(() => {
    if (!uhr.laeuft) return;
    const takt = window.setInterval(() => {
      setUhr((u) => sekundeWeiter(u, abschnitte(lernzeit, lernblock, pause), strickt));
    }, 1000);
    return () => {
      window.clearInterval(takt);
    };
  }, [uhr.laeuft, lernzeit, lernblock, pause, strickt]);

  const pauseMelden = props.pause;
  const inPause = uhr.laeuft && stand.phase === "pause";
  useEffect(() => {
    pauseMelden?.(inPause);
  }, [pauseMelden, inPause]);

  // Wechsel der Phase, Ende der Lernzeit und tiefe Batterie meldet Turny, wie im Mockup.
  const { melden } = props;
  const phase = stand.um ? "um" : stand.phase;
  const phaseVorher = useRef(phase);
  useEffect(() => {
    const vorher = phaseVorher.current;
    if (phase === vorher) return;
    phaseVorher.current = phase;
    if (phase === "um") melden(t("pomodoro.lernzeit_um_meldung"));
    else if (phase === "pause") melden(t("pomodoro.zeit_fuer_pause", { minuten: String(Math.round(stand.abschnitt.laenge / 60)) }));
    else if (vorher === "pause") melden(t("pomodoro.pause_vorbei"));
  }, [phase, stand.abschnitt.laenge, melden, t]);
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

  /** Ticket 227: Ein Abbruch vor Ablauf. Bei tiefer Batterie behält Turny seine Arbeit, ausser die Restzeit fängt neu an. */
  function stueckVerlieren(auchBeiTief: boolean) {
    if (!uhr.stueck || (!auchBeiTief && istTief(uhr))) return;
    setUhr((u) => ({ ...u, stueck: null }));
    if (!props.einstellungen.stricken) return;
    setStrickstand("weg");
    melden(t("pomodoro.stueck_weg"));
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
    const mindestens = Math.ceil((uhr.vergangen + 60) / (LERNZEIT_SCHRITT * 60)) * LERNZEIT_SCHRITT;
    setLernzeit(Math.min(LERNZEIT_MAX, Math.max(LERNZEIT_SCHRITT, mindestens, minuten)));
  }

  function getipptUebernehmen() {
    if (getippt === null) return;
    const minuten = Number(getippt.trim().split(":")[0]);
    setGetippt(null);
    if (!Number.isInteger(minuten) || minuten < LERNBLOCK_MIN || minuten > LERNBLOCK_MAX) return;
    // Ticket 228: Die getippten Minuten sind der neue Lernblock, die Lernzeit beginnt damit von vorn.
    stueckVerlieren(true);
    setLernblock(minuten);
    setUhr((u) => ({ ...u, vergangen: 0 }));
  }

  function umschalten() {
    // Ticket 231: Anhalten mit dem Pausezeichen vor Ablauf des Lernblocks ist ein Abbruch, ausser die Batterie ist tief.
    if (uhr.laeuft && stand.phase === "lernen") stueckVerlieren(false);
    getipptUebernehmen();
    setUhr((u) => (standVon(u.vergangen, liste).um ? { ...u, vergangen: 0, laeuft: true } : { ...u, laeuft: !u.laeuft }));
  }

  function zuruecksetzen() {
    stueckVerlieren(true);
    setUhr((u) => ({ ...u, vergangen: 0, laeuft: false }));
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
    if (uhr.energie < TIEF) return t("pomodoro.tief");
    if (stricken && strickstand === "weg") return t("pomodoro.blase.weg");
    if (stricken && strickstand === "fertig") return t("pomodoro.blase.fertig");
    if (stricken && uhr.stueck) return t("pomodoro.strickt");
    return t("pomodoro.nachricht.lernen");
  }
  const blase = blasentext();
  const wortId = "pomodoro-energie-wort";
  const jetzt = Date.now();
  const naechstePause = !stand.um && stand.phase === "lernen" ? liste.find((a) => a.phase === "pause" && a.start > uhr.vergangen) : undefined;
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
      <div className="pomodoro">
        <button
          type="button"
          className="pomodoro-kopf"
          aria-label={t("pomodoro.oeffnen")}
          title={t(istPause ? "pomodoro.tipp.pause" : "pomodoro.tipp.lernen")}
          aria-expanded={offen}
          onClick={() => {
            if (offen) schliessen();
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
              if (e.key === "Escape") setGetippt(null);
            }}
          />
        )}
        {istPause && <span className="pomodoro-pause">{t("pomodoro.pause")}</span>}
        <button
          type="button"
          className="pomodoro-knopf"
          aria-label={t(uhr.laeuft ? "pomodoro.anhalten" : "pomodoro.starten")}
          title={t("pomodoro.starten_anhalten")}
          onClick={umschalten}
        >
          {uhr.laeuft ? "❚❚" : "▶"}
        </button>
      </div>
      {offen &&
        createPortal(
          <div ref={fensterRef} className={fragt ? "pomodoro-fenster fragt" : "pomodoro-fenster"} role="dialog" aria-label={t("pomodoro.titel")}>
            <div className="pomodoro-turny">
              <TurnyFigur svgRef={figurRef} zustand={figur} anteil={anteil} beschriftung={figurText} />
              <span className="pomodoro-blase">{blase}</span>
              <button type="button" className="symbol" aria-label={t("pomodoro.schliessen")} title={t("pomodoro.schliessen")} onClick={schliessen}>
                ×
              </button>
            </div>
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
                {liste.map((a) => (
                  <span key={a.start} className={a.phase} style={{ flex: a.laenge }}>
                    <span style={{ width: `${String(Math.max(0, Math.min(1, (uhr.vergangen - a.start) / a.laenge)) * 100)}%` }} />
                  </span>
                ))}
              </div>
              <div className="pomodoro-zeitmarken">
                {naechstePause && (
                  <span
                    className="pomodoro-zeitmarke"
                    style={{ left: `${String((naechstePause.start / (lernzeit * 60)) * 100)}%` }}
                    title={t("pomodoro.naechste_pause")}
                  >
                    <span className="strich" />
                    <span className="zeit">
                      <TassenSymbol />
                      {uhrzeit(jetzt + (naechstePause.start - uhr.vergangen) * 1000)}
                    </span>
                  </span>
                )}
                <span className="pomodoro-zeitmarke ende" title={t("pomodoro.ende")}>
                  <span className="strich" />
                  <span className="zeit">
                    <FlaggenSymbol />
                    {uhrzeit(jetzt + (lernzeit * 60 - uhr.vergangen) * 1000)}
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
            <div className="pomodoro-knoepfe">
              <button type="button" className="pomodoro-zuruecksetzen" onClick={zuruecksetzen}>
                <span aria-hidden="true">↺</span>
                {t("pomodoro.zuruecksetzen")}
              </button>
              <button type="button" className="pomodoro-start" onClick={umschalten}>
                <span aria-hidden="true">{uhr.laeuft ? "❚❚" : "▶"}</span>
                {t(stand.um ? "pomodoro.neu_starten" : uhr.laeuft ? "pomodoro.anhalten" : uhr.vergangen === 0 ? "pomodoro.starten" : "pomodoro.weiter")}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Ticket 228: Was Turnys Figur zeigt. "aus": Stricken in den Einstellungen aus, Turny wie im Mockup. */
type Figur = "aus" | "strickt" | "ruht" | "fertig" | "traurig";

/** Ticket 228: Reihen des Strickstücks, wenn es fertig ist. Jede Reihe ist 8 Einheiten hoch. */
const REIHEN = 8;

/**
 * Turny mit Kopf und Körper im Fenster, wie `#lbTurny` im Mockup. Den Körper blendet der Flug ein und aus. Ticket 228:
 * Mit dem Stricken wachsen Arme aus dem mittleren Teil und halten zwei Nadeln vor dem Körper, daran hängt das
 * Strickstück. Es wächst mit `anteil` Reihe um Reihe. Ruhend stehen die Nadeln still und gespreizt, fertig hält Turny das
 * ganze Stück und strahlt, traurig hängen die Nadeln leer und eine Träne fällt. Die Figur liefert später der Gründer
 * (04-oberflaeche.md); Arme, Nadeln und Stück sind einfache eigene Formen, damit sie sich leicht ersetzen lassen.
 */
function TurnyFigur(props: { svgRef: React.Ref<SVGSVGElement>; zustand: Figur; anteil: number; beschriftung: { name: string; stand: string } | null }) {
  const z = props.zustand;
  // Ohne angefangenes Stück hält Turny nur die Nadeln, sobald er strickt, hängt die erste Reihe daran.
  const reihen = z === "fertig" ? REIHEN : z === "strickt" || props.beschriftung ? Math.max(1, Math.round(props.anteil * REIHEN)) : 0;
  // Ein wachsendes Stück ist für Bildschirmleser ein Fortschritt, sonst ist die Figur Schmuck.
  const vorlesen = props.beschriftung
    ? {
        role: "progressbar",
        "aria-label": props.beschriftung.name,
        "aria-valuetext": props.beschriftung.stand,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.floor(props.anteil * 100),
      }
    : { "aria-hidden": true };
  return (
    <svg
      ref={props.svgRef}
      className={`pomodoro-turny-figur ${z}`}
      width="42"
      height="65"
      viewBox="0 -2 120 186"
      {...vorlesen}
    >
      <path d="M0 0 H120 A60 60 0 0 1 0 0 Z" fill="#00A676" />
      <circle cx="44" cy="22" r="5.5" fill="#0F2E27" />
      <circle cx="76" cy="22" r="5.5" fill="#0F2E27" />
      <circle cx="46" cy="20" r="1.8" fill="#fff" />
      <circle cx="78" cy="20" r="1.8" fill="#fff" />
      <circle cx="32" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
      <circle cx="88" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
      {z === "traurig" ? (
        <>
          <path d="M53 39 Q60 32 67 39" fill="none" stroke="#0F2E27" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M80 30 Q77 37 80 40 Q83 37 80 30 Z" fill="#7CC4F0" />
        </>
      ) : z === "fertig" ? (
        <path d="M51 33 Q60 45 69 33 Z" fill="#0F2E27" stroke="#0F2E27" strokeWidth="2.5" strokeLinejoin="round" />
      ) : (
        <path d="M53 34 Q60 41 67 34" fill="none" stroke="#0F2E27" strokeWidth="3.2" strokeLinecap="round" />
      )}
      <g className="pomodoro-koerper">
        <path d="M0 120 A60 60 0 0 1 120 120 Z" fill="#00A676" />
        <path d="M0 182 A60 60 0 0 1 120 182 Z" fill="#00A676" />
        {z !== "aus" && <Strickzeug zustand={z} reihen={reihen} />}
      </g>
    </svg>
  );
}

/** Nadeln je Zustand: [links, rechts] als Linie von der Hand zur Spitze, in Einheiten der Figur. */
const NADELN: Record<Exclude<Figur, "aus">, [string, string]> = {
  strickt: ["M28 134 L78 86", "M92 134 L42 86"],
  ruht: ["M30 136 L46 82", "M90 136 L74 82"],
  fertig: ["M30 136 L46 82", "M90 136 L74 82"],
  traurig: ["M36 116 L26 168", "M84 116 L94 168"],
};

function Strickzeug(props: { zustand: Exclude<Figur, "aus">; reihen: number }) {
  const z = props.zustand;
  const [links, rechts] = NADELN[z];
  return (
    <g className="pomodoro-strickzeug">
      {props.reihen > 0 && (
        <g className="pomodoro-stueck">
          <rect x="32" y="102" width="56" height={props.reihen * 8 + 3} rx="3" fill="#E07A5F" />
          {Array.from({ length: props.reihen }, (_, r) => (
            <path
              key={r}
              d={Array.from({ length: 4 }, (_, m) => `M${String(34 + m * 13)} ${String(104 + r * 8)} l6.5 6 l6.5 -6`).join(" ")}
              fill="none"
              stroke="#F6C1A8"
              strokeWidth="2.6"
              strokeLinejoin="round"
            />
          ))}
        </g>
      )}
      {z === "traurig" && <path d="M60 150 q-6 6 0 12 q6 6 0 12" fill="none" stroke="#E07A5F" strokeWidth="3" strokeLinecap="round" />}
      <g stroke="#7A4A1F" strokeWidth="6" strokeLinecap="round">
        <path className="pomodoro-nadel links" d={links} />
        <path className="pomodoro-nadel rechts" d={rechts} />
      </g>
      {/* Die Arme wachsen aus dem mittleren Teil, ein Schatten grenzt sie vom Rumpf ab. */}
      <g fill="none" strokeLinecap="round">
        <path d="M8 100 Q18 126 38 124" stroke="#00835C" strokeWidth="16" transform="translate(0 2)" />
        <path d="M112 100 Q102 126 82 124" stroke="#00835C" strokeWidth="16" transform="translate(0 2)" />
        <path d="M8 100 Q18 126 38 124" stroke="#12B886" strokeWidth="13" />
        <path d="M112 100 Q102 126 82 124" stroke="#12B886" strokeWidth="13" />
      </g>
      {z === "fertig" && <path d="M104 70 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 Z" fill="#F2C14E" />}
    </g>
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
