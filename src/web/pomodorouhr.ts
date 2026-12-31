// Die Regeln der Pomodoro-Uhr ohne Darstellung: Lernblöcke und Pausen, Batterie, Schonfrist und Turnys Strickstück
// (04-oberflaeche.md, "Timer und Energie"). Die Ansicht `Pomodoro.tsx` zeigt den Stand und meldet, was die Person tut.

// Startwerte und Kurve der Lernzeit-Batterie ohne Evidenz (04-oberflaeche.md, 06-offene-punkte.md), wie im Mockup.
const ENERGIE_START = 80;
/** Die Batterie sinkt beim Lernen um 0,5 % pro Minute und lädt in der Pause um 2 % pro Minute. */
const SINKT_PRO_SEKUNDE = 1 / 120;
const LAEDT_PRO_SEKUNDE = 1 / 30;
/** Unter diesem Stand rät Turny zur Pause. Erst ab `WIEDER_GUT` rät er beim nächsten Absinken erneut. */
const TIEF = 25;
const WIEDER_GUT = 40;
/**
 * Ticket 252, entschieden am 20.12.2026 vom Gründer: In den ersten 10 Sekunden eines Lernblocks kostet ein Abbruch Turny
 * nichts. Die Frist zählt ab dem Anfang des Lernblocks, nicht ab "Weiter".
 */
const FRIST_SEKUNDEN = 10;

/** Ticket 736, entschieden am 31.12.2026 vom Gründer: kein Lernblock unter 5 Minuten. */
const LERNBLOCK_MIN = 5;
export const LERNBLOCK_MAX = 120;
/** Schritt von − und + beim Lernblock im Fenster. */
export const LERNBLOCK_SCHRITT = 5;
/** Ticket 228: − und + ändern die Lernzeit um 15 Minuten, bis 4 Stunden. */
export const LERNZEIT_SCHRITT = 15;
const LERNZEIT_MAX = 240;

/** Ticket 731: Ein kürzerer Rest an Lernzeit nach der letzten Pause fällt weg, in Minuten. */
const REST_MIN = 5;

export type Phase = "lernen" | "pause";

/** Was die Person einstellt, in Minuten. Die Lernzeit umfasst alle Lernblöcke und Pausen. */
export interface Zeitplan {
  lernzeit: number;
  lernblock: number;
  pause: number;
}

/** Lernzeit und Lernblock zu Beginn, wie im Mockup. Ticket 547: "Zurücksetzen" stellt alle drei Werte her. */
export const PLAN_START: Zeitplan = { lernzeit: 90, lernblock: 25, pause: 5 };

/** Ticket 228: ein Lernblock oder eine Pause der Lernzeit, in Sekunden ab ihrem Anfang. Wie `segsOf` im Mockup. */
interface Abschnitt {
  phase: Phase;
  start: number;
  laenge: number;
}

/**
 * Ticket 227: Turnys angefangenes Strickstück. `ziel`: die Restzeit des Lernblocks beim Anfang, in Sekunden. So ist das
 * Stück mit dem Ende des Lernblocks fertig, auch wenn Turny nach einem Abbruch mitten im Block neu angefangen hat.
 */
interface Stueck {
  gestrickt: number;
  ziel: number;
}

export interface Uhr {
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
  /** Ticket 547: zu Ende gelaufene Pausen seit dem Laden der Seite. Jede Erhöhung meldet das Ende einer Pause. */
  pausenVorbei: number;
}

export const UHR_START: Uhr = { vergangen: 0, laeuft: false, energie: ENERGIE_START, tief: false, stueck: null, fertige: 0, pausenVorbei: 0 };

/** Wo die Lernzeit steht. */
export interface Stand {
  phase: Phase;
  /** Sekunden bis zum Ende der Phase. */
  rest: number;
  /** Die Lernzeit ist abgelaufen. */
  um: boolean;
  abschnitt: Abschnitt;
  /** Alle Lernblöcke und Pausen der Lernzeit. */
  abschnitte: Abschnitt[];
  /** Die nächste Pause, solange die Person in einem Lernblock ist. */
  naechstePause: Abschnitt | undefined;
  /** Ticket 730: Sekunde, in der die Lernzeit endet. Früher als die eingestellte Lernzeit, wenn eine Pause am Schluss wegfällt. */
  ende: number;
  /** Ticket 252: Sekunden der Schonfrist am Anfang des Lernblocks, 0 oder weniger ausserhalb. */
  fristRest: number;
}

