import { useEffect, useRef, useState } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { useT } from "./sprache";
import { AblaufLink } from "./Ablaeufe";
import { Icon } from "./Icon";
import { alsGesehen, type HinweisId } from "./Hinweise";
import { AUSZUEGE, auszugDateiname } from "../shared/probe-pdfs";
import type { Dokument } from "../shared/schemas";
import { lernzielplanLaden } from "./api";

/**
 * Ticket 493, entschieden am 25.12.2026 vom Gründer: Die Demo führt eine neue Person einmal durch den Hauptablauf, vom
 * Thema über Session und Lernen mit dem echten Turny bis zum Abschliessen, dann kurz durch das Organisatorische. Vorlage
 * ist die Tour aus Ticket 226: Jede Station zeigt auf ein echtes Element, dunkelt den Rest ab und wartet, bis die Person
 * die Aufgabe getan hat. Klicks neben das Ziel fängt die Demo ab. Fehlt das Ziel, erscheint nach kurzer Zeit "Weiter".
 *
 * Die Demo liest nur die Seite, sie legt nichts an. Thema und Session legt die Person selbst über die gewöhnlichen
 * Dialoge an, darum ist das Thema der Demo ein gewöhnliches Thema. Die Station steht im Browser (`localStorage`), so geht
 * die Demo nach dem Neuladen an derselben Station weiter. Während der Demo erscheinen keine Hinweise, und was eine
 * Station erklärt, gilt als gesehener Hinweis.
 */

interface Station {
  id: string;
  /** Diese Ansicht öffnet die Demo beim Betreten der Station. */
  ansicht?: "heute";
  /** Worauf die Station zeigt. Das erste sichtbare zählt. */
  ziel: string[];
  /**
   * Ticket 643: Worauf die Person drücken soll, dorthin zeigt die Hand. Fehlt es, ist es das Ziel selbst. `null`: Es gibt
   * keine einzelne Stelle, dann ist nur das Ziel umrandet.
   */
  druck?: () => string | null;
  /** Dort darf die Person ausserdem klicken, etwa in einem Dialog, den das Ziel öffnet. */
  erlaubt?: string[];
  /** Ticket 527: Nur das reagiert auf Klicks. Fehlt die Liste, reagiert alles in `ziel` und `erlaubt`, bei einem Hinweis nur die Karte. */
  klickbar?: string[];
  /** Ohne `fertig` ist die Station ein Hinweis mit "Weiter". */
  fertig?: (basis: number) => boolean;
  /** Zahl, die beim Betreten der Station festgehalten wird, etwa die eigenen Antworten bis dahin. */
  basis?: () => number;
  /** Die Person arbeitet frei, nichts ist abgedunkelt oder gesperrt. */
  frei?: boolean;
  /** Diese Hinweise gelten mit der Station als gesehen. */
  hinweise?: HinweisId[];
  /** Die Station zeigt den Satz zur Wartezeit von Turny. */
  warten?: boolean;
  /** Ein Satz, der an den Text der Station kommt, solange das, wovon er spricht, zu sehen ist. */
  zusatz?: () => Schluessel | null;
}

const da = (sel: string) => document.querySelector(sel) !== null;
const anzahl = (sel: string) => document.querySelectorAll(sel).length;
const sichtbar = (sel: string) => [...document.querySelectorAll(sel)].some((e) => rechteck(e) !== null);

const DIALOG_THEMA = '[aria-labelledby="neues-thema-titel"]';
const DIALOG_SESSION = '[aria-labelledby="neue-session-titel"]';
const DIALOG_ABLENKUNG = '[aria-labelledby="ablenkung-titel"]';
/** Das Raster der Übersicht. Die Themenseite hat dasselbe (Ticket 570). */
export const UEBERSICHT = "main:not(.themenseite) > .start-spalten";
const THEMENSEITE = '[data-tour="themenseite"]';
/** Der Schritt im Dialog "Neues Thema": 0 Name, 1 Rahmen, 2 Material, 3 Lernziele. */
const themaSchritt = () => Number(document.querySelector(DIALOG_THEMA)?.getAttribute("data-schritt") ?? "-1");
const themaFertig = () => !da(DIALOG_THEMA) && da(THEMENSEITE);
/**
 * Nach dem Neuladen steht die Übersicht da. Dann zeigt die Station auf den Weg zurück: in der Session auf
 * "Weitermachen" im Startkasten, vor der Session auf die Karte des Themas.
 */
