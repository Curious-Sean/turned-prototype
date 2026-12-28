import { umbauen } from "./als-naechstes";
import { naechsteEtappe, type NaechsteEtappe } from "./aufgabe";
import { abfrageZiel, lernzielfrageDavor, lernzieleDesPlans, type AbfrageVersuch } from "./abfrage";
import type { Pruefgrundlage } from "./fragepruefung";
import type { Lage } from "./plan";
import type { Vorgabe, VorgabeArt } from "./schrittregeln";
import {
  abfrageVorgabe,
  lernzieleDesSchritts,
  lernzieleImLaufendenSchritt,
  nummeriert,
  punkteText,
  sitzungText,
  type Anstehend,
} from "./sitzungstext";
import { anstehendesLernziel, gestellteFragen, steuern, ueberblickOffen } from "./steuerung";
import { ARTEN_MIT_PUNKTEN, type NachBewertung, type Versuch } from "./versuch";
import { plangruppen } from "../shared/plangruppen";
import type { FrageArt, PlanSchritt, UeberspringGrund, Sicherheit } from "../shared/schemas";

// Der nächste Zug im Schritt (03-lernablauf.md, "Ablauf pro Schritt"). Der Code ist die Zustandsmaschine: Er bestimmt
// nach jeder Eingabe, welche Art von Frage folgt, ob der Schritt wechselt und welche Vorgabe Turny bekommt. Turny
// schreibt nur den Wortlaut. Die Regel steht nur hier. Sie liest und schreibt nichts und ruft kein Modell.

/**
 * Ticket 299: Liegt die Einschätzung einer Lernzielgruppe so viele Lernziele im Pfad zurück, beginnt ihr nächstes Stück
 * mit einer neuen. Entschieden am 21.12.2026 vom Nutzer, die Zählung "Lernziele dazwischen" ist eine Annahme von Claude.
 */
const EINSCHAETZUNG_HAELT = 5;

/**
 * Ticket 299: die Nummer des Stücks, dessen Einschätzung für das Stück `nr` gilt. Gleich `nr`: Das Stück beginnt mit
 * eigener Einschätzung. Das ist das erste Stück jeder Lernzielgruppe und jedes, vor dem seit dem Stück mit der
 * Einschätzung `EINSCHAETZUNG_HAELT` oder mehr Lernziele im Pfad lagen. Ein Stück ohne Gruppe ist eine Gruppe für sich.
 */
export function einschaetzungAus(plan: readonly PlanSchritt[], nr: number): number {
  const letzte = new Map<string, { nr: number; ende: number }>();
  let stelle = 0;
  for (const s of [...plan].sort((a, b) => a.nr - b.nr)) {
    const gruppe = s.gruppe ?? `stueck-${String(s.nr)}`;
    const davor = letzte.get(gruppe);
    const bezug = davor && stelle - davor.ende < EINSCHAETZUNG_HAELT ? davor.nr : s.nr;
    if (bezug === s.nr) letzte.set(gruppe, { nr: s.nr, ende: stelle + s.lernziele.length });
    if (s.nr === nr) return bezug;
    stelle += s.lernziele.length;
  }
  return nr;
}

/**
 * Die Einschätzung, mit der das Stück `nr` beginnt, null ohne. Ticket 553: Ein Stück, das die Person mit "Als Nächstes
 * lernen" unterbrochen hat, trägt schon eine eigene.
 */
function geltendeEinschaetzung(plan: readonly PlanSchritt[], nr: number, einschaetzungen: ReadonlyMap<number, string | null>): string | null {
  return einschaetzungen.get(nr) ?? einschaetzungen.get(einschaetzungAus(plan, nr)) ?? null;
}

/** So viele Probefragen stellt Turny, wenn die Person Vorwissen nennt. "Wenige kurze Fragen", 03-lernablauf.md. */
const PROBE_FRAGEN = 2;

