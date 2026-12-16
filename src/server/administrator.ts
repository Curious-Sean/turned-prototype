import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { person } from "./db/schema";
import type { Angemeldet } from "./http";
import { UngueltigeWahl, type Modellwahl } from "./modellwahl";
import { anbieterSchema, modelleSpeichernSchema, schluesselSpeichernSchema, type Fehler, type Modellseite } from "../shared/schemas";

// Die Seite "Modelle" des Administrators (ADR 0007, Ticket 50). Andere bekommen 403.

/** Ob die Person die Rolle Administrator hat. Sie liest nur ihre eigene Zeile, wie jede Abfrage unter RLS. */
export async function istAdministrator(db: Datenbank, personId: string): Promise<boolean> {
  const [p] = await alsPerson(db, personId, (tx) =>
    tx.select({ administrator: person.administrator }).from(person).where(eq(person.id, personId)),
  );
  return p?.administrator === true;
}

/**
 * GET und PUT /api/admin/modelle: die Wahl des guten und des günstigen Modells für den Modus "Modell von turned".
 * PUT und DELETE /api/admin/schluessel/:anbieter: die Schlüssel von turned (Ticket 70).
 */
export function administratorRouten({ db, modellwahl }: { db: Datenbank; modellwahl: Modellwahl }) {
  const routen = new Hono<Angemeldet>();

  routen.use("/admin/*", async (c, next) => {
    if (!(await istAdministrator(db, c.var.personId))) return c.json<Fehler>({ code: "kein_administrator" }, 403);
    return next();
  });

  routen.get("/admin/modelle", async (c) => c.json<Modellseite>(await modellwahl.seite()));

  routen.put("/admin/modelle", async (c) => {
    const eingabe = modelleSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    try {
      await modellwahl.speichern(c.var.personId, eingabe.data);
    } catch (fehler) {
      if (fehler instanceof UngueltigeWahl) return c.json<Fehler>({ code: "ungueltige_wahl", meldung: fehler.message }, 400);
      throw fehler;
    }
    return c.json<Modellseite>(await modellwahl.seite());
  });

  // Ticket 70: Schlüssel von turned je Anbieter eintragen, ersetzen und löschen. Die Antwort nennt nur die Endung.
  routen.put("/admin/schluessel/:anbieter", async (c) => {
    const anbieter = anbieterSchema.safeParse(c.req.param("anbieter"));
    const eingabe = schluesselSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!anbieter.success || !eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    await modellwahl.schluesselSpeichern(c.var.personId, anbieter.data, eingabe.data.schluessel);
    return c.json<Modellseite>(await modellwahl.seite());
  });

  routen.delete("/admin/schluessel/:anbieter", async (c) => {
    const anbieter = anbieterSchema.safeParse(c.req.param("anbieter"));
    if (!anbieter.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    await modellwahl.schluesselLoeschen(c.var.personId, anbieter.data);
    return c.json<Modellseite>(await modellwahl.seite());
  });

  return routen;
}
