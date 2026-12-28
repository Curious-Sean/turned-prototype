import { Hono } from "hono";
import { and, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { karteikarte, lernziel, session, termin, thema } from "./db/schema";
import type { Angemeldet } from "./http";
import {
  uhrSchema,
  wiederholFokusSchema,
  wiederholFolgeSchema,
  wiederholTiefeSchema,
  type WiederholWahl,
  type Fehler,
  type Kartenthema,
  type Listenkarte,
  type Prioritaet,
  type Uhr,
  type WiederholenAuswahl,
  type WiederholKarte,
  type Zweck,
  STAND_RANG,
} from "../shared/schemas";
import { KARTEN_NACH_UHR, karteImFilter, stapelVon } from "../shared/wiederhol-filter";

// Wiederholen, Ticket 32. Siehe 03-lernablauf.md, "Wiederholen": Der Filter (Ticket 482, Regeln in
// wiederhol-filter.ts) wählt und sortiert die Karteikarten, die Uhr begrenzt die Menge. Fällig wird eine Karte nach FSRS (fsrs.ts), die Ansicht ändert daran nichts.
// Vorbild im Mockup: TL.filter und TL.startAnsicht. Alles läuft ohne Modell, also auch bei erreichtem Kostenlimit.

/** Eine Karte mit allem, was die Regeln der Ansichten brauchen. */
interface Eintrag {
  karte: WiederholKarte;
  /** null: Lernziel einer Session ohne Thema, zählt als nicht für die Prüfung gelernt (Ticket 292, ADR 0011). */
  zweck: Zweck | null;
  /** Tage bis zur nächsten Prüfung des Themas ab heute. null: keine Prüfung angesetzt. */
  pruefungInTagen: number | null;
  faellig: Date;
  angelegtAm: Date;
  /** Die letzte Wiederholung nach FSRS. null: nie wiederholt. */
  zuletzt: Date | null;
  /** Ticket 142: die Session, in der die Karte entstand, also ihr Set. null: keine, oder die Session liegt im Papierkorb. */
  set: { id: string; name: string; angelegtAm: Date } | null;
}

const PRIO_RANG: Record<Prioritaet, number> = { niedrig: 0, normal: 1, hoch: 2 };

/** Passt die Karte zur Auswahl? Tabelle in 03-lernablauf.md, "Ein Filter für Karten und Sessions". */
function passt(e: Eintrag, wahl: Pick<WiederholWahl, "tiefe" | "fokus" | "markiert">): boolean {
  if (wahl.markiert) return e.karte.unklar;
  return karteImFilter({ zweck: e.zweck, prioritaet: e.karte.prioritaet }, wahl);
}

/** Überall: Booster, dann Priorität, dann Stand (schwächster zuerst), dann Überfälligkeit (am längsten fällig zuerst). */
function dringlichkeit(a: Eintrag, b: Eintrag): number {
  return (
    Number(b.karte.booster) - Number(a.karte.booster) ||
    PRIO_RANG[b.karte.prioritaet] - PRIO_RANG[a.karte.prioritaet] ||
    STAND_RANG[a.karte.stand] - STAND_RANG[b.karte.stand] ||
    a.faellig.getTime() - b.faellig.getTime()
  );
}

/** "Am längsten nicht wiederholt": Booster, dann am längsten nicht Gesehenes zuerst. Nie Wiederholtes zählt als am längsten. */
function langeNichtGesehen(a: Eintrag, b: Eintrag): number {
  return Number(b.karte.booster) - Number(a.karte.booster) || (a.zuletzt?.getTime() ?? 0) - (b.zuletzt?.getTime() ?? 0);
}

/** Ticket 491, "Zuletzt erstellt": Booster, dann das Neuste. Zusammen erstellte Karten nach Dringlichkeit. */
function zuletztErstellt(a: Eintrag, b: Eintrag): number {
  return Number(b.karte.booster) - Number(a.karte.booster) || b.angelegtAm.getTime() - a.angelegtAm.getTime() || dringlichkeit(a, b);
}

const beantwortet = (e: Eintrag) => e.karte.stand !== "open";

/**
 * Ticket 491, entschieden am 25.12.2026 vom Gründer: Ohne Fokus kommen Karten, deren Lernziel noch nie beantwortet ist,
 * nach den schon beantworteten. Sonst verdrängen viele neue Karten das Fällige. Ein Booster geht auch hier vor.
 */
function sortierung(wahl: WiederholWahl): (a: Eintrag, b: Eintrag) => number {
  if (wahl.markiert) return dringlichkeit;
  if (wahl.folge === "erstellt") return zuletztErstellt;
  const folge = wahl.folge === "lange" ? langeNichtGesehen : dringlichkeit;
  if (wahl.fokus !== null) return folge;
  return (a, b) => Number(b.karte.booster) - Number(a.karte.booster) || Number(beantwortet(b)) - Number(beantwortet(a)) || folge(a, b);
}

/** Ticket 142: jede Session mit Karten unter `passend`, neueste zuerst, wie die Liste der Sets im Mockup (setsAns). */
function setsAus(passend: Eintrag[]): WiederholenAuswahl["sets"] {
  const sets = new Map<string, { id: string; name: string; thema: string | null; anzahl: number; angelegtAm: Date }>();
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
 * Die Auswahl aus allen Karten der Person. Ticket 142: Mit angekreuzten Sets nur deren Karten, Set für Set in der
 * Reihenfolge des Ankreuzens und ohne Grenze der Uhr, wie TL.selCards im Mockup.
 */
export function auswaehlen(eintraege: Eintrag[], wahl: WiederholWahl, uhr: Uhr | null, sets: string[] = []): WiederholenAuswahl {
  const passend = eintraege.filter((e) => passt(e, wahl)).sort(sortierung(wahl));
  const alleSets = setsAus(passend);
  if (sets.length > 0) {
    const karten = sets.flatMap((id) => passend.filter((e) => e.set?.id === id).map((e) => e.karte));
    return { karten, gesamt: karten.length, grenze: null, durchgang: karten.map((k) => k.id), sets: alleSets };
  }
  const g = wahl.markiert || uhr === null ? null : KARTEN_NACH_UHR[uhr];
  const karten = (g === null ? passend : passend.slice(0, g)).map((e) => e.karte);
  return { karten, gesamt: passend.length, grenze: g, durchgang: karten.map((k) => k.id), sets: alleSets };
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
    // Ticket 292: Karten zu Lernzielen einer Session ohne Thema kommen ohne Thema mit.
    .leftJoin(thema, eq(thema.id, lernziel.themaId))
    .leftJoin(session, eq(session.id, karteikarte.sessionId));
  return zeilen.map(({ k, nr, stand, prioritaet, t, s }) => ({
    karte: {
      id: k.id,
      lernzielId: k.lernzielId,
      themaId: t?.id ?? null,
      thema: t?.name ?? null,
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
    zweck: t?.zweck ?? null,
    pruefungInTagen: t === null ? null : (tageBis.get(t.id) ?? null),
    faellig: k.faellig,
    angelegtAm: k.angelegtAm,
    zuletzt: k.fsrs.last_review === null ? null : new Date(k.fsrs.last_review),
    set: s,
  }));
}

const stapelDer = (e: Eintrag) => stapelVon(e.karte.themaId, e.set);

const alsListenkarte = (e: Eintrag): Listenkarte => ({
  ...e.karte,
  session: e.set && { id: e.set.id, name: e.set.name },
  zweck: e.zweck,
  pruefungInTagen: e.pruefungInTagen,
  zuletzt: e.zuletzt?.toISOString() ?? null,
  erstelltAm: e.angelegtAm.toISOString(),
});

/**
 * Ticket 482: die fälligen Karten je Thema für die Zeilen der Übersicht. Filtern und ordnen macht die Übersicht selbst,
 * so wirkt jeder Filter sofort und für Karten und Sessions gleich.
 */
function themenAus(eintraege: Eintrag[], jetzt: number): Kartenthema[] {
  const themen = new Map<string, Eintrag[]>();
  for (const e of eintraege) themen.set(stapelDer(e), [...(themen.get(stapelDer(e)) ?? []), e]);
  return [...themen.values()].flatMap((alle) => {
    const stapel = new Map<string, Kartenthema["stapel"][number]>();
    for (const e of alle.filter((x) => x.faellig.getTime() <= jetzt)) {
      const geprueft = beantwortet(e);
      const schluessel = `${e.karte.prioritaet} ${String(geprueft)}`;
      const bisher = stapel.get(schluessel);
      const seit = e.faellig.toISOString();
      const erstellt = e.angelegtAm.toISOString();
      stapel.set(schluessel, {
        prioritaet: e.karte.prioritaet,
        geprueft,
        anzahl: (bisher?.anzahl ?? 0) + 1,
        faelligSeit: bisher && bisher.faelligSeit < seit ? bisher.faelligSeit : seit,
        erstelltAm: bisher && bisher.erstelltAm > erstellt ? bisher.erstelltAm : erstellt,
      });
    }
    const [erste] = alle;
    if (!erste) return [];
    const zuletzt = Math.max(...alle.map((e) => e.zuletzt?.getTime() ?? 0));
    return [
      {
        themaId: erste.karte.themaId,
        thema: erste.karte.thema,
        session: erste.karte.themaId === null && erste.set ? { id: erste.set.id, name: erste.set.name } : null,
        zweck: erste.zweck,
        pruefungInTagen: erste.pruefungInTagen,
        zuletzt: zuletzt === 0 ? null : new Date(zuletzt).toISOString(),
        stapel: [...stapel.values()],
      },
    ];
  });
}

const idListe = (einzeln: z.ZodType<string, string>) =>
  z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",") : []))
    .pipe(z.array(einzeln).max(100));