const WEITERMACHEN = ".startkasten .start-gross";
const THEMENKARTE = ".themenkarte";
/** Ticket 643: der Knopf, der im Dialog weiterführt. */
const HAUPT_THEMA = `${DIALOG_THEMA} .haupt`;
const HAUPT_SESSION = `${DIALOG_SESSION} .haupt`;
/** Zuerst das leere Namensfeld, dann "Weiter". */
const nameOderWeiter = () => (document.querySelector<HTMLInputElement>(`${DIALOG_THEMA} input`)?.value.trim() ? HAUPT_THEMA : `${DIALOG_THEMA} input`);
/** Eigene Antworten in der Session, im Abruf vor dem Plan und im Gespräch. */
const ANTWORTEN = ".schritt-du";

/** Der Schritt im Dialog "Neue Session": 0 Material und Lernziele, 1 Steuerung. */
const sessionSchritt = () => Number(document.querySelector(DIALOG_SESSION)?.getAttribute("data-schritt") ?? "-1");
const SESSION_LAEUFT = ".schritt, .planabruf";
const ANTWORT_REITER = '.schritt-reiter > [role="tab"]:nth-of-type(1)';
const ABGESCHLOSSEN = ".schritt[data-abschliessen], .zug-form.abschluss, .abschluss-fertig";

/** Womit die Person in der Session antwortet: "Weiss nicht", Regler, Antwortoptionen, Textfeld, Senden. */
const ANTWORT_KLICKBAR = [".schritt .zug-weiss", ".schritt .zug-regler", ".schritt .zug-option", ".schritt .zug-form .zitatfeld", ".schritt .zug .senden-knopf", ANTWORT_REITER, ".planabruf", WEITERMACHEN];
const BELEG_KLICKBAR = [".schritt button.beleg", ".beleg-ausschnitt", WEITERMACHEN];
const POMODORO_KLICKBAR = [".pomodoro-abschliessen", "body:has(.schritt) .pomodoro-kopf", WEITERMACHEN];

/** Die Demo meldet damit einen Klick, den sie abgefangen hat. Das Schaufenster zeigt dann einen Hinweis. */
export const DEMO_ABGEFANGEN = "turned-demo-abgefangen";

/** Ticket 548: Beides gilt in der App. Das Schaufenster schaltet es ab, es zeigt seine eigene Meldung. */
export const DEMO_ART = { meldung: true, rollenSperren: true };
/** So lange steht die Meldung nach einem abgefangenen Klick. */
const MELDUNG_MS = 1500;
/** Tasten, mit denen der Browser die Seite rollt. */
const ROLLTASTEN = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** Ob das Ereignis die Rollleiste trifft, etwa im Ziel. Den Hintergrund sperrt `rollenZu` (Ticket 548). */
const rollleiste = (e: Event, el: Element) => e instanceof MouseEvent && el.scrollHeight > el.clientHeight && e.offsetX >= el.clientWidth;

/**
 * Ticket 515, entschieden am 26.12.2026 vom Gründer: Jede Station verlangt eine Handlung, und ihr Text nennt nur, was
 * gerade zu sehen ist. Steht das Ziel einer Station schon nicht mehr da, weil die Person schneller war, ist sie sofort
 * fertig, etwa die Ablenkungsfrage, wenn die Person sie abgeschaltet hat.
 */
