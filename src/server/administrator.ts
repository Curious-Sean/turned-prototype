import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { person } from "./db/schema";
import type { Angemeldet } from "./http";
import { UngueltigeWahl, type Modellwahl } from "./modellwahl";
import type { DiensteVonTurned } from "./dienste-von-turned";
import { SchluesselAbgelehnt } from "./eigener-schluessel";
import type { EinbettenNachholen } from "./einbetten-nachholen";
import {
  anbieterSchema,
  dienstVonTurnedSchema,
  modelleSpeichernSchema,
  schluesselSpeichernSchema,
  type Fehler,
  type Modellseite,
} from "../shared/schemas";
import { eingabeLesen } from "./http";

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
 * PUT und DELETE /api/admin/dienste/:dienst: die Schlüssel von turned für Cohere, Jev und Deepgram (Ticket 261).
 * GET /api/admin/rolle: 204 für einen Administrator. Damit prüft die Desktop-App, wer sichern darf (Ticket 660).
 * POST /api/admin/einbetten: Dokumente ohne Embeddings an Cohere schicken, erst auf Zustimmung (Ticket 279).
 */
export function administratorRouten({
  db,
  modellwahl,
  dienste,
  einbetten,
}: {
  db: Datenbank;
  modellwahl: Modellwahl;
  dienste: DiensteVonTurned;
  einbetten: EinbettenNachholen;
}) {
  const routen = new Hono<Angemeldet>();
  const seite = async (): Promise<Modellseite> => ({
    ...(await modellwahl.seite()),
    dienste: await dienste.stand(),
    einbetten: await einbetten.stand(),
  });

  routen.use("/admin/*", async (c, next) => {
    if (!(await istAdministrator(db, c.var.personId))) return c.json<Fehler>({ code: "kein_administrator" }, 403);
    return next();
  });

  routen.get("/admin/rolle", (c) => c.body(null, 204));

  routen.get("/admin/modelle", async (c) => c.json<Modellseite>(await seite()));

  routen.put("/admin/modelle", async (c) => {
    const eingabe = await eingabeLesen(c, modelleSpeichernSchema);
    try {
      await modellwahl.speichern(c.var.personId, eingabe);
    } catch (fehler) {
      if (fehler instanceof UngueltigeWahl) return c.json<Fehler>({ code: "ungueltige_wahl", meldung: fehler.message }, 400);
      throw fehler;
    }
    return c.json<Modellseite>(await seite());
  });

  // Ticket 70: Schlüssel von turned je Anbieter eintragen, ersetzen und löschen. Die Antwort nennt nur die Endung.
  routen.put("/admin/schluessel/:anbieter", async (c) => {
    const anbieter = anbieterSchema.safeParse(c.req.param("anbieter"));
    const eingabe = schluesselSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!anbieter.success || !eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    await modellwahl.schluesselSpeichern(c.var.personId, anbieter.data, eingabe.data.schluessel);
    return c.json<Modellseite>(await seite());
  });

  routen.delete("/admin/schluessel/:anbieter", async (c) => {
    const anbieter = anbieterSchema.safeParse(c.req.param("anbieter"));
    if (!anbieter.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    await modellwahl.schluesselLoeschen(c.var.personId, anbieter.data);
    return c.json<Modellseite>(await seite());
  });

  // Ticket 261: Ein Prüfaufruf ohne Daten über Personen prüft den Schlüssel, erst dann speichert der Server ihn.
  routen.put("/admin/dienste/:dienst", async (c) => {
    const dienst = dienstVonTurnedSchema.safeParse(c.req.param("dienst"));
    const eingabe = schluesselSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!dienst.success || !eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    try {
      await dienste.speichern(c.var.personId, dienst.data, eingabe.data.schluessel);
    } catch (fehler) {
      if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
      throw fehler;
    }
    return c.json<Modellseite>(await seite());
  });

  routen.delete("/admin/dienste/:dienst", async (c) => {
    const dienst = dienstVonTurnedSchema.safeParse(c.req.param("dienst"));
    if (!dienst.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    await dienste.loeschen(c.var.personId, dienst.data);
    return c.json<Modellseite>(await seite());
  });

  // Ticket 279: Die Zustimmung des Administrators. Die Antwort kommt sofort, das Einbetten läuft im Hintergrund.
  routen.post("/admin/einbetten", async (c) => {
    einbetten.starten();
    return c.json<Modellseite>(await seite(), 202);
  });

  return routen;
}
