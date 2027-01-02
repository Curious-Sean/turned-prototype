import { Hono } from "hono";
import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bildbeschreibung, dokument, seite, thema } from "./db/schema";
import { abschnittText, type Auftraggeber, type Bedeutung } from "./bedeutung";
import { SUCHTREFFER_HOECHSTENS } from "./gateway/werkzeuge";
import { imSelbenThema } from "./dokumente/besitz";
import type { Angemeldet } from "./http";
import type { Bedeutungsstand, Fehler, Suchergebnis, Suchtreffer } from "../shared/schemas";
import { anfrageZerlegen, genauMuster, ohneAnfuehrungszeichen, suchwoerter } from "../shared/freitext";

// Suche im Material auf dem Server, Ticket 14 (01-architektur.md, "Material und Suche", ADR 0004, Ergänzung vom
// 09.12.2026). Zwei Ranglisten in Postgres, verbunden wie bei qmd mit Reciprocal Rank Fusion:
// - BM25 über die Wortstämme der deutschen Volltextsuche. Seltene Wörter zählen mehr, "Herzens" findet "Herz".
// - Teilwörter über pg_trgm: "insuffizienz" findet "Herzinsuffizienz".
// - Embeddings von Cohere, Ticket 30: "Herzschwäche" findet "Herzinsuffizienz". Fällt Cohere aus, fehlt nur diese Liste.
// Danach ordnet der Reranker von Cohere die besten Treffer neu (ADR 0004, Ergänzung vom 11.12.2026). Fällt er aus,
// bleibt die Reihenfolge der Verbindung. Es gibt keinen Wissensgraphen.
// Die Person sucht in der Seitenleiste und im Viewer, Turny über das Werkzeug "suche" (schritt.ts). Beide sehen nur
// Material der Person: Jede Abfrage läuft unter Row-Level Security als sie.

/** Höchstens so viele Treffer pro Suche, für die Person wie für Turny. Startwert ohne Evidenz. */
export const TREFFER_HOECHSTENS = SUCHTREFFER_HOECHSTENS;

/** So viele Seiten nimmt jede Rangliste in die Verbindung mit. */
const KANDIDATEN = 50;

/** BM25-Parameter, die üblichen Startwerte. `k1`: wie schnell wiederholte Wörter sättigen. `b`: Gewicht der Seitenlänge. */
const K1 = 1.2;
const B = 0.75;

/** So viele der besten Seiten liest der Reranker. Startwert ohne Evidenz. Cohere zählt bis 100 Dokumente als eine Suche. */
const NEU_ORDNEN = 30;

/** Reciprocal Rank Fusion: Wert eines Rangs r ist 1 / (RRF_K + r). 60 wie im Aufsatz von Cormack und anderen, 2009. */
const RRF_K = 60;

/** Kürzere Wörter der Anfrage sucht nur BM25, als Teilwort träfen sie zu viel. */
const TEILWORT_MINDESTENS = 3;

/** Zeichen Text vor und nach dem Treffer im Ausschnitt. */
const UMFELD_VOR = 60;
const UMFELD_NACH = 80;

/** Worin gesucht wird: in diesen Dokumenten der Person oder, ohne Angabe, in allen ihren Dokumenten. */
export interface Suchbereich {
  dokumentIds?: string[];
  /**
   * Ticket 323: Wortfolgen, die auf jeder gefundenen Seite genau so stehen müssen, Zeichen für Zeichen mit Gross- und
   * Kleinschreibung und Leerzeichen (`genauMuster`, Ticket 363). Die Person schreibt sie in Anführungszeichen. Turnys Werkzeug setzt keine.
   */
  genau?: string[];
}

/** Eine Seite in einer Rangliste. */
type Rang = {
  dokument_id: string;
  nr: number;
};

/** Maskiert % _ und \ für LIKE. */
function likeMaskiert(wort: string): string {
  return wort.replace(/[\\%_]/g, (z) => `\\${z}`);
}

