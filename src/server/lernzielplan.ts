// Ticket 168 und 218: Die Person bearbeitet den Plan der Lernziele auf der Themenseite, wie im Mockup: Pfeile setzen und
// entfernen, Schritte ändern, "Vorschlag von Turny" setzt zurück. Es ist der gemeinsame Plan von Person und Turny,
// nach dem Turny neue Sessions plant (entschieden am 16.12.2026 vom Gründer), siehe `themenplan.ts`.
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { lernziel, thema } from "./db/schema";
import { idAusPfad, type Angemeldet } from "./http";
import { aufVorschlag, personSetzt, themenplanLesen } from "./themenplan";
import { lernzielplanSchema, type Fehler, type Themenplan } from "../shared/schemas";

/** Ob das Thema für die Person sichtbar ist. */
async function themaDa(tx: AppDb, themaId: string): Promise<boolean> {
  const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
  return t !== undefined;
}

/** Der Plan als Antwort der API. */
async function antwort(tx: AppDb, themaId: string): Promise<Themenplan> {
  const { plan, wieVorschlag } = await themenplanLesen(tx, themaId);
  return { ...plan, wieVorschlag };
}

export function lernzielplanRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();
  const pfad = "/themen/:id/lernzielplan";

  routen.get(pfad, async (c) => {
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ergebnis = await alsPerson(db, c.var.personId, async (tx) => ((await themaDa(tx, themaId)) ? antwort(tx, themaId) : null));
    if (!ergebnis) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Themenplan>(ergebnis);
  });

  // Speichert den ganzen Plan. Jede Lernziel-ID muss zum Thema gehören.
  routen.put(pfad, async (c) => {
    const { personId } = c.var;
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = lernzielplanSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const plan = eingabe.data;
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      if (!(await themaDa(tx, themaId))) return "nicht_gefunden" as const;
      const ids = new Set(
        (await tx.select({ id: lernziel.id }).from(lernziel).where(eq(lernziel.themaId, themaId))).map((l) => l.id),
      );
      const genannt = [...Object.keys(plan.schritte), ...plan.pfeile.flatMap((p) => [p.von, p.nach])];
      if (!genannt.every((id) => ids.has(id))) return "ungueltige_eingabe" as const;
      await personSetzt(tx, personId, themaId, plan);
      return antwort(tx, themaId);
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "ungueltige_eingabe") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.json<Themenplan>(ergebnis);
  });

  // "Vorschlag von Turny": zurück zu Turnys letztem eigenen Vorschlag.
  routen.delete(pfad, async (c) => {
    const { personId } = c.var;
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      if (!(await themaDa(tx, themaId))) return null;
      await aufVorschlag(tx, personId, themaId);
      return antwort(tx, themaId);
    });
    if (!ergebnis) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Themenplan>(ergebnis);
  });

  return routen;
}
