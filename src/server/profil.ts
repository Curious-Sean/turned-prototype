import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "./db/client";
import { person } from "./db/schema";
import { type Angemeldet } from "./http";
import type { Wochenkosten } from "./gateway";
import type { Profil } from "../shared/schemas";

/**
 * Profil und Motivation, Ticket 38 (04-oberflaeche.md, "Motivation"). Rechnet alles aus den Zeilen der Person, unter
 * Row-Level Security. Tage beginnen um 00:00 in `zeitzone`, derselben wie die Woche des Kostenlimits.
 */
/** Grobe Schätzung ohne Quelle (06-offene-punkte.md): 0,4 kWh pro Million Tokens, die Steigung aus dem Mockup. */
const KWH_PRO_MILLION_TOKENS = 0.4;

export function profilRouten({ db, zeitzone, wochenkosten }: { db: Datenbank; zeitzone: string; wochenkosten: Wochenkosten }) {
  const geschuetzt = new Hono<Angemeldet>();
  geschuetzt.get("/profil", async (c) => {
    const { personId } = c.var;
    // Limit und Verbrauch der Woche rechnet dieselbe Stelle wie die Prüfung vor jedem Auftrag.
    const woche = await wochenkosten(personId, new Date());
    const profil = await alsPerson(db, personId, async (tx): Promise<Profil> => {
      const heute = z
        .object({ heute: z.string() })
        .parse((await tx.execute(sql`SELECT to_char(now() AT TIME ZONE ${zeitzone}, 'YYYY-MM-DD') AS heute`)).rows[0]).heute;
      const tage = await tx.execute(
        sql`SELECT DISTINCT to_char(minute AT TIME ZONE ${zeitzone}, 'YYYY-MM-DD') AS tag FROM aktivitaet WHERE lernen`,
      );
      const gelernt = new Set(z.array(z.object({ tag: z.string() })).parse(tage.rows).map((t) => t.tag));
      // 84 Tage ab dem Montag vor 11 Wochen, wie im Mockup. Minuten zählen nach dem Tag in `zeitzone`.
      const heatmap = await tx.execute(sql`
        WITH tage AS (
          SELECT generate_series(
            date_trunc('week', now() AT TIME ZONE ${zeitzone})::date - 77,
            date_trunc('week', now() AT TIME ZONE ${zeitzone})::date + 6,
            interval '1 day')::date AS tag
        ), minuten AS (
          SELECT (minute AT TIME ZONE ${zeitzone})::date AS tag, count(*)::int AS n FROM aktivitaet GROUP BY 1
        )
        SELECT to_char(tage.tag, 'YYYY-MM-DD') AS tag,
          CASE WHEN tage.tag > (now() AT TIME ZONE ${zeitzone})::date THEN NULL ELSE coalesce(minuten.n, 0) END AS minuten
        FROM tage LEFT JOIN minuten USING (tag) ORDER BY tage.tag`);
      // Ein Versuch zählt am Tag seiner Antwort. Ohne Antwort hat er kein XP.
      const xp = await tx.execute(sql`
        WITH tage AS (
          SELECT generate_series((now() AT TIME ZONE ${zeitzone})::date - 13, (now() AT TIME ZONE ${zeitzone})::date, interval '1 day')::date AS tag
        ), proTag AS (
          SELECT (beantwortet_am AT TIME ZONE ${zeitzone})::date AS tag, sum(xp)::int AS xp
          FROM versuch WHERE xp IS NOT NULL AND beantwortet_am IS NOT NULL GROUP BY 1
        )
        SELECT coalesce(proTag.xp, 0) AS xp FROM tage LEFT JOIN proTag USING (tag) ORDER BY tage.tag`);
      const gesamt = await tx.execute(sql`SELECT coalesce(sum(xp), 0)::int AS xp FROM versuch`);
      const [p] = await tx
        .select({ art: person.lernzeitzielArt, minuten: person.lernzeitzielMinuten, strickstuecke: person.strickstuecke })
        .from(person)
        .where(eq(person.id, personId));
      if (!p) throw new Error("Person nicht gefunden");
      // Beim Ziel pro Tag zählt heute, beim Ziel pro Woche alles seit Montag 00:00.
      const beginn = p.art === "tag" ? sql`date_trunc('day', now() AT TIME ZONE ${zeitzone})` : sql`date_trunc('week', now() AT TIME ZONE ${zeitzone})`;
      const stand = await tx.execute(
        sql`SELECT count(*)::int AS n FROM aktivitaet WHERE minute >= (${beginn}) AT TIME ZONE ${zeitzone}`,
      );
      // Monat ab dem 1. um 00:00 in `zeitzone`. Eingabe-Tokens enthalten die Cache-Tokens schon.
      const monat = await tx.execute(sql`
        SELECT coalesce(sum(kosten_dollar), 0)::float8 AS dollar,
          bool_or(kosten_dollar IS NULL) AS unbekannt,
          coalesce(sum(coalesce(eingabe_tokens, 0) + coalesce(ausgabe_tokens, 0)), 0)::float8 AS tokens
        FROM tokenverbrauch
        WHERE zeitpunkt >= date_trunc('month', now() AT TIME ZONE ${zeitzone}) AT TIME ZONE ${zeitzone}`);
      const m = z.object({ dollar: z.number(), unbekannt: z.boolean().nullable(), tokens: z.number() }).parse(monat.rows[0]);
      return {
        // Ticket 51: Ein Aufruf mit eigenem Schlüssel an ein Modell ohne Preis macht die Summe des Monats unbekannt.
        verbrauch: { dollarMonat: m.unbekannt ? null : m.dollar, kwhMonat: (m.tokens / 1e6) * KWH_PRO_MILLION_TOKENS, limitWoche: woche.limit, restWoche: Math.max(0, woche.limit - woche.verbraucht) },
        ziel: { art: p.art, minuten: p.minuten },
        zielStand: z.object({ n: z.number() }).parse(stand.rows[0]).n,
        streak: streakZaehlen(gelernt, heute),
        strickstuecke: p.strickstuecke,
        xpGesamt: z.object({ xp: z.number() }).parse(gesamt.rows[0]).xp,
        xpTage: z.array(z.object({ xp: z.number() })).parse(xp.rows).map((t) => t.xp),
        heatmap: z.array(z.object({ tag: z.string(), minuten: z.number().nullable() })).parse(heatmap.rows),
      };
    });
    return c.json<Profil>(profil);
  });
  // Ticket 227: Der Pomodoro ist abgelaufen, Turnys Strickstück ist fertig. Die Oberfläche meldet es, der Server zählt.
  geschuetzt.post("/strickstueck", async (c) => {
    const { personId } = c.var;
    await alsPerson(db, personId, (tx) =>
      tx
        .update(person)
        .set({ strickstuecke: sql`${person.strickstuecke} + 1` })
        .where(eq(person.id, personId)),
    );
    return c.body(null, 204);
  });
  return geschuetzt;
}

function isoTag(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Vortag eines Tages im Format JJJJ-MM-TT. */
function vortag(tag: string): string {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return isoTag(d);
}

/** Tage in Folge bis heute. Zählt heute noch nicht, beginnt die Folge gestern, wie im Mockup bis zum Ende des Tages. */
export function streakZaehlen(gelernt: Set<string>, heute: string): number {
  let tag = gelernt.has(heute) ? heute : vortag(heute);
  let n = 0;
  while (gelernt.has(tag)) {
    n++;
    tag = vortag(tag);
  }
  return n;
}