/**
 * Teilt die Lernzeit in Lernblöcke und Pausen. Der letzte Lernblock endet mit der Lernzeit, auch mitten im Block. Ticket 730,
 * entschieden am 30.12.2026 vom Gründer: Eine Pause am Schluss fällt weg, ganz oder angefangen. Ticket 731, gleich entschieden:
 * Bleiben nach der letzten Pause weniger als `REST_MIN` Lernzeit, fallen dieser Rest und die Pause weg. Anders als `segsOf` im Mockup.
 */
function abschnitteVon({ lernzeit, lernblock, pause }: Zeitplan): Abschnitt[] {
  const ende = lernzeit * 60;
  const liste: Abschnitt[] = [];
  let t = 0;
  while (t < ende) {
    const lernen = Math.min(lernblock * 60, ende - t);
    liste.push({ phase: "lernen", start: t, laenge: lernen });
    t += lernen;
    if (t >= ende) break;
    if (ende - t - pause * 60 < REST_MIN * 60) break;
    liste.push({ phase: "pause", start: t, laenge: pause * 60 });
    t += pause * 60;
  }
  return liste;
}

export function standVon({ vergangen }: Uhr, plan: Zeitplan): Stand {
  const abschnitte = abschnitteVon(plan);
  const letzter = abschnitte[abschnitte.length - 1] as Abschnitt;
  const abschnitt = abschnitte.find((a) => vergangen >= a.start && vergangen < a.start + a.laenge) ?? letzter;
  const ende = abschnitt.start + abschnitt.laenge;
  const um = vergangen >= ende && abschnitt === letzter;
  const lernt = !um && abschnitt.phase === "lernen";
  const naechstePause = lernt ? abschnitte.find((a) => a.phase === "pause" && a.start > vergangen) : undefined;
  return {
    phase: abschnitt.phase,
    rest: um ? 0 : ende - vergangen,
    um,
    abschnitt,
    abschnitte,
    naechstePause,
    ende: letzter.start + letzter.laenge,
    fristRest: lernt ? FRIST_SEKUNDEN - (vergangen - abschnitt.start) : 0,
  };
}

/**
 * Eine Sekunde weiter: Die Batterie sinkt oder lädt, am Ende eines Abschnitts beginnt der nächste, am Ende der Lernzeit
 * hält die Uhr an. Ticket 227: `strickt`, Turny strickt in dieser Sekunde. Endet der Lernblock mit einem angefangenen
 * Stück, ist es fertig. Ticket 547: `inSession`, die Person lernt gerade. Ohne Session hält die Uhr am Ende der Pause an.
 */
export function sekundeWeiter(u: Uhr, plan: Zeitplan, strickt: boolean, inSession = true): Uhr {
  const jetzt = standVon(u, plan);
  if (jetzt.um) return { ...u, laeuft: false };
  const vergangen = u.vergangen + 1;
  const danach = standVon({ ...u, vergangen }, plan);
  const lernt = jetzt.phase === "lernen";
  const energie = Math.max(0, Math.min(100, u.energie + (lernt ? -SINKT_PRO_SEKUNDE : LAEDT_PRO_SEKUNDE)));
  const tief = energie >= WIEDER_GUT ? false : u.tief || (danach.phase === "lernen" && !danach.um && energie < TIEF);
  const angefangen = strickt && lernt ? (u.stueck ?? { gestrickt: 0, ziel: jetzt.rest }) : u.stueck;
  const weiter = angefangen && strickt && lernt ? { ...angefangen, gestrickt: angefangen.gestrickt + 1 } : angefangen;
  // Ohne Stricken, etwa ausserhalb einer Session, endet ein ruhendes Stück mit dem Lernblock still.
  const blockEnde = lernt && (danach.um || danach.abschnitt.start !== jetzt.abschnitt.start);
  const fertig = weiter !== null && blockEnde && strickt;
  const pauseVorbei = !lernt && (danach.um || danach.phase === "lernen");
  return {
    ...u,
    vergangen,
    laeuft: !danach.um && (inSession || !pauseVorbei),
    energie,
    tief,
    stueck: blockEnde ? null : weiter,
    fertige: u.fertige + (fertig ? 1 : 0),
    pausenVorbei: u.pausenVorbei + (pauseVorbei ? 1 : 0),
  };
}