const anfrageSchema = z.object({
  tiefe: wiederholTiefeSchema.optional(),
  fokus: wiederholFokusSchema.optional(),
  folge: wiederholFolgeSchema,
  markiert: z.literal("1").optional(),
  zeit: z.coerce.number().pipe(uhrSchema).optional(),
  faellig: z.literal("1").optional(),
  /** Ticket 482: nur Karten dieser Stapel, durch Komma getrennt, siehe `stapelVon`. */
  themen: idListe(z.union([z.uuid(), z.literal("ohne"), z.templateLiteral(["session:", z.uuid()])])),
  /** Ticket 142: die angekreuzten Sets, durch Komma getrennt. */
  sets: idListe(z.uuid()),
});

/** Ticket 626: die Karten für eine Schachpartie: zuerst die fälligen nach Dringlichkeit, dann die übrigen nach Fälligkeit. */
export async function kartenFuerSchach(tx: AppDb, themaId: string | null, jetzt: number): Promise<WiederholKarte[]> {
  const alle = (await eintraegeLesen(tx)).filter((e) => themaId === null || e.karte.themaId === themaId);
  const faellig = alle.filter((e) => e.faellig.getTime() <= jetzt).sort(dringlichkeit);
  const spaeter = alle.filter((e) => e.faellig.getTime() > jetzt).sort((a, b) => a.faellig.getTime() - b.faellig.getTime());
  return [...faellig, ...spaeter].map((e) => e.karte);
}