export const STATIONEN: Station[] = [
  {
    id: "start",
    ansicht: "heute",
    ziel: ['[data-tour="neu"]'],
    fertig: () => da('[data-tour="neu-thema"]') || da(DIALOG_THEMA),
    hinweise: ["thema"],
  },
  {
    id: "neuesThema",
    ziel: ['[data-tour="neu-thema"]', '[data-tour="neu"]'],
    erlaubt: ['[data-tour="neu"]'],
    fertig: () => da(DIALOG_THEMA),
  },
  { id: "thema", ziel: [DIALOG_THEMA], druck: nameOderWeiter, fertig: () => themaSchritt() >= 1 || themaFertig() },
  { id: "rahmen", ziel: [DIALOG_THEMA], druck: () => HAUPT_THEMA, fertig: () => themaSchritt() >= 2 || themaFertig() },
  { id: "material", ziel: [DIALOG_THEMA], druck: () => HAUPT_THEMA, fertig: () => themaSchritt() >= 3 || themaFertig(), warten: true },
  // Ticket 561: Hat die Person die Beispiel-PDFs abgewählt, lädt sie hier eines hoch, in einem eigenen Dialog.
  { id: "lernziele", ziel: [DIALOG_THEMA], druck: () => HAUPT_THEMA, erlaubt: ['[aria-labelledby="upload-titel"]'], fertig: themaFertig, hinweise: ["lernziele"] },
  {
    id: "session",
    ziel: ['[data-tour="neue-session"]', THEMENKARTE],
    fertig: () => da(DIALOG_SESSION) || da(DIALOG_ABLENKUNG) || da(SESSION_LAEUFT),
    hinweise: ["session"],
  },
  {
    id: "sessionWeiter",
    ziel: [DIALOG_SESSION],
    druck: () => HAUPT_SESSION,
    fertig: () => sessionSchritt() >= 1 || da(DIALOG_ABLENKUNG) || da(SESSION_LAEUFT),
  },
  {
    id: "plan",
    ziel: [DIALOG_SESSION],
    druck: () => HAUPT_SESSION,
    fertig: () => (!da(DIALOG_SESSION) && da(DIALOG_ABLENKUNG)) || da(SESSION_LAEUFT),
    warten: true,
  },
  { id: "ablenkung", ziel: [DIALOG_ABLENKUNG], druck: () => `${DIALOG_ABLENKUNG} .haupt`, fertig: () => !da(DIALOG_ABLENKUNG), warten: true },
  {
    id: "antwort",
    ziel: ['.schritt .zug[role="tabpanel"]', ".planabruf", ".schritt", WEITERMACHEN],
    druck: () => null,
    klickbar: ANTWORT_KLICKBAR,
    basis: () => anzahl(ANTWORTEN),
    fertig: (basis) => anzahl(ANTWORTEN) >= basis + 1,
    zusatz: () => (da(".sicher-regler") ? "demo.antwort.regler" : null),
    hinweise: ["antwort"],
    warten: true,
  },
  {
    id: "naechste",
    ziel: ['.schritt .zug[role="tabpanel"]', ".planabruf", ".schritt", WEITERMACHEN],
    druck: () => null,
    klickbar: ANTWORT_KLICKBAR,
    basis: () => anzahl(ANTWORTEN),
    fertig: (basis) => anzahl(ANTWORTEN) >= basis + 1,
    warten: true,
  },
  {
    id: "beleg",
    ziel: [".schritt button.beleg:not([disabled])", WEITERMACHEN],
    klickbar: BELEG_KLICKBAR,
    fertig: () => da(".beleg-ausschnitt") || da('.schritt-reiter > [role="tab"]:nth-of-type(2)[aria-selected="true"]'),
    hinweise: ["beleg"],
  },
  {
    id: "ausschnitt",
    ziel: [".beleg-ausschnitt", ".schritt button.beleg:not([disabled])", WEITERMACHEN],
    klickbar: BELEG_KLICKBAR,
    fertig: () => da('.schritt-reiter > [role="tab"]:nth-of-type(2)[aria-selected="true"]'),
  },
  {
    id: "pomodoro",
    ziel: ["body:has(.schritt) .pomodoro-kopf", WEITERMACHEN],
    fertig: () => da(".pomodoro-fenster .pomodoro-abschliessen") || da(ABGESCHLOSSEN),
    hinweise: ["abschliessen"],
  },
  {
    id: "abschliessen",
    ziel: [".pomodoro-abschliessen", "body:has(.schritt) .pomodoro-kopf", WEITERMACHEN],
    klickbar: POMODORO_KLICKBAR,
    fertig: () => da(".pomodoro-abschluss") || da(ABGESCHLOSSEN),
  },
  {
    id: "bestaetigen",
    ziel: [".pomodoro-abschluss .pomodoro-abschliessen", ".pomodoro-abschliessen", "body:has(.schritt) .pomodoro-kopf", WEITERMACHEN],
    klickbar: POMODORO_KLICKBAR,
    fertig: () => da(ABGESCHLOSSEN),
  },
  // Turny stellt oft noch eine letzte Frage, danach kommen Nacherzählung und Reibungsfrage. Die Person arbeitet frei.
  {
    id: "zurueck",
    ziel: [".zug-form.abschluss", ".schritt .zug-form", ".abschluss-fertig", ANTWORT_REITER],
    frei: true,
    fertig: () => da(".abschluss-fertig") || da(UEBERSICHT),
    // Nach dem Beleg steht oft noch der Viewer offen, dann sind Turnys Fragen im anderen Reiter.
    zusatz: () => (!sichtbar(".zug-form.abschluss, .schritt .zug-form, .abschluss-fertig") && sichtbar(ANTWORT_REITER) ? "demo.zurueck.reiter" : null),
  },
  { id: "uebersicht", ziel: [".abschluss-fertig .haupt", ".abschluss-fertig"], fertig: () => da(UEBERSICHT) },
  // Ticket 506: Die abgeschlossene Session steht in der Liste zum Nacherzählen. Hat die Person sie vorher verlassen, fehlt
  // die Liste, dann zeigt die Station auf den ganzen Kasten.
  { id: "wiederholen", ansicht: "heute", ziel: [".startkasten .uebersichtsliste", ".startkasten"], hinweise: ["wiederholen"] },
  // Ticket 529: Die Person öffnet die Seitenleiste selbst, die nächste Karte erklärt sie. "termine" schliesst sie wieder.
  { id: "leiste", ziel: ['[data-demo="leiste"]'], fertig: () => da(".leiste") },
  { id: "ordner", ziel: [".leiste .ordner-baum > :first-child", ".leiste .ordner-baum", ".leiste"], hinweise: ["ordner"] },
  { id: "termine", ansicht: "heute", ziel: [".flaeche.termine"], hinweise: ["termin"] },
];

