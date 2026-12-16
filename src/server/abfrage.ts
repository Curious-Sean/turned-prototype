import { and, asc, desc, eq, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, schritt, versuch } from "./db/schema";
import { lageLesen, type Lage } from "./plan";
import type { AbfrageAbstand, FrageArt, Stand, VersuchArt } from "../shared/schemas";

// Abfrage nach dem Abfrage-Abstand, Ticket 86. Siehe 03-lernablauf.md, "Ablauf einer Session" Punkt 4 und
// "Zwischenfrage". Ist der Abstand erreicht, fragt Turny frühere Lernziele ohne Hilfe ab, bevor Neues kommt. Welche, wann
// und in welcher Reihenfolge, bestimmt der Code hier aus den Versuchen der Session. Entscheidungen zu Lücken in
// work/entscheidungen.md, 14.12.2026.

/** Ein Versuch der Session, wie die Abfrage ihn braucht. Hauptgespräch und Seitenzweig zusammen, ältester zuerst. */
export interface AbfrageVersuch {
  art: VersuchArt;
  /** Kurznummer des Lernziels, etwa L2. */
  lernziel: string | null;
  frage: string;
  /** Nr des Schritts im Plan, in dem der Versuch liegt. */
  schritt: number;
  beantwortet: boolean;
  abgeschlossen: boolean;
  /** Stand des Lernziels nach dem Versuch. */
  stand: Stand | null;
}

/** Ein Lernziel des Plans, in der Reihenfolge des Plans. */
export interface AbfrageLernziel {
  kurznummer: string;
  stand: Stand;
}

/** Versuche, deren richtige Antwort ohne Hilfe "ohne Hilfe später" ergibt (03-lernablauf.md, Tabelle). */
const SPAETER: readonly VersuchArt[] = ["abfrage", "zwischenfrage", "karteikarte"];

/** Die Arten der Kette einer Lernzielfrage. Ticket 85: Eine Aufgabe ersetzt die Lernzielfrage, ihre Etappen zählen wie sie. */
const KETTE: readonly VersuchArt[] = ["lernzielfrage", "aufgabe", "schleife"];

/** Fragen, die ein Lernziel im Schritt erarbeiten: die Lernzielfrage oder die Etappen der Aufgabe, die sie ersetzt. */
const ZUM_LERNZIEL: readonly VersuchArt[] = ["lernzielfrage", "aufgabe"];

/** Nach diesen offenen Fragen käme mit einer Vermutung neuer Stoff. */
const NACH_LERNZIEL: readonly FrageArt[] = ["lernzielfrage", "aufgabe", "schleife", "zweiter_ausgang", "abfrage"];

function zuletzt<T>(liste: readonly T[], passt: (x: T) => boolean): number {
  for (let i = liste.length - 1; i >= 0; i--) {
    const x = liste[i];
    if (x !== undefined && passt(x)) return i;
  }
  return -1;
}

/**
 * Fällig nach Regel C: Die Lernzielfrage zum Lernziel ist abgeschlossen, die Person hat es nicht selbst abgehakt, und es
 * wurde in dieser Session noch nie in einer Abfrage, Zwischenfrage oder Karteikarte ohne Hilfe richtig beantwortet.
 */
function faellig(l: AbfrageLernziel, versuche: readonly AbfrageVersuch[]): boolean {
  if (l.stand === "selbst") return false;
  const zu = versuche.filter((v) => v.lernziel === l.kurznummer);
  if (!zu.some((v) => ZUM_LERNZIEL.includes(v.art) && v.abgeschlossen)) return false;
  return !zu.some((v) => SPAETER.includes(v.art) && v.stand === "unaided");
}

/**
 * Zwischen der letzten Lernzielfrage zum Lernziel und jetzt liegt eine Lernzielfrage zu einem anderen Lernziel. Eine
 * Abfragefrage zählt dafür nicht (Entscheidung 14.12.2026).
 */
function mitAbstand(kurznummer: string, versuche: readonly AbfrageVersuch[]): boolean {
  const eigene = zuletzt(versuche, (v) => KETTE.includes(v.art) && v.lernziel === kurznummer);
  return versuche.slice(eigene + 1).some((v) => ZUM_LERNZIEL.includes(v.art) && v.lernziel !== null && v.lernziel !== kurznummer);
}

