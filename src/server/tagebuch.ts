import { type Context, Hono } from "hono";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { tagebuch } from "./db/schema";
import { abbrechen, type Angemeldet, eingabeLesen } from "./http";
import { loeschenAntwort, mitPapierkorb, tagebuchText } from "./papierkorb";
import { tagDerPerson, type Tagesuhr } from "./tages-todos";
import {
  tagebuchAendernSchema,
  tagebuchArtSchema,
  tagebuchBlattSchema,
  type InhaltEintrag,
  type TagebuchAntworten,
  type TagebuchArt,
  type TagebuchBlatt,
} from "../shared/schemas";

// Tagebuch, Ticket 582 (04-oberflaeche.md, "Tagebuch", entschieden am 27.12.2026 vom Gründer): Rückblick auf einen Tag
// oder eine Woche. Alles läuft mit Code, ohne Modell. Kein anderer Teil des Servers darf diese Texte an ein Modell, an
// die Embeddings oder an Freunde geben (05-transparenz-datenschutz.md).

const ANTWORTEN = {
  stufe: tagebuch.stufe,
  satz: tagebuch.satz,
  prioritaeten: tagebuch.prioritaeten,
  fokus: tagebuch.fokus,
  gelungen: tagebuch.gelungen,
  hindernis: tagebuch.hindernis,
  vorhaben: tagebuch.vorhaben,
};

/** Alle Rückblicke der Person als Einträge unter Inhalte, neueste zuerst. Am selben Tag steht die Woche vor dem Montag. */
export async function tagebuchLesen(tx: AppDb): Promise<InhaltEintrag[]> {
  const zeilen = await tx
    .select({ id: tagebuch.id, art: tagebuch.art, datum: tagebuch.datum, stufe: tagebuch.stufe, satz: tagebuch.satz, text: tagebuchText })
    .from(tagebuch)
    .orderBy(desc(tagebuch.datum), desc(tagebuch.art));
  return zeilen.map(({ id, text, ...eintrag }) => ({ id, titel: "", text, ort: "", themaId: null, sessionId: null, tagebuch: eintrag }));
}

