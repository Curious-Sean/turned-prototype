import { useEffect, useId, useRef, useState } from "react";
import { GLUECKSRAD_FELDER_MAX, GLUECKSRAD_FELDER_MIN } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { gluecksradDrehen, lernzieleLaden, lernzielplanLaden, sessionUnterbrechen, themenkartenLaden, weitermachenLaden, wiederholenLaden, wiederholSessionsLaden } from "./api";
import { Icon } from "./Icon";
import { SESSION_SYMBOL, THEMA_SYMBOL } from "./inhalt-symbole";
import { ICON_PFADE, type IconName } from "./icon-pfade";
import { lernbareZiele } from "./naechsterSchritt";
import { useT } from "./sprache";
import { SockenSymbol } from "./TurnyFigur";
import { gemerkteKartenwahl } from "./Filterwahl";
import { planAus, type Durchgangsplan } from "./Wiederholen";
import type { GespeicherteVorlage, WiederholSession, WiederholSessionEintrag } from "../shared/schemas";
import { DialogHintergrund } from "./DialogHintergrund";

/*
 * Ticket 385, entschieden am 22.12.2026 vom Gründer (04-oberflaeche.md, "Motivation", Zeile "Glücksrad"): ein Rad für
 * eine überforderte Person, die sich nicht entscheiden kann, womit sie weitermacht. Ein Dreh kostet eine Socke im Besitz.
 * Symbol, Rad, Turny und Ablauf der Animation wie `work/prototyp-gluecksrad.html`, Variante 2 des Symbols, ohne Zahl.
 */

type RadArt = "thema" | "session" | "karten" | "lernziel";

/** Ein Eintrag des Überblicks, der aufs Rad kann. `oeffnen` öffnet ihn wie ein Klick in der Ansicht. */
export interface RadEintrag {
  schluessel: string;
  art: RadArt;
  name: string;
  /** Woraus der Kurzname auf dem Feld entsteht. Ohne gilt `name`. */
  kurz?: string;
  oeffnen: () => void;
}

/** Symbol und Name je Art: Thema und Session wie überall (Ticket 552), Kartenstapel. */
const ART_SYMBOL: Record<RadArt, IconName> = {
  thema: THEMA_SYMBOL,
  session: SESSION_SYMBOL,
  karten: "style",
  lernziel: "target",
};
const ART_NAME: Record<RadArt, Schluessel> = {
  thema: "gluecksrad.art.thema",
  session: "gluecksrad.art.session",
  karten: "gluecksrad.art.karten",
  lernziel: "gluecksrad.art.lernziel",
};

/** Fläche und kräftiger Ton je Feld, aus stil.css, wie im Prototyp. */
const FARBEN: [string, string][] = [
  ["#e3f1e8", "#006c4b"],
  ["#fbe3cf", "#b4471c"],
  ["#cfddf0", "#2f6db5"],
  ["#fdf0b8", "#92400e"],
  ["#dff0ee", "#0f5e63"],
  ["#f7e0dc", "#b91c1c"],
  ["#e2e8f0", "#334155"],
  ["#f8ecd6", "#d97706"],
];

/** Ein Dreh kostet eine Socke im Besitz, der Server zählt sie ab. */
const PREIS = 1;

/** Höchstens etwa 11 Zeichen: ganze Wörter von vorn, sonst das erste Wort gekürzt. Ein Bindewort am Ende fällt weg. */
const KURZ = 11;
const BINDEWOERTER = new Set(["und", "oder", "mit", "im", "in", "von", "der", "die", "das", "and", "or", "with", "of", "the"]);
export function kurzname(name: string): string {
  const woerter = name.trim().split(/\s+/);
  const genommen: string[] = [];
  for (const w of woerter) {
    if ([...genommen, w].join(" ").replace(/[:,;.\-–]+$/, "").length > KURZ) break;
    genommen.push(w);
  }
  while (genommen.length > 1 && BINDEWOERTER.has((genommen.at(-1) ?? "").toLowerCase())) genommen.pop();
  if (genommen.length === 0) return `${(woerter[0] ?? "").slice(0, KURZ - 1)}…`;
  return genommen.join(" ").replace(/[:,;.\-–]+$/, "");
}