/** Index des ersten Versuchs der letzten Abfrage im Gespräch: ihre Abfragefragen folgen ohne andere Frage aufeinander. */
function letzteAbfrage(versuche: readonly AbfrageVersuch[]): number {
  let i = zuletzt(versuche, (v) => v.art === "abfrage");
  if (i < 0) return -1;
  for (let j = i - 1; j >= 0; j--) {
    const v = versuche[j];
    if (!v || SEITENZWEIG.includes(v.art)) continue;
    if (v.art !== "abfrage") break;
    i = j;
  }
  return i;
}

const SEITENZWEIG: readonly VersuchArt[] = ["zwischenfrage", "karteikarte"];

/** Lernziele mit beantworteter Zwischenfrage seit dem Beginn der letzten Abfrage im Gespräch. */
function inZwischenfrage(versuche: readonly AbfrageVersuch[]): Set<string> {
  return new Set(
    versuche
      .slice(letzteAbfrage(versuche) + 1)
      .flatMap((v) => (v.art === "zwischenfrage" && v.beantwortet && v.lernziel !== null ? [v.lernziel] : [])),
  );
}

/** Fällige Lernziele mit Abstand, älteste Lernzielfrage zuerst. */
function abfragbar(lernziele: readonly AbfrageLernziel[], versuche: readonly AbfrageVersuch[]): string[] {
  const erste = (k: string) => versuche.findIndex((v) => ZUM_LERNZIEL.includes(v.art) && v.lernziel === k);
  return lernziele
    .filter((l) => faellig(l, versuche) && mitAbstand(l.kurznummer, versuche))
    .map((l) => l.kurznummer)
    .sort((a, b) => erste(a) - erste(b));
}

/** Was `abfrageZiel` über den Turn wissen muss. */
export interface Abfragelage {
  abstand: AbfrageAbstand;
  lernziele: readonly AbfrageLernziel[];
  versuche: readonly AbfrageVersuch[];
  /** Die Art der Frage, die die Person gerade beantwortet oder übersprungen hat. */
  offen: FrageArt;
  /** Die Art, die ohne Abfrage folgte. */
  vorgesehen: FrageArt;
  /** Ticket 95: Der Schritt `erledigt` endet jetzt. `naechster` false: Es war der letzte. null: kein Wechsel. */
  wechsel: { erledigt: number; naechster: boolean } | null;
}

/** Ob der Abstand erreicht ist. "mehrere Schritte": nach jedem zweiten erledigten Schritt seit der letzten Abfrage. */
function erreicht(x: Abfragelage): boolean {
  switch (x.abstand) {
    case "nie":
      return false;
    case "denkschritt":
      return true;
    case "schritt":
      return x.wechsel !== null;
    case "mehrere_schritte": {
      if (!x.wechsel) return false;
      const letzte = x.versuche[letzteAbfrage(x.versuche)];
      return x.wechsel.erledigt - (letzte?.schritt ?? 0) >= 2;
    }
  }
}

/**
 * Das Lernziel der nächsten Abfragefrage im Gespräch, null: keine Abfrage. Sie kommt nur, wo als Nächstes neuer Stoff
 * käme, also eine Vermutung nach einer Lernzielfrage oder beim Schrittwechsel, nicht nach dem letzten Schritt. Eine
 * laufende Abfrage geht weiter, bis jedes fällige Lernziel darin vorkam. Eine neue beginnt, wenn der Abstand erreicht
 * ist. Ein Lernziel, das seit ihrem Beginn schon in einer Zwischenfrage kam, fragt die laufende nicht noch einmal.
 */
export function abfrageZiel(x: Abfragelage): string | null {
  if (x.abstand === "nie" || x.vorgesehen !== "vermutung" || !NACH_LERNZIEL.includes(x.offen)) return null;
  if (x.wechsel && !x.wechsel.naechster) return null;
  const laufend = x.offen === "abfrage";
  if (!laufend && !erreicht(x)) return null;
  const schon = laufend
    ? new Set(
        x.versuche
          .slice(letzteAbfrage(x.versuche))
          .flatMap((v) => (v.art === "abfrage" && v.lernziel !== null ? [v.lernziel] : [])),
      )
    : new Set<string>();
  // Ticket 156: Nur die laufende Abfrage lässt aus, was seit ihrem Beginn als Zwischenfrage kam. Eine neue fragt es
  // wieder, wenn es noch fällig ist.
  const zwischen = laufend ? inZwischenfrage(x.versuche) : new Set<string>();
  return abfragbar(x.lernziele, x.versuche).find((k) => !schon.has(k) && !zwischen.has(k)) ?? null;
}

/** Die Abfrage im Gespräch läuft: Die letzte Frage im Hauptgespräch ist eine Abfragefrage, beantwortet oder offen. */
function abfrageLaeuft(versuche: readonly AbfrageVersuch[]): boolean {
  const i = zuletzt(versuche, (v) => !SEITENZWEIG.includes(v.art));
  return versuche[i]?.art === "abfrage";
}

