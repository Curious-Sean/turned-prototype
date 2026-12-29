import { Hono } from "hono";
import { z } from "zod";
import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { planung, planungThema, termin, thema } from "./db/schema";
import type { Auftrag, Gateway } from "./gateway";
import { abbrechen, eingabeLesen, idPflicht, istFremdschluesselFehler, type Angemeldet } from "./http";
import { modellFehler } from "./modellfehler";
import { inPapierkorbLegen, mitPapierkorb, wiederherstellen } from "./papierkorb";
import { tagDerPerson, type Tagesuhr } from "./tages-todos";
import { REGELN_FUER_ALLE } from "./turny";
import { inGesperrterZeit, PLANUNG_TERMINARTEN, STANDARD_ZEIT } from "../shared/planung";
import {
  planungBestaetigenSchema,
  planungTeilAendernSchema,
  planungThemaWaehlenSchema,
  planungZeitAendernSchema,
  zielGenauerAnfrageSchema,
  zielGenauerSchema,
  type Fehler,
  type Planung,
  type PlanungTeil,
  type Profil,
  type TerminArt,
  type TerminErledigt,
  type ZielGenauer,
} from "../shared/schemas";

// Planung, Ticket 583 (04-oberflaeche.md, "Planung", entschieden am 27.12.2026 vom Gründer): Jede Person hat einen Plan,
// der bleibt. Alles ausser "Ziel genauer machen" läuft mit Code, ohne Modell. Kein anderer Teil des Servers darf diese
// Texte an ein Modell, an die Embeddings oder an Freunde geben (05-transparenz-datenschutz.md).
// Am Tag nach dem Ende eines Themas, meist seinem letzten Termin, kommt dessen Teil in den Papierkorb. Dafür gibt es keinen Auftrag zur
// Mitternacht: Wer Planung oder Termine liest, räumt vorher mit `abgelaufeneTeileWeglegen` auf.

const TEIL = {
  id: planungThema.id,
  themaId: planungThema.themaId,
  themaName: thema.name,
  stunden: planungThema.stunden,
  verteilung: planungThema.verteilung,
  zielErkennbar: planungThema.zielErkennbar,
  zielWichtig: planungThema.zielWichtig,
  zielNutzen: planungThema.zielNutzen,
  zielProblem: planungThema.zielProblem,
  hindernisse: planungThema.hindernisse,
  pruefer: planungThema.pruefer,
  ausloeser: planungThema.ausloeser,
  vorankommen: planungThema.vorankommen,
  naechsterSchritt: planungThema.naechsterSchritt,
};

const ZEIT = { von: planung.von, bis: planung.bis, gesperrt: planung.gesperrt, maxStunden: planung.maxStunden, ausnahmen: planung.ausnahmen, reserve: planung.reserve };

/** Der Kalendertag der Person. "Tag endet um" gilt hier nicht, Termine tragen Kalendertage. */
function kalendertag({ jetzt, zeitzone }: Tagesuhr): string {
  return tagDerPerson(jetzt(), zeitzone, "00:00");
}