type Aktionen = {
  session: (id: string) => void;
  nacherzaehlen: (s: WiederholSession) => void;
  durchgang: (plan: Durchgangsplan) => void;
  thema: (id: string) => void;
};

/** Ein Kartenstapel: "Öffnen" startet den Durchgang mit seinen Karten. */
function stapelEintrag(set: { id: string; name: string }, nurFaellig: boolean, aktionen: Aktionen, { wahl, zeit }: ReturnType<typeof gemerkteKartenwahl>): RadEintrag {
  return {
    schluessel: `karten:${set.id}`,
    art: "karten",
    name: set.name,
    oeffnen: () => {
      void wiederholenLaden(wahl, zeit, nurFaellig, { sets: [set.id] }).then((ergebnis) => {
        if (ergebnis.ok) aktionen.durchgang(planAus(ergebnis.wert, wahl));
      });
    },
  };
}

/** Eine Session zum Nacherzählen. Eine übersprungene Nacherzählung holt die Person in der Session nach. */
function nacherzaehlEintrag(s: WiederholSessionEintrag, aktionen: Aktionen): RadEintrag {
  const oeffnen = () => {
    if (s.nacherzaehlungOffen) aktionen.session(s.id);
    else aktionen.nacherzaehlen(s);
  };
  return { schluessel: `session:${s.id}`, art: "session", name: s.name, oeffnen };
}

/** Die Felder auf Heute: zuerst Weitermachen und Wiederholen, dann die Themen, in der Reihenfolge der Ansicht. */
export async function heuteEintraegeLaden(vorlagen: readonly GespeicherteVorlage[], aktionen: Aktionen): Promise<RadEintrag[]> {
  const kartenwahl = gemerkteKartenwahl(vorlagen);
  const { wahl, zeit } = kartenwahl;
  const [weiter, sessions, auswahl, themen] = await Promise.all([
    weitermachenLaden(),
    wiederholSessionsLaden(),
    wiederholenLaden(wahl, zeit, true),
    themenkartenLaden(),
  ]);
  const eintraege: RadEintrag[] = [];
  for (const s of weiter.ok ? weiter.wert : []) {
    eintraege.push({
      schluessel: `session:${s.id}`,
      art: "session",
      name: s.name,
      oeffnen: () => {
        void sessionUnterbrechen(s.id, true).then((ergebnis) => {
          if (ergebnis.ok) aktionen.session(s.id);
        });
      },
    });
  }
  for (const set of auswahl.ok ? auswahl.wert.sets : []) eintraege.push(stapelEintrag(set, true, aktionen, kartenwahl));
  // Ticket 482: am längsten Fälliges zuerst, wie in der Liste der Übersicht.
  const nachFaelligkeit = (sessions.ok ? sessions.wert : []).sort((a, b) => a.faellig.localeCompare(b.faellig));
  for (const s of nachFaelligkeit) eintraege.push(nacherzaehlEintrag(s, aktionen));
  for (const th of themen.ok ? themen.wert : []) {
    eintraege.push({
      schluessel: `thema:${th.id}`,
      art: "thema",
      name: th.name,
      oeffnen: () => {
        aktionen.thema(th.id);
      },
    });
  }
  return eintraege;
}

/** Ticket 570: Die Felder auf der Themenseite, nur Lernziele, deren Grundlagen sitzen. "Öffnen" beginnt eine Session damit. */
export async function themaEintraegeLaden(themaId: string, beginnen: (lernzielId: string) => void): Promise<RadEintrag[]> {
  const [ziele, plan] = await Promise.all([lernzieleLaden(themaId), lernzielplanLaden(themaId)]);
  if (!ziele.ok) return [];
  return lernbareZiele(ziele.wert, plan.ok ? plan.wert : null).map((z) => ({
    schluessel: `lernziel:${z.id}`,
    art: "lernziel" as const,
    name: z.wortlaut,
    // "die Symptome der …" heisst auf dem Feld "Symptome": ab dem ersten Wort mit grossem Buchstaben.
    kurz: z.wortlaut.slice(Math.max(0, z.wortlaut.search(/(?<!\S)\S*\p{Lu}/u))),
    oeffnen: () => {
      beginnen(z.id);
    },
  }));
}