/**
 * Entschieden am 25.12.2026 vom Gründer: Die Session der Demo behandelt den kürzesten Auszug, "Brot lagern". Liegt er im
 * Thema, wählt "Neue Session" nur ihn und die Lernziele seiner Gruppe vor, sonst bleibt die gewohnte Vorwahl.
 */
export async function demoVorwahl(themaId: string, dokumente: Dokument[]): Promise<{ dokumentIds: string[]; lernzielIds: string[] } | null> {
  const auszug = AUSZUEGE.find((a) => a.id === "brot-lagern");
  if (!auszug) return null;
  const dokument = dokumente.find((d) => d.dateiname === auszugDateiname(auszug, "de") || d.dateiname === auszugDateiname(auszug, "en"));
  if (!dokument) return null;
  const plan = await lernzielplanLaden(themaId);
  const gruppe = plan.ok ? plan.wert.gruppen.find((g) => g.name === auszug.titel.de || g.name === auszug.titel.en) : undefined;
  return gruppe ? { dokumentIds: [dokument.id], lernzielIds: gruppe.lernziele } : null;
}

/** Steht eines davon auf der Seite, kann Turny nicht antworten: kein Schlüssel oder Kostenlimit erreicht. */
const GESPERRT = ".turny-gesperrt";

const SPEICHER = "turned-demo";
const EREIGNIS = "turned-demo";
/** So lange wartet eine Station auf ihr Ziel, danach erscheint "Weiter", damit die Demo nie hängen bleibt. */
const ZIEL_WARTEN_MS = 4000;

/** Startet die Demo an der ersten Station, aus der Begrüssung oder aus der Hilfe. */
export function demoStarten() {
  localStorage.setItem(SPEICHER, "0");
  window.dispatchEvent(new Event(EREIGNIS));
}

/** Für die Hinweise: Während der Demo erscheint keiner. */
export function demoLaeuft(): boolean {
  return gespeichert() !== null;
}

function gespeichert(): number | null {
  const wert = localStorage.getItem(SPEICHER);
  if (wert === null) return null;
  const nr = Number(wert);
  return Number.isInteger(nr) && nr >= 0 && nr < STATIONEN.length ? nr : null;
}

function setzen(nr: number | null) {
  if (nr === null || nr >= STATIONEN.length) localStorage.removeItem(SPEICHER);
  else localStorage.setItem(SPEICHER, String(nr));
}