/** Weg zur Auswahl beim Wiederholen. */
export function wiederholenRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  // Die Karten einer Auswahl. Mit faellig=1 nur die fälligen, für "Heute".
  routen.get("/wiederholen", async (c) => {
    const anfrage = anfrageSchema.safeParse(c.req.query());
    if (!anfrage.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { tiefe = null, fokus = null, folge, markiert, zeit = null, faellig, themen, sets } = anfrage.data;
    const alle = await alsPerson(db, c.var.personId, eintraegeLesen);
    const jetzt = Date.now();
    const eintraege = alle.filter(
      (e) => (!faellig || e.faellig.getTime() <= jetzt) && (themen.length === 0 || themen.includes(stapelDer(e))),
    );
    return c.json<WiederholenAuswahl>(auswaehlen(eintraege, { tiefe, fokus, folge, markiert: markiert === "1" }, zeit, sets));
  });

  // Ticket 482: die Zeilen der Karten auf der Übersicht.
  routen.get("/wiederholen/themen", async (c) =>
    c.json<Kartenthema[]>(themenAus(await alsPerson(db, c.var.personId, eintraegeLesen), Date.now())),
  );

  // Ticket 498: alle Karten für die grosse Ansicht der Liste, auch noch nicht fällige. Filtern und ordnen macht die Ansicht.
  routen.get("/wiederholen/karten", async (c) =>
    c.json<Listenkarte[]>((await alsPerson(db, c.var.personId, eintraegeLesen)).map(alsListenkarte)),
  );

  return routen;
}