/** Der Montag der Woche von `datum`. */
function montagVon(datum: string): string {
  const d = new Date(`${datum}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * Der Überblick über die Tage ab `von`, sieben bei der Woche, sonst einer, in `zeitzone`. Minuten zählen wie in der
 * Heatmap. Gefestigt zählt ein Lernziel an dem Tag, an dem es den späten Beleg bekam (gefestigt.ts), sofern es noch
 * gefestigt ist.
 */
async function ueberblickLesen(tx: AppDb, von: string, tage: number, zeitzone: string): Promise<TagebuchBlatt["ueberblick"]> {
  const beginn = sql`(${von}::date)::timestamp AT TIME ZONE ${zeitzone}`;
  const ende = sql`(${von}::date + ${tage}::int)::timestamp AT TIME ZONE ${zeitzone}`;
  const { rows } = await tx.execute(sql`
    WITH beleg AS (
      SELECT versuch.lernziel_id, versuch.beantwortet_am AS am, versuch.stand_danach AS stand
      FROM versuch JOIN lernziel ON lernziel.id = versuch.lernziel_id
      WHERE lernziel.stand = 'retained' AND versuch.ergebnis = 'richtig' AND versuch.stand_danach IN ('unaided', 'unaided_now')
        AND versuch.format <> 'multiple_choice' AND versuch.art <> 'karteikarte' AND versuch.beantwortet_am IS NOT NULL
    ), erster AS (
      SELECT lernziel_id, min(am) AS am FROM beleg WHERE stand = 'unaided' GROUP BY 1
    ), gefestigt AS (
      SELECT beleg.lernziel_id, min(beleg.am) AS am FROM beleg JOIN erster USING (lernziel_id)
      WHERE beleg.am >= erster.am + interval '24 hours' GROUP BY 1
    )
    SELECT
      (SELECT count(*)::int FROM aktivitaet WHERE minute >= ${beginn} AND minute < ${ende}) AS minuten,
      (SELECT count(DISTINCT session_id)::int FROM aktivitaet WHERE minute >= ${beginn} AND minute < ${ende}) AS sessions,
      (SELECT count(*)::int FROM versuch WHERE art = 'karteikarte' AND beantwortet_am >= ${beginn} AND beantwortet_am < ${ende}) AS karten,
      (SELECT count(*)::int FROM gefestigt WHERE am >= ${beginn} AND am < ${ende}) AS gefestigt`);
  return tagebuchBlattSchema.shape.ueberblick.parse(rows[0]);
}

async function blattLesen(tx: AppDb, art: TagebuchArt, datum: string, zeitzone: string): Promise<TagebuchBlatt> {
  const [eintrag] = await tx
    .select({ id: tagebuch.id, ...ANTWORTEN })
    .from(tagebuch)
    .where(and(eq(tagebuch.art, art), eq(tagebuch.datum, datum)));
  const [letzteWoche] = await tx
    .select({ vorhaben: tagebuch.vorhaben })
    .from(tagebuch)
    .where(and(eq(tagebuch.art, "woche"), lt(tagebuch.datum, montagVon(datum))))
    .orderBy(desc(tagebuch.datum))
    .limit(1);
  const blatt: TagebuchBlatt = {
    eintrag: eintrag ?? null,
    prioritaeten: letzteWoche?.vorhaben ?? "",
    ueberblick: await ueberblickLesen(tx, datum, art === "woche" ? 7 : 1, zeitzone),
    themen: [],
    tage: [],
  };
  if (art === "tag") return blatt;
  // Minuten ohne Session oder ohne Thema stehen zusammen in einer Zeile ohne Namen, zuletzt.
  const themen = await tx.execute(sql`
    SELECT thema.name, count(*)::int AS minuten
    FROM aktivitaet LEFT JOIN session ON session.id = aktivitaet.session_id LEFT JOIN thema ON thema.id = session.thema_id
    WHERE minute >= (${datum}::date)::timestamp AT TIME ZONE ${zeitzone} AND minute < (${datum}::date + 7)::timestamp AT TIME ZONE ${zeitzone}
    GROUP BY thema.id, thema.name ORDER BY thema.name IS NULL, minuten DESC, thema.name`);
  const tage = await tx.execute(sql`
    SELECT to_char(tag, 'YYYY-MM-DD') AS datum, tagebuch.stufe
    FROM generate_series(${datum}::date, ${datum}::date + 6, interval '1 day') AS tag
    LEFT JOIN tagebuch ON tagebuch.art = 'tag' AND tagebuch.datum = tag::date ORDER BY tag`);
  return { ...blatt, themen: tagebuchBlattSchema.shape.themen.parse(themen.rows), tage: tagebuchBlattSchema.shape.tage.parse(tage.rows) };
}

function istLeer(a: TagebuchAntworten): boolean {
  return a.stufe === null && [a.satz, a.prioritaeten, a.fokus, a.gelungen, a.hindernis, a.vorhaben].every((x) => x.trim() === "");
}

export function tagebuchRouten({ db, zeitzone, jetzt }: Tagesuhr & { db: Datenbank }) {
  const routen = new Hono<Angemeldet>();

  /** Tag oder Woche aus dem Pfad. Eine Woche nennt ihren Montag. */
  const blattPflicht = (c: Context) => {
    const pfad = z.object({ art: tagebuchArtSchema, datum: z.iso.date() }).safeParse(c.req.param());
    if (!pfad.success) return abbrechen("nicht_gefunden", 404);
    const { art, datum } = pfad.data;
    if (art === "woche" && montagVon(datum) !== datum) return abbrechen("nicht_gefunden", 404);
    return { art, datum };
  };

  routen.get("/tagebuch/:art/:datum", async (c) => {
    const { art, datum } = blattPflicht(c);
    return c.json<TagebuchBlatt>(await alsPerson(db, c.var.personId, (tx) => blattLesen(tx, art, datum, zeitzone)));
  });

  // Die Antworten speichern sich selbst, jede Anfrage nennt nur die geänderten.
  routen.patch("/tagebuch/:art/:datum", async (c) => {
    const { art, datum } = blattPflicht(c);
    const antworten = await eingabeLesen(c, tagebuchAendernSchema);
    // Ein Rückblick geht nicht voraus. Ein Tag Spielraum, weil bei der Person schon morgen sein kann.
    if (datum > tagDerPerson(new Date(jetzt().getTime() + 86_400_000), zeitzone, "00:00")) return abbrechen("ungueltige_eingabe", 400);
    if (Object.keys(antworten).length === 0) return abbrechen("ungueltige_eingabe", 400);
    const { personId } = c.var;
    await alsPerson(db, personId, async (tx) => {
      const [zeile] = await tx
        .insert(tagebuch)
        .values({ personId, art, datum, ...antworten })
        .onConflictDoUpdate({
          target: [tagebuch.personId, tagebuch.art, tagebuch.datum],
          targetWhere: sql`geloescht_am IS NULL`,
          set: antworten,
        })
        .returning({ id: tagebuch.id, ...ANTWORTEN });
      if (!zeile) throw new Error("Tagebucheintrag nicht gespeichert");
      if (!istLeer(zeile)) return;
      // Wer alles leert, hat keinen Eintrag mehr. Im Papierkorb läge nur ein leerer, darum gleich endgültig.
      await mitPapierkorb(tx, async () => {
        await tx.update(tagebuch).set({ geloeschtAm: sql`now()` }).where(eq(tagebuch.id, zeile.id));
        await tx.delete(tagebuch).where(eq(tagebuch.id, zeile.id));
      });
    });
    return c.body(null, 204);
  });

  routen.delete("/tagebuch/:id", (c) => loeschenAntwort(c, db, "tagebuch"));

  return routen;
}