/** Wörter als Postgres-Array aus Text, etwa für `::text[]`. */
function textListe(werte: string[]): string {
  return `{${werte.map((w) => `"${w.replace(/["\\]/g, (z) => `\\${z}`)}"`).join(",")}}`;
}

/** Bedingung auf `s.dokument_id` oder `spalte` für den Suchbereich, nur eingelesene Dokumente in `d`. */
function bereichBedingung(bereich: Suchbereich, spalte = sql`s.dokument_id`) {
  const ids = bereich.dokumentIds;
  const imBereich = ids === undefined ? sql`TRUE` : sql`${spalte} = ANY(${`{${ids.join(",")}}`}::uuid[])`;
  return sql`${imBereich} AND d.status = 'bereit'`;
}

/** Ticket 323: Bedingung, dass `text` jede Wortfolge des Suchbereichs enthält. Ohne Wortfolge TRUE. */
function genauBedingung(bereich: Suchbereich, text: SQL) {
  const genau = bereich.genau ?? [];
  if (genau.length === 0) return sql`TRUE`;
  return sql.join(
    // Ticket 363: wie `genauMuster` Zeichen für Zeichen, mit Gross- und Kleinschreibung.
    genau.map((p) => sql`strpos(${text}, ${p}) > 0`),
    sql` AND `,
  );
}

/** Eine feste Zahl im SQL. Als Parameter hielte Postgres 0.75 für eine ganze Zahl. */
function zahl(wert: number) {
  return sql.raw(`${String(wert)}::float8`);
}

/** Rangliste nach BM25 über die Wortstämme der deutschen Volltextsuche. */
async function nachBm25(tx: AppDb, anfrage: string, bereich: Suchbereich): Promise<Rang[]> {
  const ergebnis = await tx.execute<Rang>(sql`
    WITH seiten AS (
      SELECT s.dokument_id, s.nr, to_tsvector('german', s.text) AS v
      FROM seite s JOIN dokument d ON d.id = s.dokument_id
      WHERE ${bereichBedingung(bereich)} AND ${genauBedingung(bereich, sql`s.text`)}
    ),
    laengen AS (
      SELECT dokument_id, nr, (SELECT coalesce(sum(cardinality(u.positions)), 0) FROM unnest(v) u)::float8 AS laenge
      FROM seiten
    ),
    gesamt AS (SELECT count(*)::float8 AS n, greatest(avg(laenge), 1)::float8 AS mittel FROM laengen),
    begriffe AS (SELECT DISTINCT b.lexeme FROM unnest(to_tsvector('german', ${anfrage})) b),
    vorkommen AS (
      SELECT s.dokument_id, s.nr, u.lexeme, cardinality(u.positions)::float8 AS tf
      FROM seiten s, unnest(s.v) u
      WHERE u.lexeme IN (SELECT lexeme FROM begriffe)
    ),
    haeufigkeit AS (SELECT lexeme, count(*)::float8 AS df FROM vorkommen GROUP BY lexeme)
    SELECT v.dokument_id, v.nr
    FROM vorkommen v
    JOIN haeufigkeit h USING (lexeme)
    JOIN laengen l USING (dokument_id, nr)
    CROSS JOIN gesamt g
    GROUP BY v.dokument_id, v.nr
    ORDER BY sum(
      ln(1 + (g.n - h.df + 0.5) / (h.df + 0.5))
      * v.tf * ${zahl(K1 + 1)} / (v.tf + ${zahl(K1)} * (1 - ${zahl(B)} + ${zahl(B)} * l.laenge / g.mittel))
    ) DESC, v.dokument_id, v.nr
    LIMIT ${KANDIDATEN}
  `);
  return ergebnis.rows;
}

