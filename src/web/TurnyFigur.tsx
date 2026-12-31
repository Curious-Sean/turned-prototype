import { useId } from "react";

/** Ticket 228: Was Turnys Figur zeigt. "aus": Stricken in den Einstellungen aus, Turny wie im Mockup. */
export type Figur = "aus" | "strickt" | "ruht" | "fertig" | "traurig";

const GRUEN = "#00A676";
const SCHATTEN = "#008A62";
// Ticket 748: Die Farbe der Wolle kommt vom Theme.
const WOLLE = "var(--wolle)";
const WOLLE_DUNKEL = "var(--wolle-dunkel)";
const WOLLE_HELL = "var(--wolle-hell)";
const HOLZ = "#F0CB92";
const HOLZ_DUNKEL = "#7A4A1F";

/**
 * Turny mit Kopf und Körper im Fenster, wie `#lbTurny` im Mockup. Den Körper blendet der Flug ein und aus. Ticket 239:
 * Mit dem Stricken laufen die Spitzen des mittleren Halbkreises zu Armen aus. Die Hände umschliessen zwei Nadeln, an der
 * linken hängt eine Socke, deren Schaft mit `anteil` wächst. Der Faden kommt vom Knäuel über die rechte Nadel.
 * Angefangen zeigt die Figur schon eine kleine Socke, so ist das Stück von Beginn an erkennbar. Fertig hält Turny die
 * Socke hoch, traurig liegt der Faden aufgeribbelt vor ihm. Die Figur liefert später der Gründer (04-oberflaeche.md).
 */
export function TurnyFigur(props: {
  svgRef?: React.Ref<SVGSVGElement>;
  zustand: Figur;
  anteil: number;
  beschriftung: { name: string; stand: string } | null;
}) {
  const z = props.zustand;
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
    <svg ref={props.svgRef} className={`pomodoro-turny-figur ${z}`} width="42" height="65" viewBox="0 -2 120 186" {...vorlesen}>
      <path d="M0 0 H120 A60 60 0 0 1 0 0 Z" fill={GRUEN} />
      {z === "strickt" ? (
        // Ticket 308, entschieden am 21.12.2026 vom Gründer: Beim Stricken schaut Turny leicht nach unten auf die Nadeln.
        // Die Pupillen sitzen tiefer, die Lider decken den oberen Rand der Augen.
        <>
          <circle cx="44" cy="25" r="5.5" fill="#0F2E27" />
          <circle cx="76" cy="25" r="5.5" fill="#0F2E27" />
          <circle cx="45.5" cy="27" r="1.5" fill="#fff" />
          <circle cx="77.5" cy="27" r="1.5" fill="#fff" />
          <rect x="37" y="17" width="14" height="5.5" fill={GRUEN} />
          <rect x="69" y="17" width="14" height="5.5" fill={GRUEN} />
        </>
      ) : (
        <>
          <circle cx="44" cy="22" r="5.5" fill="#0F2E27" />
          <circle cx="76" cy="22" r="5.5" fill="#0F2E27" />
          <circle cx="46" cy="20" r="1.8" fill="#fff" />
          <circle cx="78" cy="20" r="1.8" fill="#fff" />
        </>
      )}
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
        <path d="M0 182 A60 60 0 0 1 120 182 Z" fill={GRUEN} />
        <path d="M0 120 A60 60 0 0 1 120 120 Z" fill={GRUEN} />
        {(z === "strickt" || z === "ruht") && <Strickend angefangen={z === "strickt" || props.beschriftung !== null} anteil={props.anteil} />}
        {z === "fertig" && <Fertig />}
        {z === "traurig" && <Traurig />}
      </g>
    </svg>
  );
}

/**
 * Ticket 353, entschieden am 21.12.2026 vom Gründer: die fertige Socke aus dem Pomodoro-Fenster allein, als Symbol für
 * die Zahl der fertigen Socken im Profil. Der Ausschnitt umfasst genau die Socke, die Turny fertig hochhält.
 */
export function SockenSymbol(props: { hoehe: number; className?: string }) {
  return (
    <svg className={props.className} height={props.hoehe} width={Math.round((props.hoehe * 80) / 86)} viewBox="1 97 80 86" aria-hidden="true">
      <Socke anteil={1} fertig />
    </svg>
  );
}

