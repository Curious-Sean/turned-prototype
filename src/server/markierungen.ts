import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { dokument, markierung } from "./db/schema";
import { idAusPfad, type Angemeldet } from "./http";
import { markierungAendernSchema, markierungAnlegenSchema, type Fehler, type Markierung } from "../shared/schemas";

const SPALTEN = {
  id: markierung.id,
  seite: markierung.seite,
  rechtecke: markierung.rechtecke,
  text: markierung.text,
  notiz: markierung.notiz,
  farbe: markierung.farbe,
};

/**
 * Markierungen und Notizen der Person in einem PDF (01-architektur.md, "Markieren und Notizen").
 * Row-Level Security lässt nur Dokumente und Markierungen der Person durch, die in `personId` steht.
 * Die Anmeldung prüft der Webserver davor, er hängt diese Wege unter /api ein.
 */
export function markierungRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  // Die Markierungen eines Dokuments, nach Seite, auf einer Seite in der Reihenfolge des Anlegens.
  routen.get("/dokumente/:id/markierungen", async (c) => {
    const dokumentId = idAusPfad(c);
    if (!dokumentId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const [d] = await tx.select({ id: dokument.id }).from(dokument).where(eq(dokument.id, dokumentId));
      if (!d) return null;
      return tx
        .select(SPALTEN)
        .from(markierung)
        .where(eq(markierung.dokumentId, dokumentId))
        .orderBy(asc(markierung.seite), asc(markierung.angelegtAm), asc(markierung.id));
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Markierung[]>(liste);
  });

  routen.post("/dokumente/:id/markierungen", async (c) => {
    const { personId } = c.var;
    const dokumentId = idAusPfad(c);
    if (!dokumentId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = markierungAnlegenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ergebnis = await alsPerson(db, personId, async (tx): Promise<Markierung | Fehler["code"]> => {
      const [d] = await tx
        .select({ art: dokument.art, seitenzahl: dokument.seitenzahl })
        .from(dokument)
        .where(eq(dokument.id, dokumentId));
      if (!d) return "nicht_gefunden";
      // Markieren gibt es nur im PDF-Viewer, und nur auf einer Seite des Dokuments.
      if (d.art !== "pdf" || eingabe.data.seite > d.seitenzahl) return "ungueltige_eingabe";
      const [neu] = await tx
        .insert(markierung)
        .values({ personId, dokumentId, ...eingabe.data })
        .returning(SPALTEN);
      if (!neu) throw new Error("Markierung nicht gespeichert");
      return neu;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.json<Markierung>(ergebnis, 201);
  });

  // Ändert die Notiz. Eine leere Notiz heisst: keine Notiz.
  routen.patch("/markierungen/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = markierungAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const [geaendert] = await alsPerson(db, c.var.personId, (tx) =>
      tx.update(markierung).set({ notiz: eingabe.data.notiz }).where(eq(markierung.id, id)).returning(SPALTEN),
    );
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Markierung>(geaendert);
  });

  routen.delete("/markierungen/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const geloescht = await alsPerson(db, c.var.personId, (tx) =>
      tx.delete(markierung).where(eq(markierung.id, id)).returning({ id: markierung.id }),
    );
    if (geloescht.length === 0) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  return routen;
}