/**
 * Rangliste nach Teilwörtern: Seiten, in deren Text ein Wort der Anfrage irgendwo steht, auch mitten in einem Wort.
 * Zuerst Seiten mit mehr verschiedenen Wörtern der Anfrage, dann mit mehr Vorkommen. Der Index aus pg_trgm
 * (Migration 0031) findet die Seiten, ohne jede zu lesen. Ticket 323: ohne Füllwörter wie "die" oder "will"
 * (`suchwoerter`), sonst träfe ein ganzer Satz jede Seite.
 */
async function nachTeilwoertern(tx: AppDb, anfrage: string, bereich: Suchbereich): Promise<Rang[]> {
  const teile = suchwoerter(anfrage).filter((w) => w.length >= TEILWORT_MINDESTENS);
  if (teile.length === 0) return [];
  const muster = `{${teile.map((w) => `"${`%${likeMaskiert(w)}%`.replace(/["\\]/g, (z) => `\\${z}`)}"`).join(",")}}`;
  const roh = textListe(teile);
  const ergebnis = await tx.execute<Rang>(sql`
    SELECT s.dokument_id, s.nr
    FROM seite s JOIN dokument d ON d.id = s.dokument_id
    WHERE ${bereichBedingung(bereich)} AND ${genauBedingung(bereich, sql`s.text`)} AND lower(s.text) LIKE ANY (${muster}::text[])
    ORDER BY
      (SELECT count(*) FROM unnest(${roh}::text[]) w WHERE strpos(lower(s.text), w) > 0) DESC,
      (SELECT sum((length(lower(s.text)) - length(replace(lower(s.text), w, ''))) / length(w))
         FROM unnest(${roh}::text[]) w) DESC,
      s.dokument_id, s.nr
    LIMIT ${KANDIDATEN}
  `);
  return ergebnis.rows;
}

/**
 * Rangliste nach Bedeutung: Abschnitte, deren Embedding dem der Anfrage am ähnlichsten ist. Beide haben Länge 1, das
 * Skalarprodukt ist also die Kosinus-Ähnlichkeit. Gerechnet in SQL über real[], ohne pgvector (siehe Tabelle
 * `abschnitt`). Fällt Cohere aus, null: Die Suche sucht dann nur nach Wortlaut.
 */