function Strickend(props: { angefangen: boolean; anteil: number }) {
  return (
    <>
      <Knaeuel />
      {/* Linker Arm, linke Nadel und Socke bewegen sich als Ganzes, ebenso rechter Arm, rechte Nadel und Faden. */}
      <g className="pomodoro-hand links">
        <Arm />
        <g className="pomodoro-socke">{props.angefangen ? <Socke anteil={props.anteil} /> : <Anschlag />}</g>
        <Nadel von={[13, 113]} bis={[89, 100]} />
        <Maschen />
        <Finger />
      </g>
      <g className="pomodoro-hand rechts">
        <path d="M74 103 Q84 92 92 108 Q99 122 108 134 Q117 148 108 164" fill="none" stroke={WOLLE} strokeWidth="3.2" strokeLinecap="round" />
        <g transform="translate(120 0) scale(-1 1)">
          <Arm />
          <Nadel von={[14, 124]} bis={[70, 80]} />
        </g>
        {/* Der Faden liegt um die rechte Nadel. */}
        <path d="M66 99 Q64 91 71 90 M71 103 Q69 95 76 94" fill="none" stroke={WOLLE} strokeWidth="3.4" strokeLinecap="round" />
        <g transform="translate(120 0) scale(-1 1)">
          <Finger />
        </g>
      </g>
    </>
  );
}

/** Ein Arm: Der Umriss des mittleren Halbkreises läuft über die Spitze hinaus und biegt nach vorn zur Hand. */
function Arm() {
  return (
    <>
      <path d="M3 101 C-3 112 -6 124 4 130 C14 135 27 127 35 120 C42 113 37 102 28 104 C22 105 19 107 14 108 Z" fill={GRUEN} />
      <path d="M12 109 C18 108 22 104 28 103 M8 131 C17 132 27 127 35 120" fill="none" stroke={SCHATTEN} strokeWidth="2" strokeLinecap="round" />
    </>
  );
}

/** Die Finger schliessen sich vorn um die Nadel. */
function Finger() {
  return (
    <>
      <path d="M26 104 Q37 100 39 110 Q39 118 30 120 Q23 112 26 104 Z" fill={GRUEN} />
      <path d="M26 104 Q23 112 30 120" fill="none" stroke={SCHATTEN} strokeWidth="2" strokeLinecap="round" />
    </>
  );
}

/** Eine Nadel aus hellem Holz mit Knopf, umrandet wie Socke und Knäuel. */
function Nadel(props: { von: [number, number]; bis: [number, number] }) {
  const [x, y] = props.von;
  const d = `M${String(x)} ${String(y)} L${props.bis.join(" ")}`;
  return (
    <g strokeLinecap="round">
      <path d={d} stroke={HOLZ_DUNKEL} strokeWidth="7" />
      <path d={d} stroke={HOLZ} strokeWidth="3.4" />
      <circle cx={x} cy={y} r="4.6" fill={HOLZ} stroke={HOLZ_DUNKEL} strokeWidth="2" />
    </g>
  );
}

/** Die Maschen sitzen als Schlaufen auf der linken Nadel. */
function Maschen() {
  return (
    <path
      d={[43, 50, 57, 64, 71].map((x) => `M${String(x)} ${String(113 - (x - 43) * 0.17)} q-1 -10 3 -10 q4 0 3 9`).join(" ")}
      fill="none"
      stroke={WOLLE}
      strokeWidth="3.2"
      strokeLinecap="round"
    />
  );
}

/** Vor dem ersten Lernblock: nur die angeschlagenen Reihen. */
function Anschlag() {
  return <path d="M41 109 L78 103 V115 Q60 122 41 121 Z" fill={WOLLE} stroke={WOLLE_DUNKEL} strokeWidth="2" strokeLinejoin="round" />;
}