/** Das Tortenrad, 24er-Raster, Strich wie Material Symbols Outlined. Das Feld unter dem Zeiger ist in Wollfarbe gefüllt. */
function RadSymbol() {
  return (
    <svg className="rs" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path className="akzent" d="M12 13.4L8.75 5.55A8.5 8.5 0 0 1 15.25 5.55Z" stroke="none" />
      <circle cx="12" cy="13.4" r="8.5" />
      <path d="M8.75 5.55l6.5 15.7M15.25 5.55l-6.5 15.7M4.15 10.15l15.7 6.5M19.85 10.15l-15.7 6.5" strokeWidth="1.2" />
      <path d="M9.8 1.2h4.4L12 5.4Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Das Symbol in der Reihe mit Streak und XP, ohne Zahl. Ohne Socke grau, mit Tooltip, und es öffnet nichts. */
export function RadKnopf(props: { besitz: number; oeffnen: () => void }) {
  const t = useT();
  const leer = props.besitz < 1;
  const name = leer ? t("gluecksrad.ohne_socke") : t("gluecksrad.titel");
  return (
    <button
      type="button"
      className={`rad-knopf${leer ? " leer" : ""}`}
      aria-label={name}
      aria-disabled={leer}
      title={leer ? undefined : name}
      onClick={() => {
        if (!leer) props.oeffnen();
      }}
    >
      <RadSymbol />
      {leer && <span className="tipp">{name}</span>}
    </button>
  );
}

interface Feld {
  eintrag: RadEintrag;
  farbe: number;
  kreuz: boolean;
}
type Phase = "ruht" | "dreht" | "fertig";

/** Klein unter 480 px Breite, wie das Handy im Prototyp: kleineres Rad, kleinere Schrift, langer Zipfel. */
function useHandy(): boolean {
  const [handy, setHandy] = useState(() => window.matchMedia("(max-width: 480px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 480px)");
    const wechsel = () => {
      setHandy(m.matches);
    };
    m.addEventListener("change", wechsel);
    return () => {
      m.removeEventListener("change", wechsel);
    };
  }, []);
  return handy;
}

const sanft = (p: number) => (p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p));

/** Ein Feld als Keil, mit Band am Rand, Symbol der Art, Kurzname, Kreuz und Rand für das Ergebnis. */
function FeldKeil(props: { feld: Feld; i: number; w: number; r: number; handy: boolean; sieger: boolean; klick: () => void }) {
  const t = useT();
  const { feld, i, w, r } = props;
  const a = ((w / 2) * Math.PI) / 180;
  const x = r * Math.cos(a);
  const y = r * Math.sin(a);
  const [hell, kraeftig] = FARBEN[feld.farbe % FARBEN.length] ?? FARBEN[0] ?? ["#fff", "#000"];
  const keil = `M0 0 L${String(x)} ${String(-y)} A${String(r)} ${String(r)} 0 0 1 ${String(x)} ${String(y)} Z`;
  const rb = r - 3.5;
  const xb = rb * Math.cos(a * 0.985);
  const yb = rb * Math.sin(a * 0.985);
  const gross = props.handy ? 12 : 13.5;
  const sym = props.handy ? 17 : 19;
  const voll = `${t(ART_NAME[feld.eintrag.art])}: ${feld.eintrag.name}`;
  return (
    <g
      className={`feld${feld.kreuz ? " kreuz" : ""}${props.sieger ? " sieger" : ""}`}
      transform={`rotate(${String(i * w)})`}
      role="button"
      tabIndex={0}
      aria-label={feld.kreuz ? t("gluecksrad.feld_entfernen", { name: voll }) : voll}
      onClick={props.klick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          props.klick();
        }
      }}
    >
      <path className="flaeche" d={keil} fill={hell} stroke="#f7f5ef" strokeWidth="1.5" strokeLinejoin="round" />
      <path className="band" d={`M${String(xb)} ${String(-yb)} A${String(rb)} ${String(rb)} 0 0 1 ${String(xb)} ${String(yb)}`} fill="none" stroke={kraeftig} strokeWidth="5" />
      <svg className="art" x={r - 14 - sym} y={-sym / 2} width={sym} height={sym} viewBox="0 -960 960 960">
        <path d={ICON_PFADE[ART_SYMBOL[feld.eintrag.art]]} fill={kraeftig} />
      </svg>
      <text x={r - 20 - sym} y="0" textAnchor="end" dominantBaseline="central" fontSize={gross}>
        {kurzname(feld.eintrag.kurz ?? feld.eintrag.name)}
      </text>
      <path className="siegerrand" d={keil} fill="none" stroke="#0f2e27" strokeWidth="2.5" strokeLinejoin="round" />
      <svg className="x" x={r * 0.6 - 17} y="-17" width="34" height="34" viewBox="0 -960 960 960">
        <path d={ICON_PFADE.close} fill="#b91c1c" />
      </svg>
    </g>
  );
}

