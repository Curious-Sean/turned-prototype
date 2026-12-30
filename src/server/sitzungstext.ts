import type { Lage } from "./plan";
import { FOKUS_TEXT, TIEFE_TEXT, VORWISSEN_TEXT } from "./plan";
import { vorgabeRegeln, type Vorgabe } from "./schrittregeln";
import { lernzieleImSchritt } from "./steuerung";
import type { Versuch } from "./versuch";
import type { PlanSchritt } from "../shared/schemas";

// Der Block <sitzung>, den der Code Turny hinter dem Verlauf mitgibt (01-architektur.md, "Was der Code dem Modell
// mitgibt"): Einstellungen, Plan, Schritt, Lernziele, Einschätzung, Vorgabe und die Regeln zu ihr (Ticket 530).

/**
 * Zustand der Session für <sitzung>: Einstellungen, Plan, aktueller Schritt, Lernziele, Einschätzung und Vorgabe. Steht
 * hinter dem Verlauf und ändert sich pro Turn. `lernziele`: die Lernziele, die Turny bei dieser Vorgabe sieht (Ticket 93).
 */
export function sitzungText(
  lage: Lage,
  aktuell: PlanSchritt | null,
  lernziele: Lernziel[],
  einschaetzung: string | null,
  vorgabe: Vorgabe,
  steuerzeilen: string[],
  seitenJeLernziel?: ReadonlyMap<string, string[]>,
): string {
  const s = lage.session;
  const plan = (s.plan ?? []).map(
    (p) =>
      `${String(p.nr)}. ${p.name} (${STATUS_TEXT[p.status]})${p.lernziele.length > 0 ? `: ${p.lernziele.map((l) => l.kurznummer).join(" ")}` : ""}`,
  );
  return [
    `Vorwissen: ${VORWISSEN_TEXT[s.vorwissen]}. Fokus: ${FOKUS_TEXT[s.fokus]}. Tiefe: ${TIEFE_TEXT[s.tiefe]}.`,
    "Plan:",
    ...plan,
    aktuell ? `Aktuelle Lernzielgruppe: ${String(aktuell.nr)}. ${aktuell.name}` : "Aktuelle Lernzielgruppe: keine, alle Lernzielgruppen sind erledigt.",
    ...lernzieleZeilen(lernziele, lage.fundstellen, seitenJeLernziel),
    `Antwort auf die Einstiegsfrage: ${einschaetzung ?? "(noch keine)"}`,
    vorgabe.zeile,
    ...steuerzeilen,
    ...vorgabeRegeln(vorgabe.art, lage.zahlenImZusammenhang, lage.anweisungen),
  ].join("\n");
}

/** Ein Lernziel der Session, wie `lageLesen` es liefert. */
export type Lernziel = Lage["lernziele"][number];

/**
 * Die Lernziele für <sitzung>: Kurznummer, Denkstufe, Priorität, Wortlaut und woran man es erkennt. Ticket 400: dahinter
 * die Seiten, die der Code für das Lernziel in den Verlauf geholt hat, wenn `seiten` welche nennt. Ticket 705: davor die
 * Fundstelle, aus der das Lernziel stammt.
 */
function lernzieleZeilen(lernziele: Lernziel[], fundstellen: ReadonlyMap<string, string>, seiten?: ReadonlyMap<string, string[]>): string[] {
  if (lernziele.length === 0) return [];
  return [
    "Lernziele:",
    ...lernziele.map((l) => {
      const marken = seiten?.get(l.kurznummer) ?? [];
      const fundstelle = fundstellen.get(l.id);
      return `${l.kurznummer} (${l.denkstufe}, Priorität ${l.prioritaet}): ${l.wortlaut}${l.erkennbarAn === "" ? "" : ` Erkennbar an: ${l.erkennbarAn}`}${fundstelle === undefined ? "" : ` Fundstelle: ${fundstelle}`}${marken.length === 0 ? "" : ` Seiten: ${marken.join(", ")}`}`;
    }),
  ];
}

const STATUS_TEXT: Record<PlanSchritt["status"], string> = {
  offen: "offen",
  laeuft: "läuft",
  erledigt: "erledigt",
  ausgelassen: "ausgelassen",
};

/** Die Lernziele des laufenden Schritts in der Reihenfolge des Plans, ohne die aus dem Kontext entfernten. */
export function lernzieleDesSchritts(lage: Lage, aktuell: PlanSchritt): Lernziel[] {
  return aktuell.lernziele.flatMap((l) => {
    const z = lage.lernziele.find((x) => x.id === l.id);
    return z && !z.ausKontextEntfernt ? [z] : [];
  });
}

/**
 * Ticket 93: Die Lernziele, die <sitzung> bei einer Vorgabe im Schritt nennt: von den Lernzielen des Plans das anstehende
 * und die in der Session abgeschlossenen. Sie stehen dort statt im Rahmen, damit der Anfang vor dem Verlauf gleich bleibt.
 */
export function lernzieleImLaufendenSchritt(lage: Lage, aktuell: PlanSchritt, versuche: Versuch[]): Lernziel[] {
  const imPlan = new Set((lage.session.plan ?? []).flatMap((p) => p.lernziele.map((l) => l.id)));
  return lernzieleImSchritt(
    lage.lernziele.filter((l) => imPlan.has(l.id)),
    lernzieleDesSchritts(lage, aktuell),
    versuche,
  );
}

/** Die offenen Bewertungspunkte unter der Vorgabe. Turny sieht sie, die Person nicht. */
export function punkteText(punkte: string[]): string {
  return `Offene Bewertungspunkte:\n${nummeriert(punkte)}`;
}

export function nummeriert(punkte: string[]): string {
  return punkte.map((p, i) => `${String(i + 1)}. ${p}`).join("\n");
}

/** Ein Lernziel, wie die Vorgabe es nennt. */
export interface Anstehend {
  kurznummer: string;
  wortlaut: string;
  /** Ticket 86, bei einer Abfrage: die Lernzielfrage zum Lernziel und ob die Person sie ohne Hilfe sofort richtig hatte. */
  davor?: { frage: string; ohneHilfe: boolean } | null;
  /** Ticket 154, bei einer Abfrage: die Frage, die Turny schon als Zwischenfrage vorausschrieb. Turny stellt sie wörtlich. */
  vorausgeschrieben?: string;
}

/**
 * Ticket 86: die Vorgabe einer Abfragefrage. Je schwerer die Lernzielfrage fiel, desto leichter und näher an der alten
 * die neue Frage (03-lernablauf.md, "Ablauf einer Session" Punkt 4).
 */
export function abfrageVorgabe(a: Anstehend, titel = "Abfrage"): string {
  const zeilen = [`Vorgabe: ${titel} zu ${a.kurznummer}: ${a.wortlaut}.`];
  if (a.vorausgeschrieben) {
    zeilen.push(`Die Frage steht fest, stelle sie wörtlich im Tag <frage>, ohne <fragedaten>: ${a.vorausgeschrieben}`);
    return zeilen.join("\n");
  }
  if (a.davor) {
    zeilen.push(
      `Frage davor: ${a.davor.frage}`,
      a.davor.ohneHilfe
        ? "Ausgang davor: ohne Hilfe richtig. Stelle einen neuen Fall."
        : "Ausgang davor: mit Hilfe oder gesagt. Stelle eine leichtere Frage nah an der Frage davor.",
    );
  }
  return zeilen.join("\n");
}