/** Die Socke hängt mit dem Bund oben. `anteil` verlängert den Schaft und lässt den Fuss bis zur vollen Grösse wachsen. */
function Socke(props: { anteil: number; fertig?: boolean }) {
  const id = useId();
  const a = props.anteil;
  const fuss = 0.72 + 0.28 * Math.min(1, a / 0.5);
  const oben = props.fertig ? 100 : 106;
  const knoechel = oben + 15 + 31 * a;
  const n = (wert: number) => String(Math.round(wert * 10) / 10);
  const spitze = 42 - 34 * fuss;
  const sohle = knoechel + 34 * fuss;
  const umriss = `M42 ${n(oben + (props.fertig ? 0 : 3))} L78 ${n(oben - (props.fertig ? 0 : 3))} V${n(sohle - 14 * fuss)} Q78 ${n(sohle)} ${n(78 - 16 * fuss)} ${n(sohle)} H${n(spitze + 13 * fuss)} C${n(spitze - 5 * fuss)} ${n(sohle)} ${n(spitze - 4 * fuss)} ${n(sohle - 23 * fuss)} ${n(spitze + 13 * fuss)} ${n(sohle - 23 * fuss)} Q42 ${n(sohle - 24 * fuss)} 42 ${n(knoechel)} Z`;
  return (
    <>
      <defs>
        <clipPath id={`${id}form`}>
          <path d={umriss} />
        </clipPath>
        <pattern id={`${id}maschen`} width="7.2" height="6" patternUnits="userSpaceOnUse" x="42" y={n(oben)}>
          <path d="M0 0 L3.6 4 L7.2 0" fill="none" stroke={WOLLE_DUNKEL} strokeWidth="1.4" opacity=".55" />
        </pattern>
      </defs>
      <path d={umriss} fill={WOLLE} />
      <g clipPath={`url(#${id}form)`}>
        {/* Spitze und Ferse hell abgesetzt: daran erkennt man die Socke auch klein. */}
        <circle cx={n(spitze)} cy={n(sohle - 11 * fuss)} r={n(15 * fuss)} fill={WOLLE_HELL} />
        <circle cx="80" cy={n(sohle)} r={n(20 * fuss)} fill={WOLLE_HELL} />
        {props.fertig && <rect x="40" y={oben} width="40" height="12" fill={WOLLE_HELL} />}
        <rect x="0" y={n(oben - 6)} width="120" height="100" fill={`url(#${id}maschen)`} />
      </g>
      <path d={umriss} fill="none" stroke={WOLLE_DUNKEL} strokeWidth="2" strokeLinejoin="round" />
    </>
  );
}

function Knaeuel() {
  return (
    <>
      <circle cx="104" cy="170" r="14" fill={WOLLE} stroke={WOLLE_DUNKEL} strokeWidth="2" />
      <path d="M94 164 Q104 160 113 168 M92 172 Q103 166 111 177 M98 181 Q98 170 106 158" fill="none" stroke={WOLLE_DUNKEL} strokeWidth="2" strokeLinecap="round" />
    </>
  );
}

function Fertig() {
  return (
    <>
      <Nadel von={[90, 134]} bis={[108, 164]} />
      <Nadel von={[113, 132]} bis={[100, 164]} />
      <Knaeuel />
      <Arm />
      <g transform="translate(120 0) scale(-1 1)">
        <Arm />
      </g>
      <Socke anteil={1} fertig />
      <Finger />
      <g transform="translate(120 0) scale(-1 1)">
        <Finger />
      </g>
      <path d="M104 70 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 Z" fill="#F2C14E" />
    </>
  );
}

function Traurig() {
  return (
    <>
      <Nadel von={[90, 134]} bis={[108, 164]} />
      <Nadel von={[113, 132]} bis={[100, 164]} />
      <Knaeuel />
      <path d="M92 176 Q80 186 74 174 Q70 162 60 170 Q50 180 60 183 Q72 184 62 168 Q50 156 42 170 Q36 184 24 176" fill="none" stroke={WOLLE} strokeWidth="3.2" strokeLinecap="round" />
      <HaengenderArm />
      <g transform="translate(120 0) scale(-1 1)">
        <HaengenderArm />
      </g>
    </>
  );
}

function HaengenderArm() {
  return (
    <>
      <path d="M18 100 Q16 122 20 140" fill="none" stroke={SCHATTEN} strokeWidth="4" strokeLinecap="round" />
      <path d="M4 98 C-4 114 -3 134 4 145 C9 152 20 149 20 140 C20 128 16 116 18 100 Z" fill={GRUEN} />
    </>
  );
}
