import { Hono } from "hono";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { person, termin, thema } from "./db/schema";
import { kalenderDatei } from "./ics";
import { abgelaufeneTeileWeglegen, terminErledigen } from "./planung";
import { todosLesen } from "./todos";
import type { Tagesuhr } from "./tages-todos";
import { terminAendernSchema, terminAnlegenSchema, type Fehler, type Termin, type TerminErledigt } from "../shared/schemas";
import { eingabeLesen } from "./http";

/** Spalten, aus denen ein Termin der API besteht. */
const spalten = {
  id: termin.id,
  themaId: termin.themaId,
  themaName: thema.name,
  name: termin.name,
  art: termin.art,
  prioritaet: termin.prioritaet,
  datum: termin.datum,
  // Postgres liefert hh:mm:ss, die API zeigt hh:mm.
  uhrzeit: sql<string | null>`to_char(${termin.uhrzeit}, 'HH24:MI')`,
  endeDatum: termin.endeDatum,
  endeUhrzeit: sql<string | null>`to_char(${termin.endeUhrzeit}, 'HH24:MI')`,
};

/** Die Spalten aus einer gültigen Eingabe. Was fehlt, ist leer: PATCH ersetzt alle Angaben. */
function werte(e: z.output<typeof terminAnlegenSchema>) {
  return {
    themaId: e.themaId ?? null,
    name: e.name,
    art: e.art,
    prioritaet: e.prioritaet,
    datum: e.datum,
    uhrzeit: e.uhrzeit ?? null,
    endeDatum: e.endeDatum ?? null,
    endeUhrzeit: e.endeUhrzeit ?? null,
  };
}

/** Ein Thema, das die Person nicht sieht, gibt es für sie nicht. Ohne Thema ist nichts zu prüfen. */
async function themaSichtbar(tx: AppDb, themaId: string | null): Promise<boolean> {
  if (themaId === null) return true;
  const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
  return t !== undefined;
}

/** Alle Termine, die `tx` sieht, frühester zuerst. */
function alleTermine(tx: AppDb): Promise<Termin[]> {
  return tx
    .select(spalten)
    .from(termin)
    .leftJoin(thema, eq(thema.id, termin.themaId))
    .orderBy(asc(termin.datum), asc(termin.angelegtAm), asc(termin.id));
}

/** Der Termin mit `id`, wenn `tx` ihn sieht. */
async function einTermin(tx: AppDb, id: string): Promise<Termin | null> {
  const [gelesen] = await tx
    .select(spalten)
    .from(termin)
    .leftJoin(thema, eq(thema.id, termin.themaId))
    .where(eq(termin.id, id));
  return gelesen ?? null;
}

/**
 * Wege für Termine: Termine pro Thema anlegen, ändern (Ticket 236), löschen und alle Termine der Person lesen.
 * Row-Level Security lässt nur Termine und Themen der Person durch, die in `personId` steht.
 * Die Anmeldung prüft der Webserver davor, er hängt diese Wege unter /api ein.
 */
export function termineRouten(db: Datenbank, uhr: Tagesuhr) {
  const geschuetzt = new Hono<{ Variables: { personId: string } }>();
  geschuetzt.get("/termine", async (c) => {
    const { personId } = c.var;
    const liste = await alsPerson(db, personId, async (tx) => {
      await abgelaufeneTeileWeglegen(tx, uhr);
      return alleTermine(tx);
    });
    return c.json<Termin[]>(liste);
  });

  // Alle Termine der Person als ICS-Datei zum Herunterladen, dazu ihre Todos mit Datum (Ticket 108). Die Art steht in
  // der Sprache der Person.
  geschuetzt.get("/termine.ics", async (c) => {
    const { personId } = c.var;
    const datei = await alsPerson(db, personId, async (tx) => {
      await abgelaufeneTeileWeglegen(tx, uhr);
      const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
      return kalenderDatei(await alleTermine(tx), { jetzt: new Date(), sprache: p?.sprache ?? "de", todos: await todosLesen(tx) });
    });
    return c.body(datei, 200, {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="turned-termine.ics"',
    });
  });

  geschuetzt.post("/termine", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, terminAnlegenSchema);
    const neu = await alsPerson(db, personId, async (tx) => {
      const neueWerte = werte(eingabe);
      if (!(await themaSichtbar(tx, neueWerte.themaId))) return null;
      const [zeile] = await tx.insert(termin).values({ personId, ...neueWerte }).returning({ id: termin.id });
      if (!zeile) throw new Error("Termin nicht gespeichert");
      return einTermin(tx, zeile.id);
    });
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Termin>(neu, 201);
  });
  // Ticket 236: ändert alle Angaben. Ticket 389: auch das Thema, so setzt "Ändern" es später.
  geschuetzt.patch("/termine/:id", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = await eingabeLesen(c, terminAendernSchema);
    const neueWerte = werte(eingabe);
    const geaendert = await alsPerson(db, c.var.personId, async (tx) => {
      if (!(await themaSichtbar(tx, neueWerte.themaId))) return null;
      const [zeile] = await tx
        .update(termin)
        .set({
          ...neueWerte,
          // Ticket 583: Macht die Person aus einem geplanten Lerntermin etwas anderes, ersetzt die Planung ihn nicht mehr.
          planungThemaId: sql`CASE WHEN ${neueWerte.art} = 'lerntermin' AND ${termin.themaId} IS NOT DISTINCT FROM ${neueWerte.themaId}::uuid
            THEN ${termin.planungThemaId} END`,
        })
        .where(eq(termin.id, id.data))
        .returning({ id: termin.id });
      return zeile ? einTermin(tx, zeile.id) : null;
    });
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Termin>(geaendert);
  });
  // Ticket 595: "Erledigt" löscht wie DELETE und beendet dazu die Planung des Themas.
  geschuetzt.post("/termine/:id/erledigt", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const erledigt = await alsPerson(db, c.var.personId, (tx) => terminErledigen(tx, id.data, uhr));
    return erledigt ? c.json<TerminErledigt>(erledigt) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });
  geschuetzt.delete("/termine/:id", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const geloescht = await alsPerson(db, c.var.personId, async (tx) => {
      await abgelaufeneTeileWeglegen(tx, uhr);
      return tx.delete(termin).where(eq(termin.id, id.data)).returning({ id: termin.id });
    });
    if (geloescht.length === 0) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  return geschuetzt;
}
