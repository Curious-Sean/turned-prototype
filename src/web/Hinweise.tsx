import { useEffect, useRef, useState } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { Icon } from "./Icon";
import { useT } from "./sprache";
import { escapeAnmelden } from "./escape";
import { demoLaeuft } from "./Demo";

/**
 * Ticket 315, entschieden vom Gründer am 21.12.2026, ersetzt die Tour aus Ticket 226: Hinweise statt Tour. Jeder Hinweis
 * gehört zu einer Stelle der App und erscheint, wenn die Person diese Stelle zum ersten Mal sieht. Er lenkt den Blick wie
 * die Tour: Der Rest der Seite ist abgedunkelt, die Stelle ausgespart, und es steht nur ein Hinweis zugleich da. Eine
 * Aufgabe gibt es nicht. "Verstanden", Escape oder ein Klick auf die Stelle schliessen ihn für immer. Unter Hilfe stehen
 * alle Hinweise zum Nachlesen, dort schaltet die Person sie auch ab.
 *
 * Gesehen und Abgeschaltet stehen im Browser (`localStorage`), wie vorher die Station der Tour.
 *
 * Ticket 322, Rückmeldung des Gründers vom 21.12.2026: Jede Karte zeigt "<n> von <gesamt>" und hat neben "Verstanden"
 * den leisen Knopf "Hinweise ausschalten". n zählt die schon gesehenen Hinweise plus diesen, weil die Reihenfolge davon
 * abhängt, welche Stelle die Person zuerst öffnet. Liegt das aufgeklappte Pomodoro-Fenster über der Stelle, wartet der
 * Hinweis, bis es zu ist.
 *
 * Ticket 494, entschieden am 25.12.2026 vom Gründer: Ein Hinweis erscheint, wenn die Person die Funktion gebrauchen kann.
 * Die Bedingung kennt nur die Komponente mit den Daten. Sie setzt `data-hinweis` an die Stelle, sobald die Bedingung gilt.
 * Tippt die Person gerade, wartet der Hinweis, denn er nimmt den Fokus.
 */

export type HinweisId =
  "thema" | "lernziele" | "plan" | "session" | "antwort" | "beleg" | "abschliessen" | "wiederholen" | "gross" | "filter" | "termin" | "ordner" | "elearning";

interface Hinweis {
  id: HinweisId;
  /** Die Stelle, auf die der Hinweis zeigt. Das erste sichtbare Element zählt. */
  ziel: string[];
  /** Erst wenn diese Hinweise gesehen sind. So kommt nicht alles am ersten Tag. */
  nach?: Hinweis["id"][];
  /** Nur wenn das zusätzlich stimmt, etwa nur in einer Session. */
  wenn?: () => boolean;
}

const da = (sel: string) => document.querySelector(sel) !== null;

export const HINWEISE: Hinweis[] = [
  {
    id: "thema",
    // Hat die Person den Startkasten ausgeblendet, zeigt der Hinweis auf das Plus der Kopfleiste.
    ziel: [".startkasten .start-haupt", ".startkasten .start-neue-session", 'body:not(:has(.startkasten)) [data-tour="neu"]'],
    wenn: () => da(".start-spalten"),
  },
  { id: "lernziele", ziel: ['[data-tour="lernziele"]'] },
  { id: "plan", ziel: ['[data-tour="plan"]'] },
  { id: "session", ziel: ['[data-tour="neue-session"]'] },
  { id: "antwort", ziel: [".schritt .zug-form .sicher-regler"] },
  { id: "beleg", ziel: ["button.beleg:not([disabled])"] },
  { id: "abschliessen", ziel: [".pomodoro-kopf"], nach: ["antwort"], wenn: () => da(".schritt") },
  { id: "wiederholen", ziel: ['[data-hinweis="wiederholen"]'] },
  { id: "gross", ziel: ['.startkasten [data-tour="gross"]'], wenn: () => da("[data-nur-spaeter]") },
  { id: "filter", ziel: ['[data-hinweis="filter"]'] },
  { id: "termin", ziel: ['[data-hinweis="termin"]'] },
  { id: "ordner", ziel: ['[data-hinweis="ordner"]'] },
  { id: "elearning", ziel: [".gemeinsam-knopf"], wenn: () => da("[data-eigenes-thema-gelernt]") },
];