/** Turnys Arm, wie die Arme in TurnyFigur.tsx. */
function Arm() {
  return (
    <>
      <path d="M3 101 C-3 112 -6 124 4 130 C14 135 27 127 35 120 C42 113 37 102 28 104 C22 105 19 107 14 108 Z" fill="#00A676" />
      <path d="M12 109 C18 108 22 104 28 103 M8 131 C17 132 27 127 35 120" fill="none" stroke="#008A62" strokeWidth="2" strokeLinecap="round" />
    </>
  );
}

/** Turny aus TurnyFigur.tsx mit zwei Armen. Der rechte Arm schwingt um die Spitze des mittleren Halbkreises. */
function RadTurny(props: { breite: number; froh: boolean; links: number; oben: number; armRef: React.Ref<SVGGElement>; koerperRef: React.Ref<SVGGElement> }) {
  return (
    <svg
      className={props.froh ? "rad-turny fertig" : "rad-turny"}
      width={props.breite}
      height={(props.breite * 186) / 120}
      viewBox="0 -2 120 186"
      style={{ left: props.links, top: props.oben }}
      aria-hidden="true"
    >
      <g ref={props.koerperRef}>
        <path d="M0 0 H120 A60 60 0 0 1 0 0 Z" fill="#00A676" />
        <circle cx="44" cy="22" r="5.5" fill="#0F2E27" />
        <circle cx="76" cy="22" r="5.5" fill="#0F2E27" />
        <circle cx="46" cy="20" r="1.8" fill="#fff" />
        <circle cx="78" cy="20" r="1.8" fill="#fff" />
        <circle cx="32" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
        <circle cx="88" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
        <path className="ruhig" d="M53 34 Q60 41 67 34" fill="none" stroke="#0F2E27" strokeWidth="3.2" strokeLinecap="round" />
        <path className="froh" d="M51 33 Q60 45 69 33 Z" fill="#0F2E27" stroke="#0F2E27" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M0 182 A60 60 0 0 1 120 182 Z" fill="#00A676" />
        <path d="M0 120 A60 60 0 0 1 120 120 Z" fill="#00A676" />
        <Arm />
        <g ref={props.armRef}>
          <g transform="translate(120 0) scale(-1 1)">
            <Arm />
          </g>
        </g>
        <path className="stern" d="M136 44 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 Z" fill="#F2C14E" />
      </g>
    </svg>
  );
}

/**
 * Die Karte mit dem Rad, in der Mitte über der Ansicht. Turned füllt höchstens 8 Felder in der Reihenfolge der Ansicht.
 * Ein Klick auf ein Feld zeigt ein Kreuz, ein zweiter entfernt es, kostenlos. Der Server wählt das Feld und zählt die
 * Socke ab, danach läuft das Rad dorthin aus. Mit "weniger Bewegung" steht es sofort.
 */