interface Rechteck {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rechteck(el: Element): Rechteck | null {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  const rand = 4;
  const oben = Math.max(r.top - rand, 0);
  const unten = Math.min(r.bottom + rand, window.innerHeight);
  if (unten <= oben) return null;
  return { x: r.left - rand, y: oben, w: r.width + 2 * rand, h: unten - oben };
}

/** Das erste Ziel der Liste, das auf der Seite sichtbar ist. Dialoge stehen vorne, weil sie über allem liegen. */
function zielElement(st: Station): Element | null {
  for (const sel of st.ziel) {
    const alle = [...document.querySelectorAll(sel)].reverse();
    // Zuerst eines im Fenster, sonst eines ausserhalb, zu dem die Seite dann rollt.
    const el =
      alle.find((e) => rechteck(e) !== null) ??
      alle.find((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 || r.height > 0;
      });
    if (el) return el;
  }
  return null;
}

/** Ticket 643: die Stelle zum Drücken. `null`, solange der Knopf gesperrt ist oder ein anderes Fenster darüber liegt. */
function druckStelle(st: Station, ziel: Element | null): Rechteck | null {
  if (!st.fertig || st.frei) return null;
  const sel = st.druck?.();
  const el = st.druck ? sel && [...document.querySelectorAll(sel)].find((e) => rechteck(e) !== null) : ziel;
  if (!el || el.matches(":disabled")) return null;
  const r = rechteck(el);
  if (!r) return null;
  const oben = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
  return !oben || el.contains(oben) || oben.contains(el) || oben.closest("[data-demokarte]") ? r : null;
}

/** Eine Hand mit ausgestrecktem Zeigefinger, der Umriss aus "touch_app" der Material Symbols. */
function Hand() {
  return (
    <svg viewBox="90 -830 750 790" aria-hidden="true" focusable="false">
      <path d="M445-80q-29 0-56-12t-45-35L127-403l21-23q14-15 34.5-18.5T221-438l99 53v-365q0-12.75 8.68-21.38 8.67-8.62 21.5-8.62 12.82 0 21.32 8.62 8.5 8.63 8.5 21.38v230h299.65q50.14 0 85.25 35 35.1 35 35.1 85v170q0 63-43.5 106.5T650-80H445Z" />
    </svg>
  );
}

/** Höhe der Hand in Pixeln, wie in `.demo-hand`. */
const HAND = 46;

const KARTE_BREITE = 340;
const ABSTAND = 10;

/**
 * Die Karte steht neben dem Ziel, wo Platz ist: rechts, links, darunter, darüber. `hoehe` ist die Höhe der ganzen
 * Karte. Deckt das Ziel fast den ganzen Bildschirm, etwa ein Dialog am Handy, ist es `eng`: Dann steht die Karte knapp
 * oben, über Kopfleiste und Titel, damit die Knöpfe unten im Dialog frei bleiben.
 */
function kartenLage(ziel: Rechteck | null, hoehe: number): { left: number; top: number; width: number; eng: boolean } {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const breite = Math.min(KARTE_BREITE, W - 16);
  const innen = (wert: number, max: number) => Math.max(8, Math.min(wert, max - 8));
  if (!ziel) return { left: W - breite - 16, top: H - hoehe - 20, width: breite, eng: false };
  const top = innen(ziel.y, H - hoehe);
  if (ziel.x + ziel.w + ABSTAND + breite + 8 <= W) return { left: ziel.x + ziel.w + ABSTAND, top, width: breite, eng: false };
  if (ziel.x - ABSTAND - breite >= 8) return { left: ziel.x - ABSTAND - breite, top, width: breite, eng: false };
  const left = innen(ziel.x, W - breite);
  if (ziel.y + ziel.h + ABSTAND + hoehe + 8 <= H) return { left, top: ziel.y + ziel.h + ABSTAND, width: breite, eng: false };
  if (ziel.y - ABSTAND - hoehe >= 8) return { left, top: ziel.y - ABSTAND - hoehe, width: breite, eng: false };
  return { left: (W - breite) / 2, top: 8, width: breite, eng: true };
}

export function Demo(props: { uebersichtOeffnen: () => void }) {
  const t = useT();
  const [nr, setNr] = useState<number | null>(gespeichert);
  /** Zählt jeden Start, damit ein Neustart an Station 1 die Übersicht auch dann öffnet, wenn die Demo schon dort stand. */
  const [lauf, setLauf] = useState(0);
  const [ziel, setZiel] = useState<Rechteck | null>(null);
  const [druck, setDruck] = useState<Rechteck | null>(null);
  const [fehlt, setFehlt] = useState(false);
  const [gesperrt, setGesperrt] = useState(false);
  /** Ticket 548: zählt die abgefangenen Klicks. Jeder zeigt die Meldung neu, 0 zeigt keine. */
  const [abgefangen, setAbgefangen] = useState(0);
  /** Ticket 548: Das Ziel steht ganz im Fenster, die Person muss die Seite also nicht rollen. */
  const [passt, setPasst] = useState(true);
  /** Die Person hat die Karte umgeschaltet: knapp statt ganz, oder bei engem Platz ganz statt knapp. */
  const [umgeschaltet, setUmgeschaltet] = useState(false);
  /** Die Höhe der ganzen Karte, gemessen, solange sie ganz dasteht. Danach richtet sich der Platz. */
  const [hoehe, setHoehe] = useState(220);
  const karte = useRef<HTMLDivElement>(null);
  const basis = useRef(0);
  // props.uebersichtOeffnen ändert sich bei jedem Rendern, die Station nicht.
  const oeffnen = useRef(props.uebersichtOeffnen);
  oeffnen.current = props.uebersichtOeffnen;
  const beginn = useRef(Date.now());
  /** Ob diese Station ihr angeschnittenes Ziel schon ganz ins Bild gerollt hat. Danach rollt nur noch die Person. */
  const gerollt = useRef(false);
  const station = nr === null ? null : (STATIONEN[nr] ?? null);

  useEffect(() => {
    const neu = () => {
      setNr(gespeichert());
      setLauf((n) => n + 1);
      setGesperrt(false);
    };
    window.addEventListener(EREIGNIS, neu);
    return () => {
      window.removeEventListener(EREIGNIS, neu);
    };
  }, []);

  // Beim Betreten einer Station: Ansicht öffnen, Hinweise als gesehen merken, Ausgangszahl festhalten.
  useEffect(() => {
    if (!station || nr === null) return;
    if (gespeichert() !== nr) setzen(nr);
    beginn.current = Date.now();
    gerollt.current = false;
    setFehlt(false);
    setUmgeschaltet(false);
    if (station.ansicht === "heute") oeffnen.current();
    for (const id of station.hinweise ?? []) alsGesehen(id);
    basis.current = station.basis?.() ?? 0;
  }, [nr, lauf, station]);

  // Ziel verfolgen, prüfen, ob die Aufgabe erledigt ist und ob Turny antworten kann.
  useEffect(() => {
    if (!station || nr === null || gesperrt) return;
    const takt = window.setInterval(() => {
      if (da(GESPERRT)) {
        setzen(null);
        setGesperrt(true);
        return;
      }
      if (station.fertig?.(basis.current)) {
        setNr(nr + 1 < STATIONEN.length ? nr + 1 : null);
        if (nr + 1 >= STATIONEN.length) setzen(null);
        return;
      }
      const el = zielElement(station);
      const r = el ? rechteck(el) : null;
      // Liegt das Ziel ausserhalb des Fensters, etwa unten auf der Übersicht am Handy, rollt die Seite dorthin.
      if (el && !r) el.scrollIntoView({ block: "center" });
      // Ticket 526: Am Handy ragt der Antwortbereich unten hinaus, der Regler wäre nicht zu sehen.
      else if (el && !gerollt.current) {
        gerollt.current = true;
        if (el.getBoundingClientRect().bottom > window.innerHeight) el.scrollIntoView({ block: "nearest" });
      }
      const lage = el?.getBoundingClientRect();
      // Am Handy stehen Gespräch und Antwort untereinander, dort rollt die Person zwischen beiden.
      const untereinander = window.innerWidth < 760 && !!el?.closest(".schritt");
      setPasst(!lage || (!untereinander && lage.top >= 0 && lage.bottom <= window.innerHeight));
      setZiel((alt) => (JSON.stringify(alt) === JSON.stringify(r) ? alt : r));
      const d = druckStelle(station, el);
      setDruck((alt) => (JSON.stringify(alt) === JSON.stringify(d) ? alt : d));
      setFehlt(!r && Date.now() - beginn.current > ZIEL_WARTEN_MS);
      const h = karte.current?.dataset.ganz === "1" ? karte.current.offsetHeight : 0;
      if (h) setHoehe((alt) => (alt === h ? alt : h));
    }, 150);
    return () => {
      window.clearInterval(takt);
    };
  }, [nr, station, gesperrt]);

  // Ticket 527: Auch bei einem Hinweis mit "Weiter" reagiert nur die Karte.
  const sperrt = !!station && !station.frei && !gesperrt && !(station.fertig && fehlt);

  // Klicks neben Ziel, Erlaubtes und Karte fängt die Demo ab, wie `guard` im Mockup.
  useEffect(() => {
    if (!station || !sperrt) return;
    const erlaubt = [...(station.klickbar ?? (station.fertig ? [...station.ziel, ...(station.erlaubt ?? [])] : [])), "[data-demokarte]", ".meldung"];
    const wache = (e: Event) => {
      // Nur Klicks der Person, nicht die, die der Code selbst auslöst.
      if (!e.isTrusted) return;
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (erlaubt.some((sel) => [...document.querySelectorAll(sel)].some((a) => a.contains(el)))) return;
      if (rollleiste(e, el)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type !== "click") return;
      window.dispatchEvent(new Event(DEMO_ABGEFANGEN));
      if (DEMO_ART.meldung) setAbgefangen((n) => n + 1);
    };
    const arten = ["click", "pointerdown", "mousedown", "dblclick", "contextmenu"];
    for (const a of arten) document.addEventListener(a, wache, true);
    return () => {
      for (const a of arten) document.removeEventListener(a, wache, true);
    };
  }, [station, sperrt]);

  useEffect(() => {
    if (abgefangen === 0) return;
    const uhr = window.setTimeout(() => {
      setAbgefangen(0);
    }, MELDUNG_MS);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [abgefangen]);

  // Ticket 548, entschieden am 27.12.2026 vom Gründer: Der Hintergrund rollt während der Demo nicht. Ziel, Karte und
  // Gespräch rollen weiter. Ragt das Ziel aus dem Fenster, rollt auch die Seite, sonst wäre der Rest nicht zu erreichen.
  const rollenZu = DEMO_ART.rollenSperren && sperrt && passt;
  useEffect(() => {
    if (!station || !rollenZu) return;
    const frei = [...station.ziel, ...(station.erlaubt ?? []), "[data-demokarte]", ".schritt-verlauf"].join(", ");
    const wache = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(frei)) return;
      if (e instanceof KeyboardEvent && (!ROLLTASTEN.has(e.key) || (e.target instanceof Element && e.target.matches("input, textarea, button, [contenteditable]")))) return;
      e.preventDefault();
    };
    document.documentElement.classList.add("demo-rollt-nicht");
    document.addEventListener("wheel", wache, { capture: true, passive: false });
    document.addEventListener("touchmove", wache, { capture: true, passive: false });
    document.addEventListener("keydown", wache, true);
    return () => {
      document.documentElement.classList.remove("demo-rollt-nicht");
      document.removeEventListener("wheel", wache, true);
      document.removeEventListener("touchmove", wache, true);
      document.removeEventListener("keydown", wache, true);
    };
  }, [station, rollenZu]);