async function nachBedeutung(tx: AppDb, anfrage: string, bereich: Suchbereich, { bedeutung, wer }: NachSinn): Promise<Rang[] | null> {
  let vektor: number[] | undefined;
  try {
    [vektor] = await bedeutung.einbetten([anfrage], "anfrage", wer);
  } catch (fehler) {
    console.error("Suche ohne Embeddings:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
  if (!vektor) return null;
  const ergebnis = await tx.execute<Rang>(sql`
    SELECT s.dokument_id, s.nr
    FROM abschnitt s JOIN dokument d ON d.id = s.dokument_id
    WHERE ${bereichBedingung(bereich)} AND s.embedding IS NOT NULL AND ${genauAufSeite(bereich)}
    GROUP BY s.dokument_id, s.nr
    ORDER BY max((SELECT sum(x * y) FROM unnest(s.embedding, ${`{${vektor.join(",")}}`}::real[]) AS t(x, y))) DESC,
      s.dokument_id, s.nr
    LIMIT ${KANDIDATEN}
  `);
  return ergebnis.rows;
}

/** Ticket 323: Bedingung für einen Abschnitt `s`, dass seine Seite jede Wortfolge des Suchbereichs enthält. */
function genauAufSeite(bereich: Suchbereich) {
  if (!bereich.genau?.length) return sql`TRUE`;
  return sql`EXISTS (SELECT 1 FROM seite p WHERE p.dokument_id = s.dokument_id AND p.nr = s.nr AND ${genauBedingung(bereich, sql`p.text`)})`;
}

/** Verbindet Ranglisten nach Reciprocal Rank Fusion. Bei gleichem Wert zählt die Reihenfolge der ersten Liste. */
function verbinden(listen: Rang[][]): Rang[] {
  const werte = new Map<string, { rang: Rang; wert: number; erste: number }>();
  listen.forEach((liste, l) => {
    liste.forEach((r, i) => {
      const schluessel = `${r.dokument_id}:${String(r.nr)}`;
      const bisher = werte.get(schluessel) ?? { rang: r, wert: 0, erste: l * KANDIDATEN + i };
      bisher.wert += 1 / (RRF_K + i + 1);
      werte.set(schluessel, bisher);
    });
  });
  return [...werte.values()].sort((a, b) => b.wert - a.wert || a.erste - b.erste).map((w) => w.rang);
}

/** Klein, ohne Umlaute und ß, wie der deutsche Wortstamm der Volltextsuche es schreibt. Nur zum Vergleichen. */
function vergleichbar(wort: string): string {
  return wort
    .toLowerCase()
    .replace(/[äöü]/g, (z) => ({ ä: "a", ö: "o", ü: "u" })[z] ?? z)
    .replace(/ß/g, "ss");
}

/**
 * Der Zeichenbereich des ersten Worts im Seitentext, das ein Wort der Anfrage enthält oder mit einem ihrer Wortstämme
 * beginnt. Ohne solches Wort der Anfang der Seite.
 */
function bereichFinden(text: string, anfrageWoerter: string[], staemme: string[]): { von: number; bis: number } {
  const teile = anfrageWoerter.map(vergleichbar);
  const anfaenge = staemme.map(vergleichbar);
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu)) {
    const w = vergleichbar(m[0]);
    if (teile.some((t) => w.includes(t)) || anfaenge.some((a) => w.startsWith(a))) {
      return { von: m.index, bis: m.index + m[0].length };
    }
  }
  const erstes = /\S+/.exec(text);
  return erstes ? { von: erstes.index, bis: erstes.index + erstes[0].length } : { von: 0, bis: 0 };
}

/** Text um den Treffer, Leerraum zu einem Leerzeichen, an Wortgrenzen gekürzt. */
function ausschnitt(text: string, von: number, bis: number): Suchtreffer["ausschnitt"] {
  const zusammen = (s: string) => s.replace(/\s+/g, " ");
  let anfang = Math.max(0, von - UMFELD_VOR);
  if (anfang > 0) anfang = text.indexOf(" ", anfang) + 1 || anfang;
  let ende = Math.min(text.length, bis + UMFELD_NACH);
  if (ende < text.length) ende = Math.max(bis, text.lastIndexOf(" ", ende));
  return {
    vor: (anfang > 0 ? "… " : "") + zusammen(text.slice(anfang, von)).trimStart(),
    treffer: text.slice(von, bis),
    nach: zusammen(text.slice(bis, ende)).trimEnd() + (ende < text.length ? " …" : ""),
  };
}

/** Embeddings und Reranker für die Suche, mit der Person, deren Kostenlimit die Aufrufe zählen (Ticket 158). */
export interface NachSinn {
  bedeutung: Bedeutung;
  wer: Auftraggeber;
}

/**
 * Sucht im Material der Person, bester Treffer zuerst, höchstens `TREFFER_HOECHSTENS`. Läuft in ihrer Transaktion.
 * Mit `sinn` auch nach Bedeutung, und der Reranker ordnet die besten neu. Ohne nur nach Wortlaut.
 */
