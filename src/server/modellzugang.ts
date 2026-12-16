import { Hono } from "hono";
import { modellzugangSpeichernSchema, type Fehler, type Modellzugang } from "../shared/schemas";
import { SchluesselAbgelehnt, type EigenerSchluessel } from "./eigener-schluessel";
import type { Angemeldet } from "./http";

/**
 * GET, PUT und DELETE /api/modellzugang: der Modellzugang der Person in den Einstellungen (ADR 0007, Ticket 51).
 * PUT speichert einen eigenen Schlüssel erst nach einem erfolgreichen Prüfaufruf, DELETE schaltet zurück auf "Modell von
 * turned".
 */
export function modellzugangRouten(eigenerSchluessel: EigenerSchluessel) {
  const routen = new Hono<Angemeldet>();

  routen.get("/modellzugang", async (c) => c.json<Modellzugang>(await eigenerSchluessel.lesen(c.var.personId)));

  routen.put("/modellzugang", async (c) => {
    const eingabe = modellzugangSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    try {
      return c.json<Modellzugang>(await eigenerSchluessel.speichern(c.var.personId, eingabe.data));
    } catch (fehler) {
      if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
      throw fehler;
    }
  });

  routen.delete("/modellzugang", async (c) => c.json<Modellzugang>(await eigenerSchluessel.loeschen(c.var.personId)));

  return routen;
}
