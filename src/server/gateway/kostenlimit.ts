import { sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";

// Kostenlimit pro Woche, siehe 01-architektur.md, "Modell-Gateway".
//
// Annahmen aus Ticket 05, die Spezifikation lässt sie offen:
// - Die Woche beginnt Montag 00:00 in der Zeitzone der Konfiguration (KOSTENLIMIT_ZEITZONE, Startwert Europe/Zurich).
// - Ticket 51: Es zählen nur Aufrufe im Modus "turned". Mit eigenem Schlüssel zahlt die Person selbst.
// - Geprüft wird vor jedem Auftrag: Ist der Verbrauch der laufenden Woche mindestens so hoch wie das Limit, geht
//   kein Aufruf an den Anbieter. Ein einzelner Auftrag darf das Limit überschreiten, weil seine Kosten erst nach
//   der Antwort feststehen.

/** Stand des Kostenlimits einer Person. `bis`: Beginn der nächsten Woche, ab dann zählt der Verbrauch neu. */
export type Kostenstand = { erreicht: false } | { erreicht: true; bis: Date };

export interface Kostenlimit {
  /** Ob die Person ihr Limit der Woche erreicht hat, die `jetzt` enthält. */
  pruefen: (personId: string, jetzt: Date) => Promise<Kostenstand>;
}

/** Limit und Verbrauch der Woche, die `jetzt` enthält, in Dollar. Für den Rest im Profil (Ticket 38). */
export type Wochenkosten = (personId: string, jetzt: Date) => Promise<{ limit: number; verbraucht: number; bis: Date }>;

export interface KostenlimitEinstellungen {
  /** Limit in Dollar pro Woche für jede Person ohne eigenes Limit. */
  startwert: number;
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
  { startwert, zeitzone }: KostenlimitEinstellungen,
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
            WHERE person_id = ${personId} AND modus = 'turned' AND zeitpunkt >= woche.beginn AND zeitpunkt < woche.bis) AS verbraucht,
          woche.bis AS bis
        FROM woche`),
    );
    const stand = standSchema.parse(zeilen.rows[0]);
    return { limit: stand.limit ?? startwert, verbraucht: stand.verbraucht, bis: stand.bis };
  };
  return {
    woche,
    pruefen: async (personId, jetzt) => {
      const { limit, verbraucht, bis } = await woche(personId, jetzt);
      return verbraucht >= limit ? { erreicht: true, bis } : { erreicht: false };
    },
  };
}