/**
 * Die Art der nächsten Frage, wenn die Person die offene Frage `offen` beantwortet. `probenGestellt`: so viele
 * Probefragen gab es im Schritt schon. Nach der Wiedergabe einer Erklärung folgt die Lernzielfrage, danach die Vermutung
 * zum nächsten Denkschritt. Steht kein Lernziel des Schritts mehr an, ersetzt der Weg die Lernzielfrage durch die
 * Vermutung (Ticket 92). Nach einer bewerteten Antwort entscheidet die Kette, ob stattdessen die
 * Free-Recall-Schleife oder der zweite Ausgang kommt, siehe `weiterNachBewertung`. Nach dem zweiten Ausgang folgt die
 * Vermutung, die Wiedergabe wird nicht bewertet. Ticket 86: Ob statt der Vermutung eine Abfrage kommt, entscheidet
 * `abfrageZiel`. Nach einer Abfragefrage folgt die nächste oder die Vermutung, ohne Schleife.
 */
function naechsteArt(offen: FrageArt, probenGestellt: number, weissNicht: boolean): FrageArt {
  switch (offen) {
    case "einschaetzung":
      return weissNicht ? "vermutung" : "probe";
    case "probe":
      return probenGestellt < PROBE_FRAGEN ? "probe" : "vermutung";
    case "vermutung":
      return "erklaerung";
    case "erklaerung":
      return "lernzielfrage";
    case "lernzielfrage":
    case "aufgabe":
    case "schleife":
    case "zweiter_ausgang":
    case "abfrage":
      return "vermutung";
  }
}

/**
 * Ticket 23: Die Art der nächsten Frage, wenn die Person die offene Frage `offen` überspringt. Eine übersprungene
 * Lernzielfrage, Schleife oder ein zweiter Ausgang: Turny fragt das Lernziel neu, bei "Gerade zu schwer" einen
 * Denkschritt zurück mit der Vermutung (03-lernablauf.md, "Überspringen"). Sonst geht es weiter wie nach einer Antwort,
 * nach einer übersprungenen Einschätzung wie bei "Weiss nicht".
 */
function artNachUeberspringen(offen: FrageArt, probenGestellt: number, gruende: UeberspringGrund[]): FrageArt {
  // Ticket 86: Eine übersprungene Abfragefrage kam vor. Es geht weiter wie nach einer Antwort.
  if (offen === "abfrage") return naechsteArt(offen, probenGestellt, false);
  if (!ARTEN_MIT_PUNKTEN.includes(offen)) return naechsteArt(offen, probenGestellt, true);
  return gruende.includes("zu_schwer") ? "vermutung" : "lernzielfrage";
}

/** Hinweiskategorie und offene Punkte für Schleife und zweiten Ausgang. */
interface Schleifenlage {
  /** Die Antwort enthielt eine falsche Aussage: Der Hinweis ist ein Widerspruch. */
  widerspruch: boolean;
  offen: string[];
  /** Die Punkte, nach denen die Frage nicht fragte. Nicht leer: Turny stellt die Frage neu, ohne Hinweis. */
  zuEng?: string[];
}

/**
 * Die Vorgabe in <sitzung>: welche Frage Turny jetzt stellt, und welche Regeln dazu gehören. `anstehend`: das Lernziel einer Lernzielfrage,
 * null in einem Schritt ohne Lernziele.
 */
function vorgabe(art: FrageArt, probeNr: number, lage: Schleifenlage | null = null, anstehend: Anstehend | null = null): Vorgabe {
  const regeln: VorgabeArt = art === "schleife" && lage?.zuEng?.length ? "zu_eng" : art;
  return { art: regeln, zeile: vorgabeZeile(art, probeNr, lage, anstehend) };
}

