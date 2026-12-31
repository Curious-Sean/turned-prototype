import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { gluecksradDreh, person, socke, themeKauf } from "./db/schema";
import { type Angemeldet, eingabeLesen } from "./http";
import { nachholenLesen, planHeuteLesen } from "./planung";
import type { Wochenkosten } from "./gateway";
import { THEMES } from "../shared/themes";
import { gluecksradDrehSchema, themeWahlSchema, type Fehler, type GluecksradErgebnis, type LadenStand, type Profil } from "../shared/schemas";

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
        ), socken AS (
          SELECT (fertig_am AT TIME ZONE ${zeitzone})::date AS tag, count(*)::int AS n FROM socke GROUP BY 1
        )
        SELECT to_char(tage.tag, 'YYYY-MM-DD') AS tag,
          CASE WHEN tage.tag > (now() AT TIME ZONE ${zeitzone})::date THEN NULL ELSE coalesce(minuten.n, 0) END AS minuten,
          CASE WHEN tage.tag > (now() AT TIME ZONE ${zeitzone})::date THEN NULL ELSE coalesce(socken.n, 0) END AS socken
        FROM tage LEFT JOIN minuten USING (tag) LEFT JOIN socken USING (tag) ORDER BY tage.tag`);
      const tageZeilen = z.array(z.object({ tag: z.string(), minuten: z.number().nullable(), socken: z.number().nullable() })).parse(heatmap.rows);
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
      const drehs = z.object({ n: z.number() }).parse((await tx.execute(sql`SELECT count(*)::int AS n FROM gluecksrad_dreh WHERE person_id = ${personId}`)).rows[0]).n;
      const [p] = await tx
        .select({ art: person.lernzeitzielArt, minuten: person.lernzeitzielMinuten, zielWahl: person.zielWahl, strickstuecke: person.strickstuecke })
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
      // Ticket 354: Anlässe für Turnys Satz. Was im Papierkorb liegt, blendet die Row-Level Security aus. "Sicher" wie im
      // Kasten "Themen" der Übersicht: ab "ohne Hilfe später".
      const letztes = await tx.execute(sql`
        SELECT thema.name FROM aktivitaet
        JOIN session ON session.id = aktivitaet.session_id
        JOIN thema ON thema.id = session.thema_id
        WHERE aktivitaet.lernen AND aktivitaet.minute >= now() - interval '14 days'
        ORDER BY aktivitaet.minute DESC LIMIT 1`);
      const pruefung = await tx.execute(sql`
        SELECT termin.name, thema.name AS thema, (termin.datum - (now() AT TIME ZONE ${zeitzone})::date)::int AS tage
        FROM termin JOIN thema ON thema.id = termin.thema_id
        WHERE termin.art = 'pruefung'
          AND termin.datum BETWEEN (now() AT TIME ZONE ${zeitzone})::date + 1 AND (now() AT TIME ZONE ${zeitzone})::date + 14
        ORDER BY termin.datum, termin.name LIMIT 1`);
      const sicher = await tx.execute(sql`
        SELECT thema.name AS thema, count(*)::int AS anzahl
        FROM lernziel JOIN thema ON thema.id = lernziel.thema_id
        WHERE lernziel.stand IN ('retained', 'unaided', 'selbst')
        GROUP BY thema.id, thema.name HAVING count(*) >= 3
        ORDER BY anzahl DESC, thema.name LIMIT 1`);
      const kaeufe = await kaeufeLesen(tx, personId);
      return {
        // Ticket 51: Ein Aufruf mit eigenem Schlüssel an ein Modell ohne Preis macht die Summe des Monats unbekannt.
        verbrauch: { dollarMonat: m.unbekannt ? null : m.dollar, kwhMonat: (m.tokens / 1e6) * KWH_PRO_MILLION_TOKENS, dollarWoche: woche.verbraucht, limitWoche: woche.limit, restWoche: woche.limit === null ? null : Math.max(0, woche.limit - woche.verbraucht), bisWoche: woche.bis.toISOString() },
        ziel: { art: p.art, minuten: p.minuten },
        zielWahl: p.zielWahl,
        plan: await planHeuteLesen(tx, personId, heute, zeitzone),
        nachholen: (await nachholenLesen(tx, personId, heute, zeitzone)).length > 0,
        zielStand: z.object({ n: z.number() }).parse(stand.rows[0]).n,
        streak: streakZaehlen(gelernt, heute),
        strickstuecke: p.strickstuecke,
        sockenImBesitz: Math.max(0, p.strickstuecke - drehs - kaeufe.reduce((summe, k) => summe + k.preis, 0)),
        themes: kaeufe.map((k) => k.theme),
        xpGesamt: z.object({ xp: z.number() }).parse(gesamt.rows[0]).xp,
        xpTage: z.array(z.object({ xp: z.number() })).parse(xp.rows).map((t) => t.xp),
        heatmap: tageZeilen.map(({ tag, minuten }) => ({ tag, minuten })),
        sockenTage: tageZeilen.map((t) => t.socken),
        anlaesse: {
          letztesThema: z.array(z.object({ name: z.string() })).parse(letztes.rows)[0]?.name ?? null,
          pruefung: z.array(z.object({ name: z.string(), thema: z.string(), tage: z.number() })).parse(pruefung.rows)[0] ?? null,
          sicherstesThema: z.array(z.object({ thema: z.string(), anzahl: z.number() })).parse(sicher.rows)[0] ?? null,
        },
      };
    });
    return c.json<Profil>(profil);
  });
  // Ticket 227: Der Pomodoro ist abgelaufen, Turnys Socke ist fertig. Die Oberfläche meldet es, der Server zählt.
  // Ticket 307: dazu eine Zeile mit dem Zeitpunkt, für die Socken pro Tag in der Heatmap.
  geschuetzt.post("/strickstueck", async (c) => {
    const { personId } = c.var;
    await alsPerson(db, personId, async (tx) => {
      await tx
        .update(person)
        .set({ strickstuecke: sql`${person.strickstuecke} + 1` })
        .where(eq(person.id, personId));
      await tx.insert(socke).values({ personId });
    });
    return c.body(null, 204);
  });
  // Ticket 385, entschieden am 22.12.2026 vom Gründer: Ein Dreh am Glücksrad kostet eine Socke im Besitz. Der Server
  // wählt das Feld und sperrt dabei die Zeile der Person, damit zwei Drehs zugleich nicht dieselbe Socke ausgeben.
  geschuetzt.post("/gluecksrad", async (c) => {
    const { personId } = c.var;
    const { ansicht, felder } = await eingabeLesen(c, gluecksradDrehSchema);
    const ergebnis = await alsPerson(db, personId, async (tx): Promise<GluecksradErgebnis | null> => {
      const { besitz } = await besitzSperren(tx, personId);
      if (besitz < 1) return null;
      const feld = Math.floor(Math.random() * felder.length);
      await tx.insert(gluecksradDreh).values({ personId, ansicht, ergebnis: felder[feld] ?? "" });
      return { ergebnis: feld, sockenImBesitz: besitz - 1 };
    });
    if (!ergebnis) return c.json<Fehler>({ code: "keine_socke" }, 409);
    return c.json<GluecksradErgebnis>(ergebnis);
  });
  // Ticket 748: ein Theme in Turnys Laden kaufen. Es ist danach eingeschaltet.
  geschuetzt.post("/laden/kauf", async (c) => {
    const { personId } = c.var;
    const { theme } = await eingabeLesen(c, themeWahlSchema);
    const ergebnis = await alsPerson(db, personId, async (tx): Promise<LadenStand | Fehler["code"]> => {
      const { besitz, themes } = await besitzSperren(tx, personId);
      if (theme === "turned" || themes.includes(theme)) return "theme_gehoert_dir";
      const { preis } = THEMES[theme];
      if (besitz < preis) return "zu_wenig_socken";
      await tx.insert(themeKauf).values({ personId, theme, preis });
      await tx.update(person).set({ theme }).where(eq(person.id, personId));
      return { theme, themes: [...themes, theme], sockenImBesitz: besitz - preis };
    });
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.json<LadenStand>(ergebnis);
  });
  geschuetzt.post("/laden/theme", async (c) => {
    const { personId } = c.var;
    const { theme } = await eingabeLesen(c, themeWahlSchema);
    const ergebnis = await alsPerson(db, personId, async (tx): Promise<LadenStand | null> => {
      const { besitz, themes } = await besitzSperren(tx, personId);
      if (theme !== "turned" && !themes.includes(theme)) return null;
      await tx.update(person).set({ theme }).where(eq(person.id, personId));
      return { theme, themes, sockenImBesitz: Math.max(0, besitz) };
    });
    if (!ergebnis) return c.json<Fehler>({ code: "theme_nicht_gekauft" }, 409);
    return c.json<LadenStand>(ergebnis);
  });
  return geschuetzt;
}

function kaeufeLesen(tx: AppDb, personId: string) {
  return tx.select({ theme: themeKauf.theme, preis: themeKauf.preis }).from(themeKauf).where(eq(themeKauf.personId, personId)).orderBy(themeKauf.zeitpunkt);
}

/** Socken im Besitz und gekaufte Themes. Sperrt die Zeile der Person, damit zwei Ausgaben zugleich nicht dieselben Socken nehmen. */
async function besitzSperren(tx: AppDb, personId: string) {
  const [p] = await tx.select({ gestrickt: person.strickstuecke }).from(person).where(eq(person.id, personId)).for("update");
  const drehs = await tx.$count(gluecksradDreh, eq(gluecksradDreh.personId, personId));
  const kaeufe = await kaeufeLesen(tx, personId);
  return { besitz: (p?.gestrickt ?? 0) - drehs - kaeufe.reduce((summe, k) => summe + k.preis, 0), themes: kaeufe.map((k) => k.theme) };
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