  function beenden() {
    setzen(null);
    setNr(null);
    setGesperrt(false);
  }

  if (gesperrt) {
    return (
      <div className="tour-karte demo-karte" style={{ left: "auto" }} data-demokarte role="dialog" aria-label={t("demo.titel")}>
        <div className="tour-karte-kopf">
          <Icon name="signpost" groesse={15} className="tour-ort" />
          <span className="wachsen">{t("demo.titel")}</span>
        </div>
        <div className="tour-inhalt">
          <p>{t("demo.gesperrt")}</p>
          <button type="button" className="tour-weiter" title={t("demo.beenden")} aria-label={t("demo.beenden")} onClick={beenden}>
            <Icon name="check" groesse={20} />
          </button>
        </div>
      </div>
    );
  }

  if (!station || nr === null) return null;

  function weiter() {
    if (nr === null) return;
    if (nr + 1 >= STATIONEN.length) beenden();
    else setNr(nr + 1);
  }

  const zeigeWeiter = !station.fertig || fehlt;
  const letzte = nr === STATIONEN.length - 1;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const pfad = ziel
    ? `M0 0H${String(W)}V${String(H)}H0Z M${String(ziel.x)} ${String(ziel.y)}h${String(ziel.w)}v${String(ziel.h)}h${String(-ziel.w)}Z`
    : `M0 0H${String(W)}V${String(H)}H0Z`;
  const lage = kartenLage(ziel, hoehe);
  const ring = druck ?? ziel;
  // Unter dem Knopf ist am Fensterrand kein Platz, dann zeigt die Hand von oben.
  const vonOben = !!druck && druck.y + druck.h + HAND > H;
  // Bei engem Platz steht die Karte knapp da: Aufgabe und Satz zur Wartezeit, der Text erst aufgeklappt.
  const ganz = lage.eng === umgeschaltet;
  const titel = t(`demo.${station.id}.titel` as Schluessel);
  const zusatz = station.zusatz?.() ?? null;