function vorgabeZeile(art: FrageArt, probeNr: number, lage: Schleifenlage | null, anstehend: Anstehend | null): string {
  switch (art) {
    case "probe":
      return `Vorgabe: Stelle Probefrage ${String(probeNr)} von ${String(PROBE_FRAGEN)}.`;
    case "vermutung":
      return "Vorgabe: Bitte um eine Vermutung zum nächsten Denkschritt.";
    case "erklaerung":
      return "Vorgabe: Erkläre einen Denkschritt und bitte die Person, ihn wiederzugeben oder den nächsten abzuleiten.";
    case "einschaetzung":
      return "Vorgabe: Einstiegsfrage.";
    case "lernzielfrage":
      return anstehend
        ? `Vorgabe: Stelle eine Lernzielfrage zu ${anstehend.kurznummer}: ${anstehend.wortlaut}.`
        : "Vorgabe: Stelle eine Lernzielfrage.";
    case "schleife":
      if (lage?.zuEng?.length) return `Vorgabe: Frage zu eng.\nNicht gefragt:\n${nummeriert(lage.zuEng)}\n${punkteText(lage.offen)}`;
      return `Vorgabe: Free-Recall-Schleife. Gib genau einen Hinweis, ${lage?.widerspruch ? "Kategorie Widerspruch" : "die Kategorie wählst du passend zur Antwort"}.\n${punkteText(lage?.offen ?? [])}`;
    case "zweiter_ausgang":
      return `Vorgabe: Zweiter Ausgang.\n${punkteText(lage?.offen ?? [])}`;
    case "abfrage":
      return anstehend ? abfrageVorgabe(anstehend) : "Vorgabe: Abfrage.";
    case "aufgabe":
      return anstehend ? `Vorgabe: Stelle eine Aufgabe zu ${anstehend.kurznummer}: ${anstehend.wortlaut}.` : "Vorgabe: Stelle eine Aufgabe.";
  }
}

/** Ticket 85: Die Vorgabe vor der nächsten Etappe. Die Etappe setzt der Code unter Turnys Antwort. */
function etappenVorgabe(e: NaechsteEtappe): Vorgabe {
  const zeile = `Vorgabe: Nächste Etappe der Aufgabe. Gib nur die Rückmeldung zur Antwort, ohne Frage und ohne die Lösung. Der Code setzt die Lösung der Etappe ${String(e.nr - 1)} und Etappe ${String(e.nr)} von ${String(e.von)} darunter.`;
  return { art: "etappe", zeile };
}

/** Die Art nach einer bewerteten Antwort, mit Kategorie und offenen Punkten. */
function nachBewertung(nach: NachBewertung): { art: FrageArt; lage: Schleifenlage } | null {
  const offen = nach.offen.map((p) => p.wortlaut);
  switch (nach.weiter.art) {
    case "fertig":
      return null;
    case "schleife":
      return { art: "schleife", lage: { widerspruch: nach.weiter.widerspruch, offen } };
    case "zweiter_ausgang":
      return { art: "zweiter_ausgang", lage: { widerspruch: false, offen } };
    case "zu_eng":
      return { art: "schleife", lage: { widerspruch: false, offen, zuEng: nach.zuEng } };
  }
}

/**
 * Ticket 95: Ein Schritt endet. `naechster`: der Schritt, der jetzt beginnt, null nach dem letzten Schritt des Plans.
 * Ticket 27: `ausgelassen`: Der Schritt endet mit dem Abschliessen, bevor alle seine Lernziele abgeschlossen sind.
 */
export interface Wechsel {
  erledigt: PlanSchritt;
  naechster: PlanSchritt | null;
  ausgelassen: boolean;
  /**
   * Ticket 299: die Einschätzung, die für den nächsten Schritt schon gilt, aus einem früheren Stück seiner Lernzielgruppe.
   * Dann beginnt er mit der Vermutung. null: Er beginnt mit der Einschätzung.
   */
  einschaetzung?: string | null;
}

/**
 * Ticket 95: Der Schritt ist erledigt, wenn er Lernziele hat, alle abgeschlossen sind (Ticket 92) und als Nächstes eine
 * Vermutung oder Lernzielfrage käme. Dann beginnt der nächste offene Schritt des Plans mit der Einschätzung, nach dem
 * letzten keiner. Ein Schritt ohne Lernziele endet so nie.
 */
function schrittwechsel(
  lage: Lage,
  aktuell: PlanSchritt,
  art: FrageArt,
  versuche: Versuch[],
  einschaetzungen: ReadonlyMap<number, string | null>,
): Wechsel | null {
  if (art !== "vermutung" && art !== "lernzielfrage") return null;
  const lernziele = lernzieleDesSchritts(lage, aktuell);
  // Ticket 27: Nach "Abschliessen" war es die Abschlussfrage. Danach endet der Schritt in jedem Fall.
  if (lage.abschliessenAm !== null) {
    return {
      erledigt: aktuell,
      naechster: null,
      ausgelassen: anstehendesLernziel(lernziele, versuche) !== null,
    };
  }
  if (lernziele.length === 0 || anstehendesLernziel(lernziele, versuche)) return null;
  const plan = lage.session.plan ?? [];
  const naechster = plan.find((p) => p.status === "offen") ?? null;
  const einschaetzung = naechster && geltendeEinschaetzung(plan, naechster.nr, einschaetzungen);
  return { erledigt: aktuell, naechster, ausgelassen: false, einschaetzung };
}