/**
 * Die Lernziele, die jetzt als Abfrage in der Zwischenfrage kommen dürfen, in ihrer Reihenfolge. Ticket 154: nur solange
 * die Abfrage im Gespräch läuft, also nie zwischen zwei Abfragen. Dort fällige Lernziele mit Abstand, die die laufende
 * Abfrage noch nicht fragte und die seit ihrem Beginn nicht schon beantwortet als Zwischenfrage kamen. `offen`: das
 * Lernziel der offenen Abfragefrage im Gespräch, das die Zwischenfrage nicht vorwegnimmt.
 */
export function zwischenfrageZiele(abstand: AbfrageAbstand, lernziele: readonly AbfrageLernziel[], versuche: readonly AbfrageVersuch[], offen: string | null): string[] {
  if (abstand === "nie" || !abfrageLaeuft(versuche)) return [];
  const schon = new Set(
    versuche
      .slice(letzteAbfrage(versuche))
      .flatMap((v) => (v.art === "abfrage" && v.lernziel !== null ? [v.lernziel] : [])),
  );
  const zwischen = inZwischenfrage(versuche);
  return abfragbar(lernziele, versuche).filter((k) => k !== offen && !schon.has(k) && !zwischen.has(k));
}

/** Das erste Lernziel aus `zwischenfrageZiele`, null: keines. */
export function zwischenfrageZiel(abstand: AbfrageAbstand, lernziele: readonly AbfrageLernziel[], versuche: readonly AbfrageVersuch[], offen: string | null): string | null {
  return zwischenfrageZiele(abstand, lernziele, versuche, offen)[0] ?? null;
}

/** Wie die Lernzielfrage zum Lernziel ausging: ihre Frage und ob die Person sie ohne Hilfe sofort richtig hatte. */
export function lernzielfrageDavor(kurznummer: string, versuche: readonly AbfrageVersuch[]): { frage: string; ohneHilfe: boolean } | null {
  const start = zuletzt(versuche, (v) => ZUM_LERNZIEL.includes(v.art) && v.lernziel === kurznummer);
  const frage = versuche[start];
  if (!frage) return null;
  const ende = zuletzt(versuche, (v) => KETTE.includes(v.art) && v.lernziel === kurznummer && v.stand !== null);
  const stand = ende >= start ? versuche[ende]?.stand : undefined;
  return { frage: frage.frage, ohneHilfe: stand === "unaided" || stand === "unaided_now" };
}

/**
 * Die Versuche der Session für die Abfrage, ältester zuerst: Hauptgespräch und beantwortete im Seitenzweig. Eine im
 * Voraus geschriebene Zwischenfrage zählt erst, wenn die Person sie beantwortet.
 */
export async function abfrageVersucheIn(tx: AppDb, sessionId: string): Promise<AbfrageVersuch[]> {
  const zeilen = await tx
    .select({
      art: versuch.art,
      lernzielNr: lernziel.nr,
      frage: versuch.frage,
      schritt: schritt.nr,
      beantwortetAm: versuch.beantwortetAm,
      abgeschlossen: versuch.abgeschlossen,
      stand: versuch.standDanach,
    })
    .from(versuch)
    .innerJoin(schritt, eq(schritt.id, versuch.schrittId))
    .leftJoin(lernziel, eq(lernziel.id, versuch.lernzielId))
    .where(and(eq(versuch.sessionId, sessionId), or(notInArray(versuch.art, [...SEITENZWEIG]), isNotNull(versuch.beantwortetAm))))
    .orderBy(asc(versuch.gestelltAm), asc(versuch.id));
  return zeilen.map((z) => ({
    art: z.art,
    lernziel: z.lernzielNr === null ? null : `L${String(z.lernzielNr)}`,
    frage: z.frage,
    schritt: z.schritt,
    beantwortet: z.beantwortetAm !== null,
    abgeschlossen: z.abgeschlossen,
    stand: z.stand,
  }));
}

type Lernziel = Lage["lernziele"][number];

/** Die Lernziele aller Schritte des Plans in seiner Reihenfolge, ohne die aus dem Kontext entfernten. */
export function lernzieleDesPlans(lage: Lage): Lernziel[] {
  return (lage.session.plan ?? []).flatMap((p) =>
    p.lernziele.flatMap((l) => {
      const z = lage.lernziele.find((x) => x.id === l.id);
      return z && !z.ausKontextEntfernt ? [z] : [];
    }),
  );
}