  return (
    <>
      {/* Der Schlüssel zählt mit, so erscheint die Meldung bei jedem Klick sichtbar neu. */}
      {abgefangen > 0 && (
        <div key={abgefangen} className="meldung demo-meldung" role="status">
          {t("demo.nicht_verfuegbar")}
        </div>
      )}
      {!station.frei && (
        <svg className="tour-abdunkeln" aria-hidden="true">
          <path d={pfad} fillRule="evenodd" />
        </svg>
      )}
      {ring && (
        <div
          className={druck ? "tour-ring demo-druck" : "tour-ring"}
          style={{ left: ring.x, top: ring.y, width: ring.w, height: ring.h }}
          aria-hidden="true"
        />
      )}
      {druck && (
        <div
          className={vonOben ? "demo-hand von-oben" : "demo-hand"}
          style={{ left: druck.x + druck.w / 2, top: vonOben ? druck.y + Math.min(druck.h * 0.12, 8) : druck.y + druck.h - Math.min(druck.h * 0.12, 8) }}
          aria-hidden="true"
        >
          <Hand />
        </div>
      )}
      <div
        ref={karte}
        className="tour-karte demo-karte"
        style={{ left: lage.left, top: lage.top, width: lage.width, right: "auto", bottom: "auto" }}
        data-demokarte
        data-ganz={ganz ? "1" : "0"}
        role="dialog"
        aria-label={t("demo.titel")}
      >
        <div className="tour-karte-kopf">
          <Icon name="signpost" groesse={15} className="tour-ort" />
          <span className="wachsen">{ganz ? t("demo.titel") : titel}</span>
          <span className="tour-nummer">{`${String(nr + 1)}/${String(STATIONEN.length)}`}</span>
          <button
            type="button"
            className="tour-schliessen"
            title={t(ganz ? "demo.einklappen" : "demo.aufklappen")}
            aria-label={t(ganz ? "demo.einklappen" : "demo.aufklappen")}
            aria-expanded={ganz}
            onClick={() => {
              setUmgeschaltet(!umgeschaltet);
            }}
          >
            <Icon name={ganz ? "expand_less" : "expand_more"} groesse={19} />
          </button>
          <button type="button" className="tour-schliessen" title={t("demo.beenden")} aria-label={t("demo.beenden")} onClick={beenden}>
            <Icon name="close" groesse={19} />
          </button>
        </div>
        <div className="tour-balken">
          <div style={{ width: `${String(((nr + 1) / STATIONEN.length) * 100)}%` }} />
        </div>
        {(ganz || zeigeWeiter) && (
          <div className="tour-inhalt">
            {ganz ? (
              <p>
                <b>{titel}: </b>
                {t(`demo.${station.id}.text` as Schluessel)}
                {zusatz && ` ${t(zusatz)}`}
              </p>
            ) : (
              <span className="wachsen" />
            )}
            {zeigeWeiter && (
              <button
                type="button"
                className="tour-weiter"
                title={t(letzte ? "demo.fertig" : "demo.weiter")}
                aria-label={t(letzte ? "demo.fertig" : "demo.weiter")}
                onClick={weiter}
              >
                <Icon name={letzte ? "check" : "arrow_forward"} groesse={20} />
              </button>
            )}
          </div>
        )}
        {/* Ticket 580, entschieden am 27.12.2026 vom Gründer: Am Ende führt die Demo zu den Abläufen. */}
        {letzte && ganz && <AblaufLink text="ablauf.weitere" className="link hinweis-ablauf" vorher={beenden} />}
        {station.warten && <p className="demo-warten">{t("demo.warten")}</p>}
        {station.fertig && (
          <div className="tour-aufgabe">
            {druck ? <Hand /> : <Icon name="chevron_right" groesse={18} />}
            <span>{t(`demo.${station.id}.aufgabe` as Schluessel)}</span>
          </div>
        )}
      </div>
    </>
  );
}