/** Die Lage mit dem Plan nach dem Wechsel: der erledigte Schritt "erledigt", der nächste "läuft". */
function lageNachWechsel(lage: Lage, w: Wechsel): Lage {
  const plan = (lage.session.plan ?? []).map((p) =>
    p.nr === w.erledigt.nr
      ? { ...p, status: w.ausgelassen ? ("ausgelassen" as const) : ("erledigt" as const) }
      : p.nr === w.naechster?.nr
        ? { ...p, status: "laeuft" as const }
        : p,
  );
  return { ...lage, session: { ...lage.session, plan } };
}

/** Die Vorgabe, mit der ein Stück beginnt. `davor`: warum. Gilt schon eine Einschätzung, beginnt es mit der Vermutung. */
function ueberleitung(davor: string, naechster: PlanSchritt, einschaetzung: string | null): Vorgabe {
  const zeile = `${davor} Überleitung zu Lernzielgruppe ${String(naechster.nr)}. ${naechster.name}.`;
  return einschaetzung
    ? { art: "ueberleitung_vermutung", zeile: `${zeile} Die Antwort auf die Einstiegsfrage von vorher gilt. Bitte danach um eine Vermutung zum nächsten Denkschritt.` }
    : { art: "ueberleitung", zeile };
}

/**
 * <sitzung> beim Wechsel. Sie zeigt schon den neuen Schritt und dessen anstehendes Lernziel. Nach dem letzten Schritt
 * stehen alle Lernziele des Plans darin, wie beim Abschluss (Ticket 93). Ticket 27: Nach der Abschlussfrage die Vorgabe
 * "Abschluss".
 */
function sitzungBeimWechsel(lage: Lage, w: Wechsel, versuche: Versuch[]): string {
  const neu = lageNachWechsel(lage, w);
  const erledigt = `Vorgabe: Lernzielgruppe ${String(w.erledigt.nr)} ist erledigt.`;
  if (w.naechster) {
    return sitzungText(
      neu,
      w.naechster,
      lernzieleImLaufendenSchritt(neu, w.naechster, versuche),
      w.einschaetzung ?? null,
      ueberleitung(erledigt, w.naechster, w.einschaetzung ?? null),
      [],
    );
  }
  const ende: Vorgabe =
    lage.abschliessenAm !== null
      ? { art: "abschluss", zeile: "Vorgabe: Abschluss." }
      : { art: "ende", zeile: `${erledigt} Damit sind alle Lernzielgruppen des Plans erledigt. Ende.` };
  return sitzungText(
    neu,
    null,
    lernzieleDesPlans(lage),
    null,
    ende,
    [],
  );
}