/** Jetzt in der Zeitzone der Person als "JJJJ-MM-TT hh:mm". */
function ortszeit(uhr: Tagesuhr): string {
  const zeit = new Intl.DateTimeFormat("de-CH", { timeZone: uhr.zeitzone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${kalendertag(uhr)} ${zeit.format(uhr.jetzt())}`;
}

/** Bedingung auf termin: Er hat noch nicht begonnen. */
function kuenftig(uhr: Tagesuhr): SQL {
  return sql`${termin.datum} + coalesce(${termin.uhrzeit}, '00:00'::time) > ${ortszeit(uhr)}::timestamp`;
}

/** Legt den Teil mit seinen künftigen Lernterminen in den Papierkorb. Vergangene bleiben im Kalender. */
async function teilWeglegen(tx: AppDb, id: string, uhr: Tagesuhr): Promise<boolean> {
  if (!(await inPapierkorbLegen(tx, "planung", id))) return false;
  await mitPapierkorb(tx, () => tx.update(termin).set({ geloeschtMit: id }).where(and(eq(termin.planungThemaId, id), kuenftig(uhr))));
  return true;
}

/** Der letzte Tag eines Termins, bei einer Spanne ihr Ende. */
const LETZTER_TAG = sql`coalesce(${termin.endeDatum}, ${termin.datum})`;

/**
 * Die Teile, deren Ende vor `tag` liegt (Ticket 594, entschieden am 27.12.2026 vom Gründer). Das Ende ist der letzte
 * Termin des Themas, jede Art ausser Lerntermin, oder der Tag, an dem die Person einen solchen mit "Erledigt" abhakte
 * (Ticket 595). Ohne beides ist es das "Bis", das die Person gewählt hat. Sonst endet der Teil nicht. Es zählt nur, was
 * nach dem Anlegen oder Wiederherstellen des Teils endete.
 */
function beendeteTeile(tx: AppDb, tag: SQL): Promise<{ id: string }[]> {
  const ende = sql`coalesce(greatest(max(${LETZTER_TAG}), ${planungThema.erledigtAm}), max(${planung.bis}))`;
  return tx
    .select({ id: planungThema.id })
    .from(planungThema)
    .leftJoin(
      termin,
      and(eq(termin.themaId, planungThema.themaId), inArray(termin.art, [...PLANUNG_TERMINARTEN]), sql`${LETZTER_TAG} >= ${planungThema.termineAb}`),
    )
    .leftJoin(planung, eq(planung.personId, planungThema.personId))
    .where(isNull(planungThema.geloeschtAm))
    .groupBy(planungThema.id)
    .having(sql`${ende} < ${tag} AND ${ende} >= ${planungThema.termineAb}`);
}

/** Legt die beendeten Teile in den Papierkorb, ohne Rückfrage. */
export async function abgelaufeneTeileWeglegen(tx: AppDb, uhr: Tagesuhr): Promise<void> {
  const heute = sql`${kalendertag(uhr)}::date`;
  for (const { id } of await beendeteTeile(tx, heute)) await teilWeglegen(tx, id, uhr);
  // Wer jetzt noch im Plan ist, hat einen anderen Endtermin. Fällt der später weg, zählt das alte "Erledigt" nicht mehr.
  await tx.update(planungThema).set({ erledigtAm: null }).where(sql`${planungThema.erledigtAm} < ${heute}`);
}

/**
 * "Erledigt" im Kalender und auf der Übersicht: löscht den Termin. War er ein Endtermin eines geplanten Themas, endet
 * dessen Planung heute, solange kein anderer Endtermin bleibt (Ticket 595, entschieden am 27.12.2026 vom Gründer).
 */
export async function terminErledigen(tx: AppDb, id: string, uhr: Tagesuhr): Promise<TerminErledigt | null> {
  await abgelaufeneTeileWeglegen(tx, uhr);
  // Ticket 669: Seine Minuten zählen weiter für das Planungsziel seines Tages. Vor diesem Tag abgehakt zählt er nicht.
  await tx.execute(sql`INSERT INTO plan_erledigt (person_id, planung_thema_id, datum, minuten)
    SELECT person_id, planung_thema_id, datum, termin_minuten(termin) FROM termin
    WHERE id = ${id} AND art = 'lerntermin' AND planung_thema_id IS NOT NULL AND datum <= ${kalendertag(uhr)}::date AND termin_minuten(termin) > 0`);
  const [weg] = await tx
    .delete(termin)
    .where(eq(termin.id, id))
    .returning({ themaId: termin.themaId, art: termin.art, letzterTag: sql<string>`${LETZTER_TAG}::text` });
  if (!weg) return null;
  if (weg.themaId === null || !PLANUNG_TERMINARTEN.includes(weg.art)) return { planungEndet: false };
  const [teil] = await tx
    .update(planungThema)
    .set({ erledigtAm: kalendertag(uhr) })
    .where(and(eq(planungThema.themaId, weg.themaId), isNull(planungThema.geloeschtAm), sql`${planungThema.termineAb} <= ${weg.letzterTag}::date`))
    .returning({ id: planungThema.id });
  const morgen = await beendeteTeile(tx, sql`(${kalendertag(uhr)}::date + 1)`);
  return { planungEndet: teil !== undefined && morgen.some((x) => x.id === teil.id) };
}

/**
 * Holt den Teil mit seinen Lernterminen zurück. Er bleibt im Plan, bis ein neuer Termin vorbei ist. Hat das Thema
 * inzwischen einen neuen Teil, kommt dieser in den Papierkorb, wie in Ticket 582.
 */
async function planungsteilWiederherstellen(tx: AppDb, id: string, uhr: Tagesuhr): Promise<boolean> {
  const [alt] = await mitPapierkorb(tx, () =>
    tx.select({ themaId: planungThema.themaId }).from(planungThema).where(and(eq(planungThema.id, id), isNotNull(planungThema.geloeschtAm))),
  );
  if (!alt) return false;
  const [neuer] = await tx.select({ id: planungThema.id }).from(planungThema).where(eq(planungThema.themaId, alt.themaId));
  if (neuer) await teilWeglegen(tx, neuer.id, uhr);
  if (!(await wiederherstellen(tx, "planung", id))) return false;
  await tx.update(planungThema).set({ termineAb: kalendertag(uhr), erledigtAm: null }).where(eq(planungThema.id, id));
  await mitPapierkorb(tx, () => tx.update(termin).set({ geloeschtMit: null }).where(eq(termin.geloeschtMit, id)));
  return true;
}

/**
 * Ticket 661: geplante und gelernte Minuten je Tag und geplantem Thema, gerechnet in der Datenbank (Migration 0197), damit
 * Anzeige, Freunde, Erinnerung und "Neu verteilen" gleich zählen.
 */
async function plantageLesen(tx: AppDb, personId: string, zeitzone: string, von: string, bis: string) {
  const zeilen = await tx.execute(
    sql`SELECT thema_id AS "themaId", geplant, erledigt, gelernt FROM plantage(${personId}, ${zeitzone}, ${von}::date, ${bis}::date)`,
  );
  return z.array(z.object({ themaId: z.string(), geplant: z.number(), erledigt: z.number(), gelernt: z.number() })).parse(zeilen.rows);
}

/** Das Planungsziel von heute. Was in einem Thema über den Plan hinaus gelernt ist, gleicht kein anderes aus. */
export async function planHeuteLesen(tx: AppDb, personId: string, heute: string, zeitzone: string): Promise<Profil["plan"]> {
  const tage = await plantageLesen(tx, personId, zeitzone, heute, heute);
  const geplant = tage.reduce((n, t) => n + t.geplant, 0);
  return geplant === 0 ? null : { geplant, gelernt: tage.reduce((n, t) => n + Math.min(t.geplant, t.gelernt), 0) };
}

/**
 * "Neu verteilen", Ticket 661 (entschieden am 29.12.2026 vom Gründer): nur am Sonntag, unabhängig von Terminen. Es zählt,
 * was an den Tagen vor heute fehlt, ohne abgehakte Lerntermine (Ticket 669), seit die Person zuletzt einen Plan bestätigt oder das Angebot beantwortet hat.
 */
export async function nachholenLesen(tx: AppDb, personId: string, heute: string, zeitzone: string): Promise<Planung["nachholen"]> {
  const tag = new Date(`${heute}T00:00:00Z`);
  if (tag.getUTCDay() !== 0) return [];
  const [zeile] = await tx.select({ offenAb: planung.offenAb }).from(planung);
  if (!zeile?.offenAb || zeile.offenAb >= heute) return [];
  const gestern = new Date(tag.getTime() - 86_400_000).toISOString().slice(0, 10);
  const fehlt = new Map<string, number>();
  for (const t of await plantageLesen(tx, personId, zeitzone, zeile.offenAb, gestern)) {
    fehlt.set(t.themaId, (fehlt.get(t.themaId) ?? 0) + Math.max(0, Math.min(t.geplant - t.erledigt, t.geplant - t.gelernt)));
  }
  // Der Plan rechnet in halben Stunden. Weniger als eine Viertelstunde ist kein eigener Lerntermin.
  return [...fehlt].map(([themaId, n]) => ({ themaId, minuten: Math.round(n / 30) * 30 })).filter((x) => x.minuten > 0);
}

async function planungLesen(tx: AppDb, personId: string, uhr: Tagesuhr): Promise<Planung> {
  await abgelaufeneTeileWeglegen(tx, uhr);
  const [zeit] = await tx.select(ZEIT).from(planung);
  const teile: PlanungTeil[] = await tx
    .select(TEIL)
    .from(planungThema)
    .innerJoin(thema, eq(thema.id, planungThema.themaId))
    .orderBy(asc(planungThema.angelegtAm), asc(planungThema.id));
  const lerntermine = await tx.select({ id: termin.id }).from(termin).where(and(isNotNull(termin.planungThemaId), kuenftig(uhr)));
  return { zeit: zeit ?? null, teile, lerntermine: lerntermine.map((l) => l.id), nachholen: await nachholenLesen(tx, personId, kalendertag(uhr), uhr.zeitzone) };
}

/** Auftrag an das günstige Modell für "Ziel genauer machen". */
const ZIEL_REGELN = `Auftrag: Ein Lernziel so genau machen, dass jemand anderes es prüfen kann.
Wozu: Die Person plant ihr Lernen für ein Thema und hat gefragt bekommen: "Woran erkennst du, dass du dein Ziel erreicht hast? Es muss so klar sein, dass du es jemand anderem übergeben könntest und alle dasselbe tun würden. Schreib auch auf, was nicht passieren soll und welche Grenzen du hast." Sie liest deinen Vorschlag neben ihrer Antwort und übernimmt ihn oder lässt ihn liegen.

vorschlag: die Antwort der Person, prüfbar formuliert, in der Ich-Form, in höchstens fünf Sätzen. Er nennt, was die Person am Ende tun kann, woran man es sieht und bis wann. Was sie nicht will und ihre Grenzen übernimmst du, wenn sie welche nennt.
Jeder Inhalt stammt aus ihrer Antwort, dem Thema oder dem Termin. Wo eine Angabe fehlt, die nur sie kennt, etwa eine Note oder eine Menge, steht an der Stelle eine Lücke in eckigen Klammern, zum Beispiel [Anzahl].
rueckfrage: genau eine kurze Frage nach der Angabe, deren Fehlen das Ziel am ungenauesten macht. Die Person beantwortet sie, indem sie ihre Antwort ergänzt. Ist das Ziel schon prüfbar, bleibt die Rückfrage leer.

Fertig ist der Vorschlag, wenn zwei fremde Personen, die ihn lesen, dasselbe prüfen würden.
Schreib in der Sprache der Antwort.`;

function zielAuftrag(personId: string, z: { antwort: string; thema: string; termin: { name: string; art: TerminArt; datum: string } | null }): Auftrag {
  const text = [
    `Thema: ${z.thema}`,
    z.termin ? `Termin: ${z.termin.name} (${z.termin.art}), ${z.termin.datum}` : "Termin: keiner",
    `Antwort der Person: ${z.antwort}`,
  ].join("\n");
  return { personId, zweck: "ziel_genauer", regeln: `${REGELN_FUER_ALLE}\n\n${ZIEL_REGELN}`, rahmen: "", verlauf: [{ rolle: "person", text }] };
}

export function planungRouten({ db, guenstig, ...uhr }: Tagesuhr & { db: Datenbank; guenstig: Gateway }) {
  const routen = new Hono<Angemeldet>();

  routen.get("/planung", async (c) => c.json<Planung>(await alsPerson(db, c.var.personId, (tx) => planungLesen(tx, c.var.personId, uhr))));

  // Die Angaben speichern sich selbst, jede Anfrage nennt nur die geänderten.
  routen.patch("/planung/zeit", async (c) => {
    const neu = await eingabeLesen(c, planungZeitAendernSchema);
    if (Object.keys(neu).length === 0) return abbrechen("ungueltige_eingabe", 400);
    const { personId } = c.var;
    await alsPerson(db, personId, (tx) =>
      tx
        .insert(planung)
        .values({ personId, ...STANDARD_ZEIT, ...neu })
        .onConflictDoUpdate({ target: planung.personId, set: neu }),
    );
    return c.body(null, 204);
  });

  routen.post("/planung/themen", async (c) => {
    const { themaId } = await eingabeLesen(c, planungThemaWaehlenSchema);
    const { personId } = c.var;
    try {
      await alsPerson(db, personId, async (tx) => {
        // Mit dem ersten Thema beginnt eine neue Planung, und die beginnt mit Reserve (Ticket 598).
        const [schon] = await tx.select({ id: planungThema.id }).from(planungThema).limit(1);
        if (!schon) await tx.update(planung).set({ reserve: true }).where(eq(planung.personId, personId));
        await tx
          .insert(planungThema)
          .values({ personId, themaId, termineAb: kalendertag(uhr) })
          // Schon im Plan, etwa nach einem Doppelklick.
          .onConflictDoNothing({ target: [planungThema.personId, planungThema.themaId], where: sql`geloescht_am IS NULL` });
      });
    } catch (fehler) {
      if (istFremdschluesselFehler(fehler)) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      throw fehler;
    }
    return c.json<Planung>(await alsPerson(db, personId, (tx) => planungLesen(tx, c.var.personId, uhr)));
  });

  routen.patch("/planung/themen/:id", async (c) => {
    const id = idPflicht(c);
    const neu = await eingabeLesen(c, planungTeilAendernSchema);
    if (Object.keys(neu).length === 0) return abbrechen("ungueltige_eingabe", 400);
    const geaendert = await alsPerson(db, c.var.personId, (tx) =>
      tx.update(planungThema).set(neu).where(eq(planungThema.id, id)).returning({ id: planungThema.id }),
    );
    return geaendert.length > 0 ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // Nimmt das Thema aus dem Plan. Das Thema selbst bleibt.
  routen.delete("/planung/themen/:id", async (c) => {
    const id = idPflicht(c);
    const gelegt = await alsPerson(db, c.var.personId, (tx) => teilWeglegen(tx, id, uhr));
    return gelegt ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // "Planung abbrechen" (Ticket 600): jeder Teil kommt einzeln in den Papierkorb. Themen und freie Zeiten bleiben.
  routen.delete("/planung", async (c) => {
    await alsPerson(db, c.var.personId, async (tx) => {
      for (const { id } of await tx.select({ id: planungThema.id }).from(planungThema)) await teilWeglegen(tx, id, uhr);
    });
    return c.body(null, 204);
  });

  // Vor den Wegen des Papierkorbs eingehängt, siehe app.ts.
  routen.post("/papierkorb/planung/:id/wiederherstellen", async (c) => {
    const id = idPflicht(c);
    const zurueck = await alsPerson(db, c.var.personId, (tx) => planungsteilWiederherstellen(tx, id, uhr));
    return zurueck ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // Die Person hat die Lerntermine bestätigt. Sie ersetzen die künftigen, die der Plan früher eintrug. Ob einer schon
  // begonnen hat, prüft der Browser: Seine Uhr kann in einer anderen Zeitzone gehen als die des Servers.
  routen.put("/planung/lerntermine", async (c) => {
    const { lerntermine, dazu } = await eingabeLesen(c, planungBestaetigenSchema);
    const { personId } = c.var;
    const ok = await alsPerson(db, personId, async (tx) => {
      const { zeit, teile } = await planungLesen(tx, personId, uhr);
      const teilZu = new Map(teile.filter((t) => t.stunden !== null).map((t) => [t.themaId, t.id]));
      const werte = lerntermine.flatMap(({ themaId, name, datum, uhrzeit, endeUhrzeit }) => {
        const planungThemaId = teilZu.get(themaId);
        const geht = planungThemaId && !inGesperrterZeit(zeit ?? STANDARD_ZEIT, { datum, uhrzeit, endeUhrzeit });
        return geht ? [{ personId, planungThemaId, themaId, name, art: "lerntermin" as const, datum, uhrzeit, endeDatum: datum, endeUhrzeit }] : [];
      });
      if (werte.length !== lerntermine.length) return false;
      if (!dazu) await tx.delete(termin).where(and(isNotNull(termin.planungThemaId), kuenftig(uhr)));
      if (werte.length > 0) await tx.insert(termin).values(werte);
      // Der neue Plan enthält, was bis heute fehlte (Ticket 661).
      const offenAb = kalendertag(uhr);
      await tx
        .insert(planung)
        .values({ personId, ...STANDARD_ZEIT, offenAb })
        .onConflictDoUpdate({ target: planung.personId, set: { offenAb } });
      return true;
    });
    return ok ? c.body(null, 204) : c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
  });

  // "Ziel genauer machen": der einzige Weg der Planung zu einem Modell, nur auf Klick. Gespeichert wird nichts.
  routen.post("/planung/themen/:id/ziel-genauer", async (c) => {
    const id = idPflicht(c);
    const { antwort } = await eingabeLesen(c, zielGenauerAnfrageSchema);
    const { personId } = c.var;
    const angaben = await alsPerson(db, personId, async (tx) => {
      const [teil] = await tx
        .select({ themaId: thema.id, thema: thema.name })
        .from(planungThema)
        .innerJoin(thema, eq(thema.id, planungThema.themaId))
        .where(eq(planungThema.id, id));
      if (!teil) return null;
      const kommende = await tx
        .select({ name: termin.name, art: termin.art, datum: termin.datum })
        .from(termin)
        .where(and(eq(termin.themaId, teil.themaId), inArray(termin.art, [...PLANUNG_TERMINARTEN]), sql`${LETZTER_TAG} >= ${kalendertag(uhr)}::date`))
        .orderBy(asc(LETZTER_TAG));
      return { thema: teil.thema, termin: kommende.at(-1) ?? null };
    });
    if (!angaben) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    try {
      return c.json<ZielGenauer>(await guenstig.geformt(zielAuftrag(personId, { antwort, ...angaben }), zielGenauerSchema));
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler);
      return c.json<Fehler>({ code, grund }, status);
    }
  });

  return routen;
}