export function Gluecksrad(props: {
  /** Wo das Rad steht. */
  ansicht: "heute" | "thema";
  laden: () => Promise<RadEintrag[]>;
  besitz: number;
  besitzGeaendert: (n: number) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const handy = useHandy();
  const id = useId();
  const [felder, setFelder] = useState<Feld[] | null>(null);
  const [phase, setPhase] = useState<Phase>("ruht");
  const [sieger, setSieger] = useState<RadEintrag | null>(null);
  const [rot, setRot] = useState(0);
  const [hinweis, setHinweis] = useState<Schluessel | null>(null);
  const [blaseWeg, setBlaseWeg] = useState(false);
  const drehRef = useRef<SVGGElement>(null);
  const nadelRef = useRef<SVGGElement>(null);
  const armRef = useRef<SVGGElement>(null);
  const koerperRef = useRef<SVGGElement>(null);
  const bildRef = useRef<number | undefined>(undefined);
  const phaseRef = useRef<Phase>("ruht");
  phaseRef.current = phase;

  useEffect(() => {
    let aktuell = true;
    void props.laden().then((eintraege) => {
      if (aktuell) setFelder(eintraege.slice(0, GLUECKSRAD_FELDER_MAX).map((eintrag, i) => ({ eintrag, farbe: i, kreuz: false })));
    });
    return () => {
      aktuell = false;
    };
    // Einmal beim Öffnen laden.
  }, []);

  // Erst beim Schliessen anhalten: Ein neues `schliessen` nach dem Abzählen der Socke darf den Dreh nicht abbrechen.
  useEffect(
    () => () => {
      if (bildRef.current !== undefined) cancelAnimationFrame(bildRef.current);
    },
    [],
  );

  /** Die Sprechblase blendet kurz aus und mit dem neuen Text wieder ein, wie im Prototyp. */
  function blaseWechseln(dann: () => void) {
    setBlaseWeg(true);
    window.setTimeout(() => {
      dann();
      setBlaseWeg(false);
    }, 200);
  }

  function feldKlick(f: Feld) {
    if (phase === "dreht" || !felder) return;
    if (phase === "fertig") {
      setPhase("ruht");
      setSieger(null);
    }
    setHinweis(null);
    if (!f.kreuz) {
      if (felder.length <= GLUECKSRAD_FELDER_MIN) {
        setHinweis("gluecksrad.mindestens_zwei");
        return;
      }
      setFelder(felder.map((x) => ({ ...x, kreuz: x === f })));
    } else setFelder(felder.filter((x) => x !== f));
  }

  const mitKreuz = felder?.some((f) => f.kreuz) ?? false;
  function kreuzAufheben() {
    if (mitKreuz) setFelder((alt) => alt && alt.map((f) => ({ ...f, kreuz: false })));
  }

  async function drehen() {
    if (phase === "dreht" || !felder || props.besitz < 1) return;
    // "Drehen" ist auch ein Klick neben das Feld: Ein Feld mit Kreuz dreht mit.
    const bleiben = felder.map((f) => ({ ...f, kreuz: false }));
    if (bleiben.length < GLUECKSRAD_FELDER_MIN) return;
    setHinweis(null);
    const antwort = await gluecksradDrehen({ ansicht: props.ansicht, felder: bleiben.map((f) => kurzname(f.eintrag.kurz ?? f.eintrag.name)) });
    if (!antwort.ok) {
      if (antwort.code === "keine_socke") props.besitzGeaendert(0);
      setHinweis(antwort.code === "keine_socke" ? "gluecksrad.keine_socke" : "fehler.allgemein");
      return;
    }
    const k = antwort.wert.ergebnis;
    props.besitzGeaendert(antwort.wert.sockenImBesitz);
    setFelder(bleiben);
    setSieger(null);
    const n = bleiben.length;
    const w = 360 / n;
    // Nie auf einer Grenze stehen bleiben.
    const ziel = -k * w + (Math.random() - 0.5) * w * 0.64;
    const ende = (eintrag: RadEintrag, rotEnde: number) => {
      setRot(((rotEnde % 360) + 360) % 360);
      setSieger(eintrag);
      blaseWechseln(() => {
        setPhase("fertig");
      });
    };
    const eintrag = bleiben[k]?.eintrag;
    if (!eintrag) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("fertig");
      setRot(((ziel % 360) + 360) % 360);
      setSieger(eintrag);
      return;
    }
    blaseWechseln(() => {
      setPhase("dreht");
    });
    setPhase("dreht");
    animieren(rot, ziel, w, (rotEnde) => {
      window.setTimeout(() => {
        ende(eintrag, rotEnde);
      }, 350);
    });
  }

  /** Anlauf 0,5 s, Schwung 0,4 s, Auslaufen 4,6 s, Stillstand, Ergebnis. Die Werte aus dem Prototyp. */
  function animieren(start: number, ziel: number, w: number, fertig: (rot: number) => void) {
    const AUSHOLEN = 9;
    const T0 = 500;
    const TA = 400;
    const TD = 4600;
    const ab = start + AUSHOLEN;
    const gesamt = 720 + ((((ab - ziel) % 360) + 360) % 360);
    const v0 = gesamt / (TA / 2 + TD / 3);
    let t0: number | null = null;
    let vorher = 0;
    let letzte: number | null = null;
    let na = 0;
    let nv = 0;
    let rotVorher = start;
    const bild = (jetzt: number) => {
      if (t0 === null) {
        t0 = jetzt;
        vorher = jetzt;
      }
      const t = jetzt - t0;
      const dt = Math.min(40, jetzt - vorher);
      vorher = jetzt;
      let rotJetzt: number;
      let armw: number;
      let hub = 0;
      if (t < T0) {
        const p = sanft(t / T0);
        rotJetzt = start + AUSHOLEN * p;
        armw = 112 * p;
        hub = 4 * p;
      } else {
        const u = t - T0;
        const weg = u < TA ? (v0 * u * u) / (2 * TA) : (v0 * TA) / 2 + ((v0 * TD) / 3) * (1 - Math.pow(1 - Math.min(1, (u - TA) / TD), 3));
        rotJetzt = ab - weg;
        armw = u < 320 ? 112 + 73 * (1 - Math.pow(1 - u / 320, 2)) : u < 1500 ? 185 * (1 - sanft((u - 320) / 1180)) : 0;
        if (u < 380) hub = 4 * (1 - u / 380) - 6 * Math.sin((Math.PI * u) / 380);
      }
      // Die Nadel federt an jedem Stift, umso stärker, je schneller das Rad läuft.
      const tempo = Math.abs(rotJetzt - rotVorher) / Math.max(1, dt);
      rotVorher = rotJetzt;
      const stift = Math.floor((rotJetzt + w / 2) / w);
      if (letzte !== null && stift !== letzte && t > T0) nv += Math.min(0.5, 0.12 + tempo * 0.6);
      letzte = stift;
      nv += (-0.02 * na - 0.16 * nv) * (dt / 16.7);
      na = Math.max(-4, Math.min(15, na + nv * dt));
      nv *= Math.pow(0.86, dt / 16.7);
      const r = radius;
      drehRef.current?.setAttribute("transform", `rotate(${String(rotJetzt)})`);
      nadelRef.current?.setAttribute("transform", `rotate(${String(na)} ${String(r + 15)} 0)`);
      // Der Arm streckt sich zum Rad.
      const lang = 1 + 0.75 * Math.min(1, armw / 112);
      armRef.current?.setAttribute("transform", `rotate(${String(armw)} 117 101) translate(117 101) scale(${String(lang)}) translate(-117 -101)`);
      koerperRef.current?.setAttribute("transform", `translate(0 ${String(hub)})`);
      if (t < T0 + TA + TD || Math.abs(na) > 0.3) {
        bildRef.current = requestAnimationFrame(bild);
        return;
      }
      nadelRef.current?.setAttribute("transform", "");
      armRef.current?.setAttribute("transform", "");
      koerperRef.current?.setAttribute("transform", "");
      fertig(rotJetzt);
    };
    bildRef.current = requestAnimationFrame(bild);
  }

  const radius = handy ? 142 : 170;
  const m = radius / 142;
  const tb = Math.round(60 * m);
  const r = radius;
  const d = 2 * r;
  const n = felder?.length ?? 0;
  const w = n > 0 ? 360 / n : 360;
  const k = (r * 0.135) / 14;
  const turnyLinks = Math.round(-10 * m);
  const turnyOben = Math.round(r + 104 * m);
  const blaseLinks = Math.round(tb - 10 * m + 14);
  // Auf dem Handy reicht der Zipfel bis nah an Turnys Mund: rechtes Ende des Munds, 3 px daneben.
  const s = tb / 120;
  const spitzeX = turnyLinks + 67 * s + 3;
  const spitzeY = turnyOben + (35.7 + 2) * s - (d + 6);
  const zipfelOben = 10 + 8;
  const zipfelUnten = 10 + 24;
  const zuWenig = felder !== null && felder.length < GLUECKSRAD_FELDER_MIN;
  const preis = (
    <span className="preis">
      {String(PREIS)}
      <SockenSymbol hoehe={14} />
    </span>
  );

  function blasenInhalt() {
    if (!felder) return <>{t("gluecksrad.laedt")}</>;
    if (zuWenig) return <>{t("gluecksrad.zu_wenig")}</>;
    if (phase === "dreht") return <>{t("gluecksrad.dreht")}</>;
    if (phase === "fertig" && sieger)
      return (
        <>
          {t("gluecksrad.ergebnis")}
          <div className="voll">
            <Icon name={ART_SYMBOL[sieger.art]} groesse={19} farbe={(FARBEN[felder.find((f) => f.eintrag === sieger)?.farbe ?? 0] ?? FARBEN[0])?.[1]} />
            <span>{`${t(ART_NAME[sieger.art])}: ${sieger.name}`}</span>
          </div>
          <div className="knoepfe">
            <button
              type="button"
              className="haupt"
              onClick={() => {
                props.schliessen();
                sieger.oeffnen();
              }}
            >
              {t("gluecksrad.oeffnen")}
            </button>
            <button type="button" className="link" disabled={props.besitz < 1} onClick={() => void drehen()}>
              {t("gluecksrad.nochmal")} {preis}
            </button>
          </div>
        </>
      );
    if (props.besitz < 1)
      return (
        <>
          {t("gluecksrad.fehlt_socke")}
          <div className="knoepfe">
            <button type="button" className="haupt" disabled>
              {t("gluecksrad.drehen")} {preis}
            </button>
          </div>
        </>
      );
    return (
      <>
        {hinweis ? t(hinweis) : t("gluecksrad.einladung")}
        <div className="knoepfe">
          <button type="button" className="haupt" onClick={() => void drehen()}>
            {t("gluecksrad.drehen")} {preis}
          </button>
        </div>
      </>
    );
  }

  return (
    <DialogHintergrund
      className="rad-hintergrund"
      beiEscape={() => {
        if (mitKreuz) kreuzAufheben();
        else if (phaseRef.current !== "dreht") props.schliessen();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && phase !== "dreht") props.schliessen();
      }}
    >
      <div
        className={handy ? "radkarte handy" : "radkarte"}
        role="dialog"
        aria-modal="true"
        aria-label={t("gluecksrad.titel")}
        onClick={(e) => {
          // Ein Klick neben die Felder hebt das Kreuz auf.
          if (!(e.target as Element).closest(".feld")) kreuzAufheben();
        }}
      >
        <div className="radkopf">
          <h2>{t("gluecksrad.titel")}</h2>
          <span className="besitz" title={t("gluecksrad.besitz")}>
            {String(props.besitz)}
            <SockenSymbol hoehe={16} />
          </span>
          <button
            type="button"
            className="symbol"
            title={t("gluecksrad.schliessen")}
            aria-label={t("gluecksrad.schliessen")}
            onClick={() => {
              if (phase !== "dreht") props.schliessen();
            }}
          >
            <Icon name="close" groesse={22} />
          </button>
        </div>
        <div className="buehne" style={{ width: d, height: d + 6 }}>
          <svg className={`rad ${phase}`} width={d} height={d} viewBox={`${String(-r)} ${String(-r)} ${String(d)} ${String(d)}`} aria-label={t("gluecksrad.rad")} role="group">
            <defs>
              <filter id={`${id}schatten`} x="-20%" y="-20%" width="140%" height="150%">
                <feGaussianBlur stdDeviation="7" />
              </filter>
            </defs>
            <circle cx="0" cy="8" r={r - 2} fill="#0f2e27" opacity=".22" filter={`url(#${id}schatten)`} />
            <circle r={r + 2} fill="#0f2e27" />
            <circle r={r} fill="#f7f5ef" />
            <g ref={drehRef} transform={`rotate(${String(rot)})`}>
              {(felder ?? []).map((f, i) => (
                <FeldKeil
                  key={f.eintrag.schluessel}
                  feld={f}
                  i={i}
                  w={w}
                  r={r}
                  handy={handy}
                  sieger={phase === "fertig" && sieger === f.eintrag}
                  klick={() => {
                    feldKlick(f);
                  }}
                />
              ))}
              {(felder ?? []).map((f, i) => {
                const a = ((i + 0.5) * w * Math.PI) / 180;
                return <circle key={f.eintrag.schluessel} cx={(r - 3.5) * Math.cos(a)} cy={(r - 3.5) * Math.sin(a)} r="2.2" fill="#f7f5ef" />;
              })}
              <circle r={r * 0.135 + 4} fill="#f7f5ef" />
              {/* Die Nabe als Wollknäuel, wie der Knäuel in TurnyFigur.tsx. */}
              <g transform={`scale(${String(k)}) translate(-104 -170)`}>
                <circle cx="104" cy="170" r="14" fill="#E07A5F" stroke="#B9563D" strokeWidth="2" />
                <path d="M94 164 Q104 160 113 168 M92 172 Q103 166 111 177 M98 181 Q98 170 106 158" fill="none" stroke="#B9563D" strokeWidth="2" strokeLinecap="round" />
              </g>
            </g>
            {/* Der Zeiger rechts als Stricknadel. */}
            <g ref={nadelRef} strokeLinecap="round">
              <path d={`M${String(r + 15)} 0 L${String(r - 13)} 0`} stroke="#7A4A1F" strokeWidth="7" />
              <path d={`M${String(r + 15)} 0 L${String(r - 13)} 0`} stroke="#F0CB92" strokeWidth="3.4" />
              <circle cx={r + 15} cy="0" r="4.8" fill="#F0CB92" stroke="#7A4A1F" strokeWidth="2" />
            </g>
          </svg>
          <RadTurny breite={tb} froh={phase === "fertig"} links={turnyLinks} oben={turnyOben} armRef={armRef} koerperRef={koerperRef} />
        </div>
        <div className="blasenzeile" style={{ width: d, paddingLeft: blaseLinks, minHeight: Math.round(60 * m) + 62 }}>
          <div className={blaseWeg ? "blase weg" : "blase"} aria-live="polite">
            {blasenInhalt()}
          </div>
          {handy && (
            <svg
              className="blase-zipfel"
              style={{ left: spitzeX, top: spitzeY }}
              width={blaseLinks + 2 - spitzeX}
              height={zipfelUnten - spitzeY}
              aria-hidden="true"
            >
              <polygon points={`0,0 ${String(blaseLinks + 2 - spitzeX)},${String(zipfelOben - spitzeY)} ${String(blaseLinks + 2 - spitzeX)},${String(zipfelUnten - spitzeY)}`} fill="#fff" />
              <polyline
                points={`${String(blaseLinks + 0.5 - spitzeX)},${String(zipfelOben - spitzeY + 0.6)} 0.5,0.5 ${String(blaseLinks + 0.5 - spitzeX)},${String(zipfelUnten - spitzeY - 0.4)}`}
                fill="none"
                stroke="#dcd6c8"
                strokeWidth="1"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>
      </div>
    </DialogHintergrund>
  );
}