/** Was die Regel über die Session wissen muss, um den nächsten Zug zu bestimmen. */
export interface Zuglage {
  lage: Lage;
  /** Der laufende Schritt, wie der Plan ihn führt. */
  schritt: PlanSchritt;
  /** Die Einschätzung der Person zum laufenden Schritt. null: noch keine. */
  einschaetzung: string | null;
  /** Ticket 299: die Einschätzung jedes Schritts nach Nummer, null ohne. Fehlt die Liste, gilt keine. */
  einschaetzungen?: ReadonlyMap<number, string | null>;
  /** Die Art der offenen Frage, auf die die Eingabe antwortet. */
  offen: FrageArt;
  /** So viele Probefragen hat die Person im Schritt beantwortet, die Eingabe mitgezählt. */
  proben: number;
  /** Eine Antwort mit ihrer Sicherheit, null bei "Weiss nicht", oder ein Überspringen mit seinen Gründen. */
  eingabe: { sicherheit: Sicherheit | null } | { uebersprungen: UeberspringGrund[] };
  /** Die Versuche der Session bis jetzt. Nach einer Bewertung: mit ihr. */
  versuche: Versuch[];
  abfrageVersuche: AbfrageVersuch[];
  /** Ticket 154: die vorausgeschriebenen, unbeantworteten Abfragefragen je Lernziel-ID. */
  vorausgeschrieben?: ReadonlyMap<string, { id: string; frage: string }>;
  /** Woran der Code eine Frage prüft, ohne das, was der Zug dazu bestimmt: verlangte Eigenschaften und Lernziel. */
  grundlage: Pruefgrundlage;
  /**
   * Ticket 94: Die offene Frage ist die Frage zum Zusammenhang der Schritte oder ihre Schleife, vor dem ersten Schritt.
   * Danach beginnt der erste Schritt mit der Einschätzung.
   */
  zusammenhang: boolean;
  /**
   * Der Ausgang der Bewertung dieser Eingabe. null: Sie ist nicht oder noch nicht bewertet. Der Turn fragt zweimal:
   * vor der Bewertung, damit Antwort und Auftrag feststehen, und danach mit den Versuchen samt Bewertung.
   */
  bewertet: NachBewertung | null;
}

/** Was nach der Eingabe kommt. */
export interface Zug {
  /**
   * Die Art der Frage, mit der Turnys Antwort endet. Beim Wechsel die Einschätzung zum nächsten Schritt, nach Ticket 299
   * die Vermutung, wenn für ihn schon eine Einschätzung gilt.
   */
  art: FrageArt;
  /** Der Schritt endet mit dieser Antwort. null: Er läuft weiter. */
  wechsel: Wechsel | null;
  /** Das Lernziel, das Turny jetzt abfragt (Ticket 86). null: keine Abfrage. */
  abfrage: Anstehend | null;
  /** Ticket 154: Die Abfrage nimmt diese vorausgeschriebene Frage, statt eine neue zu schreiben. */
  vorausgeschrieben?: { id: string; frage: string };
  /** Der Block <sitzung> für Turny, mit der Vorgabe. */
  sitzung: string;
  /** Woran der Code Turnys Frage vor der Anzeige prüft. null: Diese Art von Frage prüft er nicht. */
  pruefung: Pruefgrundlage | null;
  /**
   * Ticket 85: Die nächste Etappe einer laufenden Aufgabe, die der Code unter Turnys Antwort setzt. Nur bei Art
   * `aufgabe`. null bei der ersten Etappe: Dann legt Turny die Aufgabe fest.
   */
  etappe?: NaechsteEtappe | null;
}

/** Was `zugZumGewaehlten` vom laufenden Schritt braucht. */
export type Sprunglage = Pick<Zuglage, "lage" | "schritt" | "einschaetzung" | "offen" | "versuche" | "zusammenhang"> & {
  einschaetzungen: ReadonlyMap<number, string | null>;
};

/** Der Zug zum gewählten Lernziel. `schrittName`: die Lernzielgruppe, in der es liegt. */
export type Sprung = Zug & { art: "einschaetzung" | "vermutung"; schrittName: string };

/**
 * Tickets 553 und 593: der Zug, mit dem Turny sofort zum gewählten Lernziel wechselt, ohne Eingabe der Person. In einer
 * anderen Lernzielgruppe beginnt ein Stück wie beim Schrittwechsel. In derselben geht es mit der Vermutung zum gewählten
 * weiter. Nur wenn dort die Einstiegsfrage noch aussteht, kommt sie zuerst, denn sie gilt der ganzen Gruppe. null: Es gibt
 * nichts zu wechseln.
 */