export async function suchen(
  tx: AppDb,
  anfrage: string,
  bereich: Suchbereich = {},
  sinn: NachSinn | null = null,
): Promise<Suchtreffer[]> {
  if (bereich.dokumentIds?.length === 0) return [];
  // Ticket 261: Ohne eingerichteten Cohere-Schlüssel nur nach Wortlaut, ohne Fehler im Log.
  if (sinn && !(await sinn.bedeutung.eingerichtet(sinn.wer.personId))) sinn = null;
  const ranglisten = [await nachBm25(tx, anfrage, bereich), await nachTeilwoertern(tx, anfrage, bereich)];
  const nachSinn = sinn ? await nachBedeutung(tx, anfrage, bereich, sinn) : null;
  if (nachSinn) ranglisten.push(nachSinn);
  let beste = verbinden(ranglisten).slice(0, sinn ? NEU_ORDNEN : TREFFER_HOECHSTENS);
  if (beste.length === 0) return [];
  const staemme = (
    await tx.execute<{ lexeme: string }>(sql`SELECT b.lexeme FROM unnest(to_tsvector('german', ${anfrage})) b`)
  ).rows.map((r) => r.lexeme);
  const seiten = await tx
    .select({
      dokumentId: seite.dokumentId,
      nr: seite.nr,
      text: seite.text,
      dateiname: dokument.dateiname,
      art: dokument.art,
      themaId: dokument.themaId,
      sessionId: dokument.sessionId,
      ordnerId: dokument.ordnerId,
      seitenzahl: dokument.seitenzahl,
      themaName: thema.name,
      beschreibung: bildbeschreibung.text,
    })
    .from(seite)
    .innerJoin(dokument, eq(dokument.id, seite.dokumentId))
    .leftJoin(bildbeschreibung, and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)))
    .leftJoin(thema, eq(thema.id, dokument.themaId))
    .where(
      inArray(
        seite.dokumentId,
        beste.map((r) => r.dokument_id),
      ),
    );
  const seiteVon = (r: Rang) => seiten.find((x) => x.dokumentId === r.dokument_id && x.nr === r.nr);
  if (sinn) beste = await neuOrdnen(anfrage, beste, seiteVon, sinn);
  const anfrageWoerter = suchwoerter(anfrage);
  return beste.slice(0, TREFFER_HOECHSTENS).flatMap((r) => {
    const s = seiteVon(r);
    if (!s) return [];
    const genau = (bereich.genau ?? []).map((p) => genauMuster(p).exec(s.text)).find((m) => m !== null);
    const { von, bis } = genau ? { von: genau.index, bis: genau.index + genau[0].length } : bereichFinden(s.text, anfrageWoerter, staemme);
    return [
      {
        dokumentId: s.dokumentId,
        dateiname: s.dateiname,
        art: s.art,
        themaId: s.themaId,
        themaName: s.themaName,
        nichtZugeordnet: s.themaId === null && s.sessionId === null && s.ordnerId === null,
        fundort: "inhalt" as const,
        seitenzahl: s.seitenzahl,
        seite: s.nr,
        von,
        bis,
        ausschnitt: ausschnitt(s.text, von, bis),
      },
    ];
  });
}

/** Höchstens so viele Treffer nach Dateiname, damit sie die Treffer im Text nicht verdrängen. Startwert ohne Evidenz. */
export const NAMENSTREFFER_HOECHSTENS = 5;

/**
 * Eingelesene Dokumente der Person, in deren Dateinamen jedes Wort der Anfrage steht, ohne Rücksicht auf Gross- und
 * Kleinschreibung, zuletzt hochgeladene zuerst (Ticket 82). Wie im Mockup findet die Suche der Seitenleiste Quellen nach
 * Name. Nur die Seitenleiste sucht so, Turnys Werkzeug "Suche" nicht. Ein Treffer zeigt auf die erste Seite, ohne Stelle.
 * Mit `bereich` nur in diesen Dokumenten (Ticket 207).
 */
