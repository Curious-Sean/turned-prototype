import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { vorbild } from "./db/schema";
import { istFremdschluesselFehler, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { vorbildAnlegenSchema, type Fehler, type Vorbild } from "../shared/schemas";

/**
 * Vorbilder der Person, Ticket 38 (04-oberflaeche.md, "Vorbilder"). "Echt" ist nur eine Markierung: Die eingetragene
 * Person erfährt nichts (00-ueberblick.md, "Echte Vorbilder"). Row-Level Security lässt nur die eigenen durch.
 */
export function vorbilderRouten(db: Datenbank) {
  const geschuetzt = new Hono<Angemeldet>();
  const spalten = { id: vorbild.id, name: vorbild.name, echt: vorbild.echt, themaId: vorbild.themaId, text: vorbild.text };

  geschuetzt.get("/vorbilder", async (c) => {
    const liste = await alsPerson(db, c.var.personId, (tx) =>
      tx.select(spalten).from(vorbild).orderBy(desc(vorbild.angelegtAm), desc(vorbild.id)),
    );
    return c.json<Vorbild[]>(liste);
  });

  geschuetzt.post("/vorbilder", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, vorbildAnlegenSchema);
    // Ein Thema, das es für die Person nicht gibt, verletzt den Fremdschlüssel (thema_id, person_id).
    const [neu] = await alsPerson(db, personId, (tx) =>
      tx
        .insert(vorbild)
        .values({ personId, ...eingabe })
        .returning(spalten),
    ).catch((fehler: unknown) => {
      if (istFremdschluesselFehler(fehler)) return [null];
      throw fehler;
    });
    if (neu === null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (!neu) throw new Error("Vorbild nicht gespeichert");
    return c.json<Vorbild>(neu, 201);
  });

  geschuetzt.delete("/vorbilder/:id", async (c) => {
    const id = idPflicht(c);
    const geloescht = await alsPerson(db, c.var.personId, (tx) =>
      tx.delete(vorbild).where(eq(vorbild.id, id)).returning({ id: vorbild.id }),
    );
    if (geloescht.length === 0) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  return geschuetzt;
}