/**
 * Ticket 154: Die Lernziele, zu denen Turny eine Abfragefrage im Voraus schreibt, in ihrer Reihenfolge: jedes fällige,
 * sobald seine Lernzielfrage abgeschlossen ist, auch ohne Abstand. Ausser das Lernziel wird gerade im Gespräch
 * abgefragt. Beim Abfrage-Abstand "nie" keines.
 */
export function vorschreibZiele(abstand: AbfrageAbstand, lernziele: readonly AbfrageLernziel[], versuche: readonly AbfrageVersuch[]): string[] {
  if (abstand === "nie") return [];
  const offen = versuche.find((v) => v.art === "abfrage" && !v.beantwortet)?.lernziel ?? null;
  return lernziele.filter((l) => l.kurznummer !== offen && faellig(l, versuche)).map((l) => l.kurznummer);
}

/** Die vorausgeschriebenen Abfragefragen der Session, die noch niemand beantwortet hat, je Lernziel die neueste. */
export async function vorausgeschriebenIn(tx: AppDb, sessionId: string): Promise<Map<string, { id: string; frage: string }>> {
  const zeilen = await tx
    .select({ id: versuch.id, frage: versuch.frage, lernzielId: versuch.lernzielId })
    .from(versuch)
    .where(and(eq(versuch.sessionId, sessionId), eq(versuch.art, "zwischenfrage"), isNull(versuch.beantwortetAm), isNotNull(versuch.lernzielId)))
    .orderBy(desc(versuch.gestelltAm));
  const je = new Map<string, { id: string; frage: string }>();
  for (const z of zeilen) if (z.lernzielId && !je.has(z.lernzielId)) je.set(z.lernzielId, { id: z.id, frage: z.frage });
  return je;
}

/**
 * Die Abfrage als Zwischenfrage, die jetzt dran ist: die vorausgeschriebene Frage zum ersten Lernziel aus
 * `zwischenfrageZiele`, für das eine bereitliegt. null: keine, oder es gibt die Session für die Person nicht.
 */
export async function abfrageAlsZwischenfrage(tx: AppDb, personId: string, sessionId: string) {
  const lage = await lageLesen(tx, personId, sessionId);
  // Ticket 180: Im freien Lernen kommt keine Abfrage, auch nicht als Zwischenfrage.
  if (!lage?.session.planAn) return null;
  const imPlan = lernzieleDesPlans(lage);
  const versuche = await abfrageVersucheIn(tx, sessionId);
  const offen = versuche.find((v) => v.art === "abfrage" && !v.beantwortet)?.lernziel ?? null;
  const bereit = await vorausgeschriebenIn(tx, sessionId);
  for (const k of zwischenfrageZiele(lage.session.abfrageAbstand, imPlan, versuche, offen)) {
    const l = imPlan.find((z) => z.kurznummer === k);
    const frage = l && bereit.get(l.id);
    if (frage) return frage;
  }
  return null;
}

/**
 * Ticket 154: Das Lernziel, zu dem Turny jetzt eine Abfragefrage vorausschreibt, mit der Lernzielfrage davor und dem
 * Schritt, in dem ihr Versuch liegt: der laufende, sonst der letzte. null: Für jedes fällige Lernziel liegt schon eine
 * bereit, oder es gibt die Session für die Person nicht.
 */
export async function vorzuschreiben(tx: AppDb, personId: string, sessionId: string) {
  const lage = await lageLesen(tx, personId, sessionId);
  // Ticket 180: Im freien Lernen schreibt Turny keine Abfrage voraus.
  if (!lage?.session.planAn) return null;
  const imPlan = lernzieleDesPlans(lage);
  const versuche = await abfrageVersucheIn(tx, sessionId);
  const bereit = await vorausgeschriebenIn(tx, sessionId);
  const l = vorschreibZiele(lage.session.abfrageAbstand, imPlan, versuche)
    .map((k) => imPlan.find((z) => z.kurznummer === k))
    .find((z) => z !== undefined && !bereit.has(z.id));
  if (!l) return null;
  const [ort] = await tx
    .select({ id: schritt.id, nr: schritt.nr, einschaetzung: schritt.einschaetzung })
    .from(schritt)
    .where(eq(schritt.sessionId, sessionId))
    .orderBy(sql`${schritt.status} = 'laeuft' desc`, desc(schritt.nr))
    .limit(1);
  if (!ort) return null;
  return { lage, lernziel: l, davor: lernzielfrageDavor(l.kurznummer, versuche), schritt: ort };
}