export async function nachNamenSuchen(tx: AppDb, anfrage: string, bereich: Suchbereich = {}): Promise<Suchtreffer[]> {
  // Ticket 323: Füllwörter eines Satzes zählen nicht, Wortfolgen in Anführungszeichen müssen genau so im Namen stehen.
  const teile = suchwoerter(anfrage);
  if ((teile.length === 0 && !bereich.genau?.length) || bereich.dokumentIds?.length === 0) return [];
  const roh = textListe(teile);
  const dokumente = await tx
    .select({
      id: dokument.id,
      dateiname: dokument.dateiname,
      art: dokument.art,
      themaId: dokument.themaId,
      sessionId: dokument.sessionId,
      ordnerId: dokument.ordnerId,
      seitenzahl: dokument.seitenzahl,
      ersteSeite: dokument.ersteSeite,
      themaName: thema.name,
    })
    .from(dokument)
    .leftJoin(thema, eq(thema.id, dokument.themaId))
    .where(
      and(
        eq(dokument.status, "bereit"),
        bereich.dokumentIds === undefined ? undefined : inArray(dokument.id, bereich.dokumentIds),
        sql`NOT EXISTS (SELECT 1 FROM unnest(${roh}::text[]) w WHERE strpos(lower(${dokument.dateiname}), w) = 0)`,
        genauBedingung(bereich, sql`${dokument.dateiname}`),
      ),
    )
    .orderBy(desc(dokument.hochgeladenAm), dokument.id)
    .limit(NAMENSTREFFER_HOECHSTENS);
  return dokumente.map((d) => ({
    dokumentId: d.id,
    dateiname: d.dateiname,
    art: d.art,
    themaId: d.themaId,
    themaName: d.themaName,
    nichtZugeordnet: d.themaId === null && d.sessionId === null && d.ordnerId === null,
    fundort: "name",
    seitenzahl: d.seitenzahl,
    // Bei einem Seitenbereich die erste hochgeladene Seite im Original (Ticket 66).
    seite: d.ersteSeite,
    von: 0,
    bis: 0,
    ausschnitt: { vor: "", treffer: "", nach: "" },
  }));
}

/** Ordnet die Seiten mit dem Reranker neu. Fällt er aus, bleibt ihre Reihenfolge. */
async function neuOrdnen(
  anfrage: string,
  beste: Rang[],
  seiteVon: (r: Rang) => { text: string; beschreibung: string | null } | undefined,
  { bedeutung, wer }: NachSinn,
): Promise<Rang[]> {
  const texte = beste.map((r) => {
    const s = seiteVon(r);
    return s ? abschnittText(s.text, s.beschreibung) : "";
  });
  try {
    const reihenfolge = await bedeutung.neuOrdnen(anfrage, texte, wer);
    return reihenfolge.flatMap((i) => (beste[i] ? [beste[i]] : []));
  } catch (fehler) {
    console.error("Suche ohne Reranker:", fehler instanceof Error ? fehler.message : fehler);
    return beste;
  }
}

/**
 * Stand der Suche nach Bedeutung im Suchbereich: "wird_vorbereitet", solange ein eingelesenes Dokument dort noch keine
 * Abschnitte hat. Ohne `bedeutung` "aus". Es zählt der Cohere-Schlüssel der Person (Ticket 332).
 */
