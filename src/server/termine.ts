import { Hono } from "hono";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { person, termin, thema } from "./db/schema";
import { kalenderDatei } from "./ics";
import { todosLesen } from "./todos";
import { terminAnlegenSchema, type Fehler, type Termin } from "../shared/schemas";

/** Spalten, aus denen ein Termin der API besteht. */
const spalten = {
  id: termin.id,
  themaId: termin.themaId,
  themaName: thema.name,
  name: termin.name,
  art: termin.art,
  datum: termin.datum,
  // Postgres liefert hh:mm:ss, die API zeigt hh:mm.
  uhrzeit: sql<string | null>`to_char(${termin.uhrzeit}, 'HH24:MI')`,
};

/** Alle Termine, die `tx` sieht, frühester zuerst. */
function alleTermine(tx: AppDb): Promise<Termin[]> {
  return tx
    .select(spalten)
    .from(termin)
    .innerJoin(thema, eq(thema.id, termin.themaId))
    .orderBy(asc(termin.datum), asc(termin.angelegtAm), asc(termin.id));
}

/** Der Termin mit `id`, wenn `tx` ihn sieht. */
async function einTermin(tx: AppDb, id: string): Promise<Termin | null> {
  const [gelesen] = await tx
    .select(spalten)
    .from(termin)
    .innerJoin(thema, eq(thema.id, termin.themaId))
    .where(eq(termin.id, id));
  return gelesen ?? null;
}

/**
 * Wege für Termine: Termine pro Thema anlegen, löschen und alle Termine der Person lesen.
 * Row-Level Security lässt nur Termine und Themen der Person durch, die in `personId` steht.
 * Die Anmeldung prüft der Webserver davor, er hängt diese Wege unter /api ein.
 */
export function termineRouten(db: Datenbank) {
  const geschuetzt = new Hono<{ Variables: { personId: string } }>();
  geschuetzt.get("/termine", async (c) => {
    const liste = await alsPerson(db, c.var.personId, alleTermine);
    return c.json<Termin[]>(liste);
  });

  // Alle Termine der Person als ICS-Datei zum Herunterladen, dazu ihre Todos mit Datum (Ticket 108). Die Art steht in
  // der Sprache der Person.
  geschuetzt.get("/termine.ics", async (c) => {
    const { personId } = c.var;
    const datei = await alsPerson(db, personId, async (tx) => {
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
    const eingabe = terminAnlegenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const neu = await alsPerson(db, personId, async (tx) => {
      // Ein Thema, das die Person nicht sieht, gibt es für sie nicht.
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, eingabe.data.themaId));
      if (!t) return null;
      const [zeile] = await tx.insert(termin).values({ personId, ...eingabe.data }).returning({ id: termin.id });
      if (!zeile) throw new Error("Termin nicht gespeichert");
      return einTermin(tx, zeile.id);
    });
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Termin>(neu, 201);
  });
  geschuetzt.delete("/termine/:id", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const geloescht = await alsPerson(db, c.var.personId, (tx) =>
      tx.delete(termin).where(eq(termin.id, id.data)).returning({ id: termin.id }),
    );
    if (geloescht.length === 0) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  return geschuetzt;
}