const GESEHEN = "turned-hinweise";
const AUS = "turned-hinweise-aus";
/** Ticket 495: Das Kreuz am Zähler blendet ihn aus, nur ihn. */
const ZAEHLER_AUS = "turned-hinweise-zaehler-aus";
const EREIGNIS = "turned-hinweise";
/** Ticket 495: Ein Hinweis ist gesehen, der Zähler liest neu. */
const STAND = "turned-hinweise-stand";
/** Ticket 495: Ein Klick auf den Zähler startet den Durchgang durch die restlichen Hinweise. */
const DURCHGANG = "turned-hinweise-durchgang";
/** So lange muss die Stelle ruhig sichtbar sein, bevor der Hinweis erscheint, damit er nicht in eine Animation fällt. */
const RUHIG_MS = 500;
/** Ticket 494: So lange darf die Person nichts getippt haben, bevor ein Hinweis erscheint. */
const TIPPPAUSE_MS = 3000;

const TEXTFELD = 'textarea, [contenteditable="true"], input:not([type="range"], [type="checkbox"], [type="radio"])';
const imTextfeld = (el: EventTarget | null): el is HTMLElement => el instanceof HTMLElement && el.closest(TEXTFELD) !== null;

function gesehen(): Set<string> {
  try {
    const wert: unknown = JSON.parse(localStorage.getItem(GESEHEN) ?? "[]");
    return new Set(Array.isArray(wert) ? wert.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/** Ticket 493: Auch was die Demo erklärt hat, gilt als gesehen. */
export function alsGesehen(id: HinweisId) {
  const alle = gesehen();
  alle.add(id);
  localStorage.setItem(GESEHEN, JSON.stringify([...alle]));
  window.dispatchEvent(new Event(STAND));
}

/** Ticket 495: die Hinweise, die noch nicht gesehen sind, in ihrer Reihenfolge. */
function restliche(): Hinweis["id"][] {
  const schon = gesehen();
  return HINWEISE.filter((h) => !schon.has(h.id)).map((h) => h.id);
}

/** Ticket 495: die Zahl der restlichen Hinweise, 0 bei ausgeblendetem Zähler, neu bei jeder Änderung. */
function useRestliche(): number {
  const zahl = () => (zaehlerAn() ? restliche().length : 0);
  const [n, setN] = useState(zahl);
  useEffect(() => {
    const neu = () => {
      setN(zahl());
    };
    for (const e of [EREIGNIS, STAND]) window.addEventListener(e, neu);
    return () => {
      for (const e of [EREIGNIS, STAND]) window.removeEventListener(e, neu);
    };
  }, []);
  return n;
}

/**
 * Ticket 495, entschieden am 25.12.2026 vom Gründer: Im Fuss der Seitenleiste steht, wie viele Hinweise noch kommen. Ein
 * Klick schliesst die Seitenleiste (`vorher`) und führt durch die restlichen. Das Kreuz blendet nur den Zähler aus, die
 * Hinweise erscheinen weiter. Umgekehrt lässt "Hinweise ausschalten" den Zähler stehen. Sind alle gesehen, ist er weg.
 */
export function HinweisZaehler(props: { vorher: () => void }) {
  const t = useT();
  const zahl = useRestliche();
  if (zahl === 0) return null;
  return (
    <div className="hinweis-zaehler">
      <button
        type="button"
        onClick={() => {
          props.vorher();
          window.dispatchEvent(new Event(DURCHGANG));
        }}
      >
        <Icon name="tour" groesse={18} className="fuss-symbol" />
        {zahl === 1 ? t("hinweis.zaehler_eins") : t("hinweis.zaehler", { n: String(zahl) })}
      </button>
      <button
        type="button"
        className="hinweis-zaehler-aus"
        title={t("hinweis.zaehler_ausblenden")}
        aria-label={t("hinweis.zaehler_ausblenden")}
        onClick={() => {
          zaehlerSchalten(false);
        }}
      >
        <Icon name="close" groesse={16} />
      </button>
    </div>
  );
}

export function hinweiseAn(): boolean {
  return localStorage.getItem(AUS) !== "1";
}

/** Für die Hilfe: Hinweise ein- oder ausschalten. */
export function hinweiseSchalten(an: boolean) {
  if (an) localStorage.removeItem(AUS);
  else localStorage.setItem(AUS, "1");
  window.dispatchEvent(new Event(EREIGNIS));
}

export function zaehlerAn(): boolean {
  return localStorage.getItem(ZAEHLER_AUS) !== "1";
}

/** Ticket 495: Kreuz am Zähler und Schalter in der Hilfe. */
export function zaehlerSchalten(an: boolean) {
  if (an) localStorage.removeItem(ZAEHLER_AUS);
  else localStorage.setItem(ZAEHLER_AUS, "1");
  window.dispatchEvent(new Event(EREIGNIS));
}

/** Für die Hilfe: Alle Hinweise erscheinen wieder an ihrer Stelle, und der Zähler steht wieder da. */
export function hinweiseZuruecksetzen() {
  localStorage.removeItem(GESEHEN);
  localStorage.removeItem(AUS);
  localStorage.removeItem(ZAEHLER_AUS);
  window.dispatchEvent(new Event(EREIGNIS));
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
  if (r.bottom < 0 || r.top > window.innerHeight) return null;
  const rand = 4;
  return { x: r.left - rand, y: r.top - rand, w: r.width + 2 * rand, h: r.height + 2 * rand };
}

function zielElement(h: Hinweis): Element | null {
  for (const sel of h.ziel) {
    const el = [...document.querySelectorAll(sel)].reverse().find((e) => rechteck(e) !== null);
    if (el) return el;
  }
  return null;
}

/** Liegt das aufgeklappte Pomodoro-Fenster über der Stelle? Es steht über der Seite, aber unter dem Abdunkeln. */
function unterPomodoro(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return [...document.querySelectorAll(".pomodoro-fenster")].some((f) => {
    if (f.contains(el)) return false;
    const p = f.getBoundingClientRect();
    return r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top;
  });
}

/** Liegt ein anderes Fenster über der Seite, zählt nur eine Stelle in diesem Fenster. */
function verdeckt(el: Element): boolean {
  if (unterPomodoro(el)) return true;
  const fenster = [...document.querySelectorAll('[aria-modal="true"]')];
  if (fenster.length === 0) return false;
  return !fenster.some((f) => f.contains(el));
}

function naechster(): Hinweis | null {
  // Ticket 493: Während der Demo erscheinen keine Hinweise.
  if (!hinweiseAn() || demoLaeuft()) return null;
  const schon = gesehen();
  for (const h of HINWEISE) {
    if (schon.has(h.id)) continue;
    if (h.nach && !h.nach.every((n) => schon.has(n))) continue;
    if (h.wenn && !h.wenn()) continue;
    const el = zielElement(h);
    if (el && !verdeckt(el)) return h;
  }
  return null;
}

export function Hinweise() {
  const t = useT();
  const [hinweis, setHinweis] = useState<Hinweis | null>(null);
  const [ziel, setZiel] = useState<Rechteck | null>(null);
  const [lauf, setLauf] = useState(0);
  const kandidat = useRef<{ id: string; seit: number } | null>(null);
  const getipptUm = useRef(0);
  const karte = useRef<HTMLDivElement>(null);
  /** Ticket 495: der Durchgang durch die restlichen Hinweise, gestartet am Zähler. Solange er läuft, wartet alles andere. */
  const [durchgang, setDurchgang] = useState<{ ids: Hinweis["id"][]; i: number } | null>(null);

  useEffect(() => {
    const starten = () => {
      const ids = restliche();
      setHinweis(null);
      kandidat.current = null;
      setDurchgang(ids.length > 0 ? { ids, i: 0 } : null);
    };
    window.addEventListener(DURCHGANG, starten);
    return () => {
      window.removeEventListener(DURCHGANG, starten);
    };
  }, []);

  useEffect(() => {
    const neu = () => {
      setHinweis(null);
      setLauf((n) => n + 1);
    };
    window.addEventListener(EREIGNIS, neu);
    return () => {
      window.removeEventListener(EREIGNIS, neu);
    };
  }, []);

  useEffect(() => {
    const getippt = (e: Event) => {
      if (imTextfeld(e.target)) getipptUm.current = Date.now();
    };
    // "input" fängt auch Eingaben ohne Taste, etwa die Wortvorschläge am Handy, "keydown" auch den Zeilenumbruch im Editor.
    for (const a of ["input", "keydown"]) document.addEventListener(a, getippt, true);
    return () => {
      for (const a of ["input", "keydown"]) document.removeEventListener(a, getippt, true);
    };
  }, []);

  // Ohne Hinweis: nach der nächsten Stelle suchen. Mit Hinweis: seiner Stelle folgen.
  useEffect(() => {
    if (durchgang) return;
    const takt = window.setInterval(() => {
      if (hinweis) {
        const el = zielElement(hinweis);
        const r = el ? rechteck(el) : null;
        // Verschwindet die Stelle, etwa weil die Person die Ansicht wechselt, oder klappt das Pomodoro-Fenster über ihr auf,
        // wartet der Hinweis auf ihr nächstes freies Erscheinen.
        if (!r || !el || unterPomodoro(el) || demoLaeuft()) {
          setHinweis(null);
          return;
        }
        setZiel((alt) => (JSON.stringify(alt) === JSON.stringify(r) ? alt : r));
        return;
      }
      const h = naechster();
      if (!h) {
        kandidat.current = null;
        return;
      }
      const jetzt = Date.now();
      if (kandidat.current?.id !== h.id) {
        kandidat.current = { id: h.id, seit: jetzt };
        return;
      }
      if (jetzt - kandidat.current.seit < RUHIG_MS || jetzt - getipptUm.current < TIPPPAUSE_MS) return;
      const el = zielElement(h);
      setZiel(el ? rechteck(el) : null);
      setHinweis(h);
    }, 150);
    return () => {
      window.clearInterval(takt);
    };
  }, [hinweis, lauf, durchgang]);

  // Klicks neben Karte und Stelle fängt der Hinweis ab. Ein Klick auf die Stelle gilt als verstanden und geht durch.
  useEffect(() => {
    if (!hinweis) return;
    const verstanden = () => {
      alsGesehen(hinweis.id);
      kandidat.current = null;
      setHinweis(null);
    };
    const wache = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Node)) return;
      if (karte.current?.contains(el)) return;
      const z = zielElement(hinweis);
      if (z?.contains(el)) {
        if (e.type === "click") verstanden();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    const abmelden = escapeAnmelden(verstanden);
    const arten = ["click", "pointerdown", "mousedown", "dblclick", "contextmenu"];
    for (const a of arten) document.addEventListener(a, wache, true);
    const vorher = document.activeElement;
    karte.current?.querySelector<HTMLButtonElement>(".hinweis-verstanden")?.focus();
    return () => {
      for (const a of arten) document.removeEventListener(a, wache, true);
      abmelden();
      // Wer beim Schreiben unterbrochen wurde, schreibt danach im selben Feld weiter.
      if (imTextfeld(vorher) && document.activeElement === document.body) vorher.focus();
    };
  }, [hinweis]);

  if (durchgang) {
    const id = durchgang.ids[durchgang.i];
    const h = HINWEISE.find((x) => x.id === id);
    if (h) {
      return (
        <Durchgang
          key={h.id}
          hinweis={h}
          letzter={durchgang.i === durchgang.ids.length - 1}
          weiter={() => {
            setDurchgang({ ...durchgang, i: durchgang.i + 1 });
          }}
          schliessen={() => {
            setDurchgang(null);
          }}
        />
      );
    }
  }

  if (!hinweis || !ziel) return null;

  function verstanden() {
    if (!hinweis) return;
    alsGesehen(hinweis.id);
    kandidat.current = null;
    setHinweis(null);
  }

  function ausschalten() {
    kandidat.current = null;
    hinweiseSchalten(false);
  }

  const schon = gesehen();
  const nummer = HINWEISE.filter((h) => schon.has(h.id)).length + 1;

  const W = window.innerWidth;
  const H = window.innerHeight;
  const pfad = `M0 0H${String(W)}V${String(H)}H0Z M${String(ziel.x)} ${String(ziel.y)}h${String(ziel.w)}v${String(ziel.h)}h${String(-ziel.w)}Z`;
  // Die Karte steht direkt an der Stelle: darunter, wenn dort Platz ist, sonst darüber. Seitlich bleibt sie im Fenster.
  const breite = Math.min(340, W - 16);
  const unten = ziel.y + ziel.h + 200 < H;
  const links = Math.max(8, Math.min(ziel.x, W - breite - 8));
  const lage = unten ? { top: ziel.y + ziel.h + 10 } : { bottom: H - ziel.y + 10 };

  return (
    <>
      <svg className="tour-abdunkeln" aria-hidden="true">
        <path d={pfad} fillRule="evenodd" />
      </svg>
      <div className="tour-ring" style={{ left: ziel.x, top: ziel.y, width: ziel.w, height: ziel.h }} aria-hidden="true" />
      <div
        ref={karte}
        className="tour-karte hinweis-karte"
        style={{ left: links, width: breite, right: "auto", ...lage }}
        role="dialog"
        aria-label={t(`hinweis.${hinweis.id}.titel` as Schluessel)}
      >
        <div className="tour-karte-kopf">
          <span className="tour-nummer">{t("hinweis.nummer", { n: String(nummer), gesamt: String(HINWEISE.length) })}</span>
        </div>
        <div className="tour-inhalt">
          <p>
            <b>{t(`hinweis.${hinweis.id}.titel` as Schluessel)}: </b>
            {t(`hinweis.${hinweis.id}.text` as Schluessel)}
          </p>
        </div>
        <div className="hinweis-fuss">
          <button type="button" className="hinweis-ausschalten" onClick={ausschalten}>
            {t("hinweis.ausschalten")}
          </button>
          <button type="button" className="hinweis-verstanden" onClick={verstanden}>
            <Icon name="check" groesse={18} />
            {t("hinweis.verstanden")}
          </button>
        </div>
      </div>
    </>
  );
}

/** Die Stelle, wenn sie jetzt frei sichtbar ist, sonst null. */
function sichtbareStelle(h: Hinweis): Rechteck | null {
  const el = zielElement(h);
  return el && !verdeckt(el) ? rechteck(el) : null;
}

/**
 * Ticket 495: ein Hinweis im Durchgang. Ist seine Stelle gerade sichtbar, ist sie umrandet wie beim gewöhnlichen Hinweis.
 * Sonst steht die Karte in der Mitte und sagt, wo oder ab wann es die Funktion gibt. Gezeigt heisst gesehen.
 */
function Durchgang(props: { hinweis: Hinweis; letzter: boolean; weiter: () => void; schliessen: () => void }) {
  const t = useT();
  const { hinweis } = props;
  const [ziel, setZiel] = useState<Rechteck | null>(() => sichtbareStelle(hinweis));
  const karte = useRef<HTMLDivElement>(null);
  const schliessen = useRef(props.schliessen);
  schliessen.current = props.schliessen;

  useEffect(() => {
    alsGesehen(hinweis.id);
    // Die Seitenleiste schliesst eben erst, und die Seite kann scrollen: Die Stelle folgt.
    const takt = window.setInterval(() => {
      const r = sichtbareStelle(hinweis);
      setZiel((alt) => (JSON.stringify(alt) === JSON.stringify(r) ? alt : r));
    }, 150);
    return () => {
      window.clearInterval(takt);
    };
  }, [hinweis]);

  // Klicks neben der Karte bewirken nichts, Escape schliesst.
  useEffect(() => {
    const wache = (e: Event) => {
      if (e.target instanceof Node && karte.current?.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const abmelden = escapeAnmelden(() => {
      schliessen.current();
    });
    const arten = ["click", "pointerdown", "mousedown", "dblclick", "contextmenu"];
    for (const a of arten) document.addEventListener(a, wache, true);
    karte.current?.querySelector<HTMLButtonElement>(".hinweis-verstanden")?.focus();
    return () => {
      for (const a of arten) document.removeEventListener(a, wache, true);
      abmelden();
    };
  }, [hinweis]);

  const W = window.innerWidth;
  const H = window.innerHeight;
  const breite = Math.min(340, W - 16);
  const loch = ziel ? ` M${String(ziel.x)} ${String(ziel.y)}h${String(ziel.w)}v${String(ziel.h)}h${String(-ziel.w)}Z` : "";
  const pfad = `M0 0H${String(W)}V${String(H)}H0Z${loch}`;
  const lage = ziel
    ? {
        left: Math.max(8, Math.min(ziel.x, W - breite - 8)),
        ...(ziel.y + ziel.h + 200 < H ? { top: ziel.y + ziel.h + 10 } : { bottom: H - ziel.y + 10 }),
      }
    : { left: (W - breite) / 2, top: "50%", transform: "translateY(-50%)" };
  const titel = t(`hinweis.${hinweis.id}.titel` as Schluessel);

  return (
    <>
      <svg className="tour-abdunkeln" aria-hidden="true">
        <path d={pfad} fillRule="evenodd" />
      </svg>
      {ziel && <div className="tour-ring" style={{ left: ziel.x, top: ziel.y, width: ziel.w, height: ziel.h }} aria-hidden="true" />}
      <div ref={karte} className="tour-karte hinweis-karte" style={{ width: breite, right: "auto", bottom: "auto", ...lage }} role="dialog" aria-label={titel}>
        <div className="tour-inhalt hinweis-durchgang">
          <p>
            <b>{titel}: </b>
            {t(`hinweis.${hinweis.id}.text` as Schluessel)}
          </p>
          {!ziel && <p className="hinweis-wo">{t(`hinweis.${hinweis.id}.wo` as Schluessel)}</p>}
        </div>
        <div className="hinweis-fuss">
          {/* Beim letzten Hinweis bleibt nur "Schliessen", dann als Hauptknopf. */}
          <button type="button" className={props.letzter ? "hinweis-verstanden" : "hinweis-ausschalten"} onClick={props.schliessen}>
            {t("hinweis.schliessen")}
          </button>
          {!props.letzter && (
            <button type="button" className="hinweis-verstanden" onClick={props.weiter}>
              {t("hinweis.weiter")}
              <Icon name="arrow_forward" groesse={18} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