export async function bedeutungsstand(tx: AppDb, bereich: Suchbereich, bedeutung: Bedeutung | null, personId: string): Promise<Bedeutungsstand> {
  if (bedeutung === null || !(await bedeutung.eingerichtet(personId))) return "aus";
  if (bereich.dokumentIds?.length === 0) return "bereit";
  const ergebnis = await tx.execute<{ offen: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM dokument d
      WHERE ${bereichBedingung(bereich, sql`d.id`)}
        AND NOT EXISTS (SELECT 1 FROM abschnitt a WHERE a.dokument_id = d.id)
    ) AS offen
  `);
  return ergebnis.rows[0]?.offen ? "wird_vorbereitet" : "bereit";
}

const anfrageSchema = z.object({
  q: z.string().trim().min(1).max(500),
  /**
   * Sucht in allen Dokumenten des Themas dieses Dokuments. Ohne Thema siehe unten. Die Oberfläche nutzt es zurzeit
   * nicht: Der Reiter "Alle Dokumente" im Viewer sucht wie die Seitenleiste in allen Dokumenten (Ticket 124).
   */
  dokumentId: z.uuid().optional(),
  /** Ticket 207: nur Dokumente unter "Nicht zugeordnet", ohne Thema, Session und Ordner. Der Filter der Seitenleiste. */
  filter: z.literal("nicht_zugeordnet").optional(),
});

/**
 * GET /api/suche?q=…: Suche in allen Dokumenten der Person, für die Seitenleiste, nach Dateiname und im Text. Mit `dokumentId` in allen Dokumenten
 * des Themas dieses Dokuments. Ein fremdes oder unbekanntes Dokument gibt 404. Mit `filter=nicht_zugeordnet` nur in den
 * Dokumenten unter "Nicht zugeordnet" (Ticket 207).
 */
export function sucheRouten(db: Datenbank, bedeutung: Bedeutung | null = null) {
  const routen = new Hono<Angemeldet>();
  routen.get("/suche", async (c) => {
    const eingabe = anfrageSchema.safeParse(c.req.query());
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { dokumentId, filter } = eingabe.data;
    // Ticket 323: Wortfolgen in Anführungszeichen filtern, die Ranglisten bekommen die Anfrage ohne die Zeichen.
    const zerlegt = anfrageZerlegen(eingabe.data.q);
    const q = ohneAnfuehrungszeichen(zerlegt);
    const genau = zerlegt.genau;
    if (q === "") return c.json<Suchergebnis>({ treffer: [], bedeutung: "bereit" });
    const ergebnis = await alsPerson(db, c.var.personId, async (tx): Promise<Suchergebnis | null> => {
      const mitStand = async (ohneGenau: Suchbereich): Promise<Suchergebnis> => {
        const bereich = { ...ohneGenau, genau };
        return {
          treffer: await suchen(tx, q, bereich, bedeutung && { bedeutung, wer: { personId: c.var.personId, sessionId: null } }),
          bedeutung: await bedeutungsstand(tx, bereich, bedeutung, c.var.personId),
        };
      };
      if (filter === "nicht_zugeordnet") {
        const lose = await tx
          .select({ id: dokument.id })
          .from(dokument)
          .where(and(isNull(dokument.themaId), isNull(dokument.sessionId), isNull(dokument.ordnerId)));
        const bereich = { dokumentIds: lose.map((x) => x.id) };
        const imText = await mitStand(bereich);
        return { ...imText, treffer: [...(await nachNamenSuchen(tx, zerlegt.frei, { ...bereich, genau })), ...imText.treffer] };
      }
      if (dokumentId === undefined) {
        // Die Seitenleiste findet Dokumente auch nach Dateiname, diese Treffer zuerst (Ticket 82).
        const imText = await mitStand({});
        return { ...imText, treffer: [...(await nachNamenSuchen(tx, zerlegt.frei, { genau })), ...imText.treffer] };
      }
      const [d] = await tx
        .select({ themaId: dokument.themaId, sessionId: dokument.sessionId })
        .from(dokument)
        .where(eq(dokument.id, dokumentId));
      if (!d) return null;
      // Ohne Thema gehört das Dokument einer Session oder liegt unter "Nicht zugeordnet". Dann sucht der Viewer in den
      // Dokumenten dieser Session oder nur in diesem Dokument.
      const nachbarn =
        d.themaId !== null
          ? await tx.select({ id: dokument.id }).from(dokument).where(imSelbenThema(tx, dokumentId))
          : d.sessionId !== null
            ? await tx.select({ id: dokument.id }).from(dokument).where(eq(dokument.sessionId, d.sessionId))
            : [{ id: dokumentId }];
      return mitStand({ dokumentIds: nachbarn.map((x) => x.id) });
    });
    if (!ergebnis) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Suchergebnis>(ergebnis);
  });
  return routen;
}