export function zugZumGewaehlten(z: Sprunglage, wahl: string): Sprung | null {
  const umbau = umbauen(z.lage, wahl, z.versuche);
  if (!umbau) return null;
  const { plan, ziel, unterbrochen, kurznummer } = umbau;
  const lage: Lage = { ...z.lage, session: { ...z.lage.session, plan } };
  const lernziele = lernzieleImLaufendenSchritt(lage, ziel, z.versuche);
  const gewaehlt = `Vorgabe: Die Person hat ${kurznummer} als Nächstes gewählt. Deine offene Frage entfällt ohne Antwort, beginne direkt bei ${kurznummer}.`;
  const immer = { abfrage: null, pruefung: null, schrittName: ziel.name };
  if (!umbau.wechsel) {
    const einstieg = z.zusammenhang || z.offen === "einschaetzung";
    const vorgabe: Vorgabe = einstieg
      ? ueberleitung(gewaehlt, ziel, null)
      : { art: "vermutung", zeile: `${gewaehlt} Bitte um eine Vermutung zum nächsten Denkschritt.` };
    return { ...immer, art: einstieg ? "einschaetzung" : "vermutung", wechsel: null, sitzung: sitzungText(lage, ziel, lernziele, z.einschaetzung, vorgabe, []) };
  }
  const einschaetzungen = new Map(umbau.zeilen.map((n) => [n.schritt.nr, z.einschaetzungen.get(n.alt ?? n.einschaetzungVon ?? 0) ?? null]));
  const einschaetzung = geltendeEinschaetzung(plan, ziel.nr, einschaetzungen);
  const davor = unterbrochen
    ? `Lernzielgruppe ${String(unterbrochen.nr)}. ${unterbrochen.name} ist unterbrochen und noch nicht zu Ende, sie kommt danach wieder dran.`
    : `Die Lernzielgruppe ${z.schritt.name} ist erledigt.`;
  return {
    ...immer,
    art: einschaetzung ? "vermutung" : "einschaetzung",
    wechsel: { erledigt: z.schritt, naechster: ziel, ausgelassen: false, einschaetzung },
    sitzung: sitzungText(lage, ziel, lernziele, einschaetzung, ueberleitung(`${gewaehlt} ${davor}`, ziel, einschaetzung), []),
  };
}

/**
 * Der nächste Zug nach einer Eingabe der Person. Die Reihenfolge der Regeln:
 * 1. Nach einer Bewertung mit offenen Punkten folgt die Schleife oder der zweite Ausgang, im selben Schritt.
 * 2. Sonst gibt die Art der offenen Frage die nächste vor (`naechsteArt`, `artNachUeberspringen`).
 * 3. Ticket 86: Ist der Abfrage-Abstand erreicht, kommt vor Neuem die Abfrage eines früheren Lernziels. Beim
 *    Schrittwechsel kommt sie noch im alten Schritt, der Wechsel folgt nach ihrer letzten Frage.
 * 4. Ticket 95: Sind alle Lernziele des Schritts abgeschlossen, endet der Schritt, statt dass eine Vermutung oder
 *    Lernzielfrage folgt.
 * 5. Ticket 92: Das Lernziel der Lernzielfrage bestimmt der Code, die Steuerung ihre Eigenschaften (Ticket 18).
 * Ticket 85: Nach einer beendeten oder übersprungenen Etappe einer Aufgabe folgt ihre nächste, vor allem anderen. Hat
 * das anstehende Lernziel eine Aufgabe, kommt sie statt der Lernzielfrage.
 */