/** Längere Lücken zwischen zwei Takten zählen nicht als Lernzeit: Der Computer hat geschlafen. */
export const LUECKE_MAX = 90;

/**
 * Ticket 470: ganze Sekunden seit dem letzten Takt. Browser rufen einen Tab im Hintergrund nach einigen Minuten nur noch
 * etwa einmal pro Minute auf, die Uhr holt dann nach.
 */
export function sekundenSeit(letzter: number, jetzt: number): number {
  const sekunden = Math.max(0, Math.round((jetzt - letzter) / 1000));
  return sekunden > LUECKE_MAX ? 1 : sekunden;
}

/** Die Uhr läuft los, nach Ablauf der Lernzeit von vorn. */
export function losgehen(u: Uhr, plan: Zeitplan): Uhr {
  return { ...(standVon(u, plan).um ? vonVorn(u) : u), laeuft: true };
}

/** Ticket 547: Die Person verlässt oder unterbricht die Session. Der Lernblock hält an, eine laufende Pause läuft weiter. */
export function sessionVerlassen(u: Uhr, plan: Zeitplan): Uhr {
  const { phase, um } = standVon(u, plan);
  return !um && phase === "pause" ? u : { ...u, laeuft: false };
}

/** Der Knopf der Person: hält eine laufende Uhr an, lässt eine stehende oder abgelaufene loslaufen. */
export function umschalten(u: Uhr, plan: Zeitplan): Uhr {
  return u.laeuft && !standVon(u, plan).um ? { ...u, laeuft: false } : losgehen(u, plan);
}

/** Die Lernzeit beginnt von vorn. Ob die Uhr läuft, bleibt. */
export function vonVorn(u: Uhr): Uhr {
  return { ...u, vergangen: 0 };
}

/** Die Person sagt, wie viel Energie sie hat, in Prozent. Danach rät Turny erst beim nächsten Absinken wieder zur Pause. */
export function energieSetzen(u: Uhr, energie: number): Uhr {
  return { ...u, energie, tief: false };
}

/** Die Batterie ist so tief, dass Turny jetzt zur Pause rät. */
export function raetZurPause(u: Uhr): boolean {
  return u.energie < TIEF;
}

/**
 * Ticket 227: Ein Abbruch vor Ablauf kostet Turny sein angefangenes Stück. Er behält es in der Schonfrist und wenn er zur
 * Pause geraten hat, ausser die Restzeit fängt neu an (`neuAnfangen`). Kostet der Abbruch nichts, kommt dieselbe Uhr zurück.
 */
export function abbrechen(u: Uhr, plan: Zeitplan, neuAnfangen: boolean): Uhr {
  if (!u.stueck) return u;
  const geschont = u.tief || raetZurPause(u) || standVon(u, plan).fristRest > 0;
  return geschont && !neuAnfangen ? u : { ...u, stueck: null };
}

/** Ticket 228: die Lernzeit in Minuten, die möglich ist, nie kürzer als die schon abgelaufene Zeit. */
export function lernzeitMoeglich(u: Uhr, minuten: number): number {
  const mindestens = Math.ceil((u.vergangen + 60) / (LERNZEIT_SCHRITT * 60)) * LERNZEIT_SCHRITT;
  return Math.min(LERNZEIT_MAX, Math.max(LERNZEIT_SCHRITT, mindestens, minuten));
}

/** Der Lernblock aus dem getippten Text, etwa "25" oder "25:00". Null, wenn er keine erlaubte Zahl nennt. */
export function lernblockAus(getippt: string): number | null {
  const minuten = Number(getippt.trim().split(":")[0]);
  return Number.isInteger(minuten) && minuten >= LERNBLOCK_MIN && minuten <= LERNBLOCK_MAX ? minuten : null;
}
