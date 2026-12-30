import { sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";

// Freiwilliges Wochenlimit, siehe 01-architektur.md, "Modell-Gateway". Ohne Eintrag der Person gilt keines (Ticket 696).
//
// - Die Woche beginnt Montag 00:00 in der Zeitzone der Konfiguration (KOSTENLIMIT_ZEITZONE, Startwert Europe/Zurich).
// - Es zählen Aufrufe über den eigenen Schlüssel, dazu die bis 0.7.0 über den Schlüssel der Verwaltung (Modus "turned").
//   Claude Code, ChatGPT und eine eigene Adresse kosten nichts pro Aufruf und zählen nicht.
// - Ein Aufruf ohne Preis im Modellkatalog hat keine Kosten und zählt nicht.
// - Geprüft wird vor jedem Auftrag: Ist der Verbrauch der laufenden Woche mindestens so hoch wie das Limit, geht
//   kein Aufruf an den Anbieter. Ein einzelner Auftrag darf das Limit überschreiten, weil seine Kosten erst nach
//   der Antwort feststehen.

/** Stand des Kostenlimits einer Person. `bis`: Beginn der nächsten Woche, ab dann zählt der Verbrauch neu. */
export type Kostenstand = { erreicht: false } | { erreicht: true; bis: Date };

export interface Kostenlimit {
  /** Ob die Person ihr Limit der Woche erreicht hat, die `jetzt` enthält. */
  pruefen: (personId: string, jetzt: Date) => Promise<Kostenstand>;
}

/** Limit, null ohne, und Verbrauch der Woche, die `jetzt` enthält, in Dollar. Für den Rest im Profil (Ticket 38). */
export type Wochenkosten = (personId: string, jetzt: Date) => Promise<{ limit: number | null; verbraucht: number; bis: Date }>;

export interface KostenlimitEinstellungen {
  /** IANA-Zeitzone, in der die Woche Montag 00:00 beginnt. */
  zeitzone: string;
}

const standSchema = z.object({
  limit: z.coerce.number().nullable(),
  verbraucht: z.coerce.number(),
  bis: z.coerce.date(),
});

/** Liest Limit und Verbrauch der laufenden Woche im Namen der Person, unter Row-Level Security. */
export function kostenlimitAusDatenbank(
  db: Datenbank,
  { zeitzone }: KostenlimitEinstellungen,
): Kostenlimit & { woche: Wochenkosten } {
  const woche: Wochenkosten = async (personId, jetzt) => {
    const zeilen = await alsPerson(db, personId, (tx) =>
      // date_trunc('week', …) rundet auf Montag 00:00. Gerechnet in Ortszeit, damit die Sommerzeit stimmt.
      tx.execute(sql`
        WITH woche AS (
          SELECT
            date_trunc('week', ${jetzt.toISOString()}::timestamptz AT TIME ZONE ${zeitzone}) AT TIME ZONE ${zeitzone} AS beginn,
            (date_trunc('week', ${jetzt.toISOString()}::timestamptz AT TIME ZONE ${zeitzone}) + interval '7 days') AT TIME ZONE ${zeitzone} AS bis
        )
        SELECT
          (SELECT kostenlimit_dollar FROM person WHERE id = ${personId}) AS "limit",
          (SELECT coalesce(sum(kosten_dollar), 0) FROM tokenverbrauch, woche
            WHERE person_id = ${personId} AND modus IN ('turned', 'eigenerSchluessel') AND zeitpunkt >= woche.beginn AND zeitpunkt < woche.bis) AS verbraucht,
          woche.bis AS bis
        FROM woche`),
    );
    const stand = standSchema.parse(zeilen.rows[0]);
    return { limit: stand.limit, verbraucht: stand.verbraucht, bis: stand.bis };
  };
  return {
    woche,
    pruefen: async (personId, jetzt) => {
      const { limit, verbraucht, bis } = await woche(personId, jetzt);
      return limit !== null && verbraucht >= limit ? { erreicht: true, bis } : { erreicht: false };
    },
  };
}
