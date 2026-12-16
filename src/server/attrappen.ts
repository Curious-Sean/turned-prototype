import { Hono } from "hono";
import { alsPerson, type Datenbank } from "./db/client";
import { attrappeKlick } from "./db/schema";
import { type Angemeldet } from "./http";
import { attrappeSchema, type Fehler } from "../shared/schemas";

/**
 * Klick auf eine Attrappe, einen Knopf für eine Funktion, die es noch nicht gibt (00-ueberblick.md, Abschnitt Attrappen).
 * Gespeichert wird pro Person und Attrappe höchstens ein Klick. 201 heisst gezählt, 204 war schon gezählt.
 * Die Anmeldung prüft der Webserver davor, er hängt diesen Weg unter /api ein.
 */
export function attrappenRouten(db: Datenbank) {
  const geschuetzt = new Hono<Angemeldet>();
  geschuetzt.post("/attrappen/:attrappe", async (c) => {
    const attrappe = attrappeSchema.safeParse(c.req.param("attrappe"));
    if (!attrappe.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { personId } = c.var;
    const neu = await alsPerson(db, personId, (tx) =>
      tx
        .insert(attrappeKlick)
        .values({ personId, attrappe: attrappe.data })
        .onConflictDoNothing()
        .returning({ attrappe: attrappeKlick.attrappe }),
    );
    return c.body(null, neu.length > 0 ? 201 : 204);
  });
  return geschuetzt;
}
