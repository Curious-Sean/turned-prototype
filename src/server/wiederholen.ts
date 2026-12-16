import { Hono } from "hono";
import { and, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { karteikarte, lernziel, session, termin, thema } from "./db/schema";
import type { Angemeldet } from "./http";
import {
  ansichtSchema,
  uhrSchema,
  type Ansicht,
  type Fehler,
  type Prioritaet,
  type Stand,
  type Uhr,
  type WiederholenAuswahl,
  type WiederholKarte,
  type Zweck,
  STAND_RANG,
} from "../shared/schemas";

// Wiederholen, Ticket 32. Siehe 03-lernablauf.md, "Wiederholen": Die Ansichten filtern und sortieren die Karteikarten
// aller Themen, die Uhr begrenzt die Menge. Fällig wird eine Karte nach FSRS (fsrs.ts), die Ansicht ändert daran nichts.
// Vorbild im Mockup: TL.filter und TL.startAnsicht. Alles läuft ohne Modell, also auch bei erreichtem Kostenlimit.

/** Eine Karte mit allem, was die Regeln der Ansichten brauchen. */
interface Eintrag {
  karte: WiederholKarte;
  zweck: Zweck;
  /** Tage bis zur nächsten Prüfung des Themas ab heute. null: keine Prüfung angesetzt. */
  pruefungInTagen: number | null;
  faellig: Date;
  /** Die letzte Wiederholung nach FSRS. null: nie wiederholt. */
  zuletzt: Date | null;
  /** Ticket 142: die Session, in der die Karte entstand, also ihr Set. null: keine, oder die Session liegt im Papierkorb. */
  set: { id: string; name: string; angelegtAm: Date } | null;
}

/** Karten pro Uhr (03-lernablauf.md, "Karten abfragen"). */
const KARTEN_NACH_UHR: Record<Uhr, number> = { 15: 5, 30: 10, 60: 20 };

/** "Noch nicht sicher": Stand weder ohne Hilfe später noch selbst. */
const SICHER: Stand[] = ["unaided", "selbst"];

const PRIO_RANG: Record<Prioritaet, number> = { niedrig: 0, normal: 1, hoch: 2 };

const nichtSicher = (e: Eintrag) => !SICHER.includes(e.karte.stand);
const geprueft = (e: Eintrag) => e.karte.stand !== "open";
const normalOderHoch = (e: Eintrag) => e.karte.prioritaet !== "niedrig";
const pruefungBald = (e: Eintrag) => e.pruefungInTagen !== null && e.pruefungInTagen <= 30;
const fuerPraxis = (e: Eintrag) => e.zweck !== "pruefung";

/** Filter pro Ansicht, Tabelle in 03-lernablauf.md. */
const FILTER: Record<Ansicht, (e: Eintrag) => boolean> = {
  markiert: (e) => e.karte.unklar,
  breit: geprueft,
  vor_pruefung_breit: (e) => nichtSicher(e) && normalOderHoch(e) && pruefungBald(e),
  vor_pruefung_tief: (e) => nichtSicher(e) && e.karte.prioritaet === "hoch" && pruefungBald(e),
  praxis: (e) => nichtSicher(e) && normalOderHoch(e) && fuerPraxis(e),
  pause: (e) => nichtSicher(e) && normalOderHoch(e) && fuerPraxis(e),
  langzeitpflege: geprueft,
};

/** Überall: Booster, dann Priorität, dann Stand (schwächster zuerst), dann Überfälligkeit (am längsten fällig zuerst). */
function dringlichkeit(a: Eintrag, b: Eintrag): number {
  return (
    Number(b.karte.booster) - Number(a.karte.booster) ||
    PRIO_RANG[b.karte.prioritaet] - PRIO_RANG[a.karte.prioritaet] ||
    STAND_RANG[a.karte.stand] - STAND_RANG[b.karte.stand] ||
    a.faellig.getTime() - b.faellig.getTime()
  );
}

/** Langzeitpflege: Booster, dann am längsten nicht Gesehenes zuerst. Nie Wiederholtes zählt als am längsten. */
function langeNichtGesehen(a: Eintrag, b: Eintrag): number {
  return Number(b.karte.booster) - Number(a.karte.booster) || (a.zuletzt?.getTime() ?? 0) - (b.zuletzt?.getTime() ?? 0);
}

/** Wie viele Karten die Ansicht bei dieser Uhr zeigt. null: ohne Grenze. */
function grenze(ansicht: Ansicht, uhr: Uhr): number | null {
  if (ansicht === "markiert") return null;
  return ansicht === "pause" ? Math.round(KARTEN_NACH_UHR[uhr] * 1.5) : KARTEN_NACH_UHR[uhr];
}

/**
 * Die Reihenfolge des Abfragens: reihum ein Thema nach dem anderen, in jedem Thema in der Sortierung der Ansicht. So
 * stammen aufeinanderfolgende Karten aus verschiedenen Themen, solange die Auswahl das erlaubt.
 */
function themenAbwechseln(karten: WiederholKarte[]): string[] {
  const gruppen = new Map<string, string[]>();
  for (const k of karten) gruppen.set(k.themaId, [...(gruppen.get(k.themaId) ?? []), k.id]);
  const reihe: string[] = [];
  for (let stelle = 0; reihe.length < karten.length; stelle += 1) {
    for (const ids of gruppen.values()) {
      const id = ids[stelle];
      if (id !== undefined) reihe.push(id);
    }
  }
  return reihe;
}

/** Ticket 142: jede Session mit Karten unter `passend`, neueste zuerst, wie die Liste der Sets im Mockup (setsAns). */
function setsAus(passend: Eintrag[]): WiederholenAuswahl["sets"] {
  const sets = new Map<string, { id: string; name: string; thema: string; anzahl: number; angelegtAm: Date }>();
  for (const e of passend) {
    if (!e.set) continue;
    const s = sets.get(e.set.id) ?? { ...e.set, thema: e.karte.thema, anzahl: 0 };
    s.anzahl += 1;
    sets.set(e.set.id, s);
  }
  return [...sets.values()]
    .sort((a, b) => b.angelegtAm.getTime() - a.angelegtAm.getTime())
    .map(({ id, name, thema, anzahl }) => ({ id, name, thema, anzahl }));
}

/**
 * Die Auswahl einer Ansicht aus allen Karten der Person. Ticket 142: Mit angekreuzten Sets nur deren Karten, Set für Set in
 * der Reihenfolge des Ankreuzens und ohne Grenze der Uhr, wie TL.selCards im Mockup.
 */
export function auswaehlen(eintraege: Eintrag[], ansicht: Ansicht, uhr: Uhr, sets: string[] = []): WiederholenAuswahl {
  const passend = eintraege.filter(FILTER[ansicht]).sort(ansicht === "langzeitpflege" ? langeNichtGesehen : dringlichkeit);
  const anzahlen = Object.fromEntries(
    ansichtSchema.options.map((a) => [a, eintraege.filter(FILTER[a]).length]),
  ) as Record<Ansicht, number>;
  const alleSets = setsAus(passend);
  if (sets.length > 0) {
    const karten = sets.flatMap((id) => passend.filter((e) => e.set?.id === id).map((e) => e.karte));
    return { karten, gesamt: karten.length, grenze: null, durchgang: karten.map((k) => k.id), anzahlen, sets: alleSets };
  }
  const g = grenze(ansicht, uhr);
  const karten = (g === null ? passend : passend.slice(0, g)).map((e) => e.karte);
  return { karten, gesamt: passend.length, grenze: g, durchgang: themenAbwechseln(karten), anzahlen, sets: alleSets };
}

/** Alle Karten, die `tx` sieht, mit Lernziel, Thema und der nächsten Prüfung des Themas. */
async function eintraegeLesen(tx: AppDb): Promise<Eintrag[]> {
  const pruefungen = await tx
    .select({ themaId: termin.themaId, tage: sql<number>`min(${termin.datum} - current_date)::int` })
    .from(termin)
    .where(and(eq(termin.art, "pruefung"), gte(termin.datum, sql`current_date`)))
    .groupBy(termin.themaId);
  const tageBis = new Map(pruefungen.map((p) => [p.themaId, p.tage]));
  const zeilen = await tx
    .select({
      k: karteikarte,
      nr: lernziel.nr,
      stand: lernziel.stand,
      prioritaet: lernziel.prioritaet,
      t: thema,
      s: { id: session.id, name: session.name, angelegtAm: session.angelegtAm },
    })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .innerJoin(thema, eq(thema.id, lernziel.themaId))
    .leftJoin(session, eq(session.id, karteikarte.sessionId));
  return zeilen.map(({ k, nr, stand, prioritaet, t, s }) => ({
    karte: {
      id: k.id,
      lernzielId: k.lernzielId,
      themaId: t.id,
      thema: t.name,
      kurznummer: `L${String(nr)}`,
      frage: k.frage,
      antwort: k.antwort,
      stand,
      prioritaet,
      unklar: k.unklar,
      gesperrt: k.gesperrt,
      booster: k.booster,
      faellig: k.faellig.toISOString(),
    },
    zweck: t.zweck,
    pruefungInTagen: tageBis.get(t.id) ?? null,
    faellig: k.faellig,
    zuletzt: k.fsrs.last_review === null ? null : new Date(k.fsrs.last_review),
    set: s,
  }));
}

const anfrageSchema = z.object({
  ansicht: ansichtSchema,
  zeit: z.coerce.number().pipe(uhrSchema),
  faellig: z.literal("1").optional(),
  /** Ticket 142: die angekreuzten Sets, durch Komma getrennt. */
  sets: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",") : []))
    .pipe(z.array(z.uuid()).max(100)),
});

/** Weg zur Auswahl beim Wiederholen. */
export function wiederholenRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  // Die Karten einer Ansicht. Mit faellig=1 nur die fälligen, für "Heute".
  routen.get("/wiederholen", async (c) => {
    const anfrage = anfrageSchema.safeParse(c.req.query());
    if (!anfrage.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { ansicht, zeit, faellig, sets } = anfrage.data;
    const alle = await alsPerson(db, c.var.personId, eintraegeLesen);
    const jetzt = Date.now();
    const eintraege = faellig ? alle.filter((e) => e.faellig.getTime() <= jetzt) : alle;
    return c.json<WiederholenAuswahl>(auswaehlen(eintraege, ansicht, zeit, sets));
  });

  return routen;
}