export function naechsterZug(z: Zuglage): Zug {
  const { lage, schritt, einschaetzung, versuche, grundlage } = z;
  const imSchritt = lernzieleImLaufendenSchritt(lage, schritt, versuche);
  const danach = z.bewertet && nachBewertung(z.bewertet);
  if (danach) {
    // Ticket 94: Die Schleife zur Frage zum Zusammenhang sieht wie die Frage alle Lernziele der Session.
    const lernziele = z.zusammenhang ? lernzieleDesPlans(lage) : imSchritt;
    const sitzung = sitzungText(lage, schritt, lernziele, einschaetzung, vorgabe(danach.art, 0, danach.lage), []);
    return { art: danach.art, wechsel: null, abfrage: null, sitzung, pruefung: null };
  }
  const etappe = z.zusammenhang ? null : naechsteEtappe(versuche, z.offen);
  // Ticket 94: Nach der Frage zum Zusammenhang, auch übersprungen, beginnt der erste Schritt mit der Einschätzung.
  if (z.zusammenhang) {
    const ueberleitung: Vorgabe = { art: "ueberleitung", zeile: `Vorgabe: Die Frage zum Zusammenhang ist beendet. Überleitung zu Lernzielgruppe ${String(schritt.nr)}. ${schritt.name}.` };
    return { art: "einschaetzung", wechsel: null, abfrage: null, sitzung: sitzungText(lage, schritt, imSchritt, null, ueberleitung, []), pruefung: null };
  }
  if (etappe) {
    const sitzung = sitzungText(lage, schritt, imSchritt, einschaetzung, etappenVorgabe(etappe), []);
    return { art: "aufgabe", wechsel: null, abfrage: null, sitzung, pruefung: null, etappe };
  }
  const vorgesehen =
    "uebersprungen" in z.eingabe
      ? artNachUeberspringen(z.offen, z.proben, z.eingabe.uebersprungen)
      : naechsteArt(z.offen, z.proben, z.eingabe.sicherheit === null);
  const ohneAbfrage = schrittwechsel(lage, schritt, vorgesehen, versuche, z.einschaetzungen ?? new Map());
  const planLernziele = lernzieleDesPlans(lage);
  const kurznummer = abfrageZiel({
    abstand: lage.session.abfrageAbstand,
    lernziele: planLernziele,
    versuche: z.abfrageVersuche,
    offen: z.offen,
    vorgesehen,
    wechsel: ohneAbfrage && { erledigt: ohneAbfrage.erledigt.nr, naechster: ohneAbfrage.naechster !== null },
  });
  const zuAbfrage = kurznummer === null ? undefined : planLernziele.find((l) => l.kurznummer === kurznummer);
  if (zuAbfrage) {
    const voraus = z.vorausgeschrieben?.get(zuAbfrage.id);
    const abfrage: Anstehend = {
      kurznummer: zuAbfrage.kurznummer,
      wortlaut: zuAbfrage.wortlaut,
      davor: lernzielfrageDavor(zuAbfrage.kurznummer, z.abfrageVersuche),
      ...(voraus ? { vorausgeschrieben: voraus.frage } : {}),
    };
    return {
      art: "abfrage",
      wechsel: null,
      abfrage,
      sitzung: sitzungText(lage, schritt, imSchritt, einschaetzung, vorgabe("abfrage", 0, null, abfrage), []),
      // Die vorausgeschriebene Frage hat der Code beim Schreiben schon geprüft.
      pruefung: voraus ? null : { ...grundlage, verlangt: [], anstehend: abfrage.kurznummer },
      ...(voraus ? { vorausgeschrieben: voraus } : {}),
    };
  }
  if (ohneAbfrage) {
    return { art: ohneAbfrage.einschaetzung ? "vermutung" : "einschaetzung", wechsel: ohneAbfrage, abfrage: null, sitzung: sitzungBeimWechsel(lage, ohneAbfrage, versuche), pruefung: null };
  }
  const schrittLernziele = lernzieleDesSchritts(lage, schritt);
  const anstehend = anstehendesLernziel(schrittLernziele, versuche);
  if (vorgesehen !== "lernzielfrage" && !(vorgesehen === "vermutung" && anstehend?.aufgabe && nachUeberblick(versuche, z.offen))) {
    const sitzung = sitzungText(lage, schritt, imSchritt, einschaetzung, vorgabe(vorgesehen, z.proben + 1, null, anstehend), []);
    return { art: vorgesehen, wechsel: null, abfrage: null, sitzung, pruefung: null };
  }
  const fragen = gestellteFragen(versuche);
  // Ticket 85: Ist das erste Lernziel der Session eine Aufgabe und folgt keine Lernzielfrage mehr, kommt vor der Aufgabe
  // die Frage zum Zusammenhang (03-lernablauf.md, "Untergrenzen pro Session").
  if (anstehend?.aufgabe && ueberblickOffen(fragen) && !lernzieleDesPlans(lage).some((l) => !l.aufgabe && !abgeschlossenImPlan(l.kurznummer, lage, versuche))) {
    return {
      art: "lernzielfrage",
      wechsel: null,
      abfrage: null,
      sitzung: zusammenhangSitzung(lage, schritt),
      pruefung: { ...grundlage, verlangt: ["big_picture"], ohneLernziel: true },
    };
  }
  const art = anstehend?.aufgabe ? "aufgabe" : "lernzielfrage";
  const steuerung = steuern({
    fragen,
    schrittLernziele: schrittLernziele.map((l) => ({ kurznummer: l.kurznummer, denkstufe: l.denkstufe })),
    anstehend: anstehend && { kurznummer: anstehend.kurznummer, denkstufe: anstehend.denkstufe },
    schritte: lage.session.plan?.length ?? 0,
    letzterSchritt: !(lage.session.plan ?? []).some((p) => p.status === "offen"),
    aufgabe: art === "aufgabe",
    regler: lage.session.regler,
  });
  return {
    art,
    wechsel: null,
    abfrage: null,
    sitzung: sitzungText(lage, schritt, imSchritt, einschaetzung, vorgabe(art, z.proben + 1, null, anstehend), steuerung.zeilen),
    pruefung: { ...grundlage, verlangt: steuerung.verlangt, ...(anstehend ? { anstehend: anstehend.kurznummer } : {}) },
    etappe: null,
  };
}

