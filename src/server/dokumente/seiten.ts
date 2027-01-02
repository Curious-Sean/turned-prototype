import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "../db/client";
import { bildbeschreibung, seite } from "../db/schema";
import type { Bildart } from "../../shared/schemas";

/**
 * Beschreibung oder Abschrift einer Seite mit eigenem Bild durch das günstige Modell (Tickets 08 und 69). `fundstelleImWortlaut: false` heisst: Der Text
 * steht nicht im Dokument. Turny darf ihn nicht als Fundstelle mit Zeichenbereich belegen, die Prüfung der Kernwörter
 * an der Fundstelle (01-architektur.md, "Fragen vor der Anzeige prüfen") findet ihn nicht im Seitentext.
 */
export interface Bildbeschreibung {
  art: Exclude<Bildart, "nichts_noetig">;
  text: string;
  fundstelleImWortlaut: false;
}

/** Eine Seite, wie "Seiten lesen" sie zurückgibt: der Seitentext (`seiteSchema`), dazu die Bildbeschreibung. */
export interface GeleseneSeite {
  nr: number;
  zeitmarke: string | null;
  /** Bei Transkripten jede Zeitmarke der Seite mit ihrer Stelle im Text, wie `seiteSchema`. Sonst leer. */
  zeitmarken: { zeitmarke: string; stelle: number }[];
  text: string;
  /** Leer bei Seiten ohne eigenes Bild, bei "nichts nötig" und wenn der Aufruf scheiterte. */
  bildbeschreibung: Bildbeschreibung | null;
  /** Ob die Seite ein Bild hat, das kein Modell gelesen hat, noch nicht oder weil es scheiterte (Ticket 800). */
  bildFehlt: boolean;
}

/** `bildFehlt` in einer Abfrage von `seite` mit LEFT JOIN auf `bildbeschreibung`. */
export const BILD_FEHLT = sql<boolean>`(jsonb_array_length(${seite.meldegruende}) > 0 AND ${bildbeschreibung.nr} IS NULL)`;

/**
 * Die Seiten `nummern` eines Dokuments der Person, aufsteigend. Nummern ohne Seite fehlen in der Liste.
 * Grundlage des Werkzeugs "Seiten lesen" (Ticket 14). Läuft unter Row-Level Security als die Person.
 */
export function seitenLesen(
  db: Datenbank,
  personId: string,
  dokumentId: string,
  nummern: number[],
): Promise<GeleseneSeite[]> {
  return alsPerson(db, personId, (tx) => seitenLesenIn(tx, dokumentId, nummern));
}

/** Wie `seitenLesen`, in einer Transaktion, die schon als die Person läuft. */
export async function seitenLesenIn(tx: AppDb, dokumentId: string, nummern: number[]): Promise<GeleseneSeite[]> {
  const zeilen = await tx
    .select({
      nr: seite.nr,
      zeitmarke: seite.zeitmarke,
      zeitmarken: seite.zeitmarken,
      text: seite.text,
      art: bildbeschreibung.art,
      beschreibung: bildbeschreibung.text,
      bildFehlt: BILD_FEHLT,
    })
    .from(seite)
    .leftJoin(bildbeschreibung, and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)))
    .where(and(eq(seite.dokumentId, dokumentId), inArray(seite.nr, nummern)))
    .orderBy(asc(seite.nr));
  return zeilen.map(({ art, beschreibung, ...s }) => ({
    ...s,
    bildbeschreibung:
      art === null || art === "nichts_noetig" || beschreibung === null
        ? null
        : { art, text: beschreibung, fundstelleImWortlaut: false },
  }));
}