/**
 * Ticket 85: Die Person beendete gerade die Frage zum Zusammenhang, die vor einer Aufgabe kam. Dann folgt die Aufgabe
 * direkt, ohne neue Vermutung.
 */
function nachUeberblick(versuche: readonly Versuch[], offen: FrageArt): boolean {
  if (offen !== "lernzielfrage" && offen !== "schleife" && offen !== "zweiter_ausgang") return false;
  const anfang = versuche.findLast((v) => v.art === "lernzielfrage" || v.art === "aufgabe" || v.art === "abfrage");
  return anfang?.art === "lernzielfrage" && anfang.lernziel === null && anfang.eigenschaften.includes("big_picture");
}

/** Ob ein Lernziel des Plans in der Session abgeschlossen ist, in welchem Schritt auch immer. */
function abgeschlossenImPlan(kurznummer: string, lage: Lage, versuche: Versuch[]): boolean {
  const l = lernzieleDesPlans(lage).find((x) => x.kurznummer === kurznummer);
  return l ? anstehendesLernziel([l], versuche) === null : true;
}

/**
 * Ticket 94: <sitzung> für die Frage zum Zusammenhang, die erste Inhaltsfrage der Session (03-lernablauf.md, "Ablauf einer
 * Session" Punkt 2). Sie kommt nach dem Plan und vor dem ersten Schritt, gehört zu keinem Lernziel und nennt alle
 * Lernziele der Session (01-architektur.md, Tabelle "Was der Code dem Modell mitgibt", Zeile 4).
 */
export function zusammenhangSitzung(
  lage: Lage,
  schritt: PlanSchritt,
  vorgemerkt: string | null = null,
  seitenJeLernziel?: ReadonlyMap<string, string[]>,
): string {
  // Ticket 299: Gezählt werden Lernzielgruppen, nicht Stücke.
  const gruppen = plangruppen(lage.session.plan ?? []);
  const was =
    gruppen.length > 1
      ? "wie die Lernzielgruppen des Plans zusammenhängen und sich unterscheiden"
      : "wie die Teile der Lernzielgruppe zusammenhängen und sich unterscheiden";
  return sitzungText(lage, schritt, lernzieleDesPlans(lage), null, { art: "zusammenhang", zeile: "Vorgabe: Frage zum Zusammenhang der Lernzielgruppen." }, [
    `Untergrenze: Diese Frage ist die erste Inhaltsfrage der Session. Sie fragt, ${was}, und trägt die Eigenschaft big_picture.`,
    // Ticket 356: Die Person hat die Frage schon während der Planerstellung beantwortet. Turny schreibt nur ihre Bewertungspunkte.
    ...(vorgemerkt === null
      ? []
      : [
          `Schon gestellt: Die Person bekam diese Frage während der Planerstellung und hat sie beantwortet, Wortlaut: "${vorgemerkt}" Deine Antwort besteht nur aus <fragedaten> zu genau dieser Frage, die Bewertungspunkte decken ab, ${was}. Danach folgt die Frage wörtlich im Tag <frage>.`,
        ]),
    ...(gruppen.length < (lage.session.plan?.length ?? 0)
      ? [`Lernzielgruppen: ${gruppen.map((g) => `${g.name} (${g.lernziele.map((l) => l.kurznummer).join(" ")})`).join("; ")}`]
      : []),
  ], seitenJeLernziel);
}
