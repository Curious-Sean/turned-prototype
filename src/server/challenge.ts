import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "./db/client";
import { idAusPfad, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { challengeAendernSchema, challengeAnlegenSchema, challengeEinladenSchema, challengeLernzielAendernSchema, challengeLernzieleHinzufuegenSchema, type Challenge, type Fehler } from "../shared/schemas";

/** Eine Liste von UUIDs als SQL-Wert vom Typ uuid[]. */
function uuidListe(ids: string[]) {
  return sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  )}]::uuid[]`;
}

/**
 * XP-Challenge, Ticket 39, und Lernziel-Challenge, Ticket 169 (04-oberflaeche.md, "Challenge"). Wer wen sieht und welche
 * Zahlen, entscheiden die Funktionen `challenge_*` der Migrationen 0074, 0114 und 0125 unter der Person der Sitzung, wie bei
 * den Freunden (`freunde.ts`).
 */
export function challengeRouten({ db, zeitzone }: { db: Datenbank; zeitzone: string }) {
  const geschuetzt = new Hono<Angemeldet>();

  geschuetzt.post("/challenges", async (c) => {
    const eingabe = await eingabeLesen(c, challengeAnlegenSchema);
    const e = eingabe;
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (
        await tx.execute(
          "zielXp" in e
            ? sql`SELECT challenge_anlegen(${e.zielXp}::integer, ${e.ende}::date, ${zeitzone}) AS id`
            : sql`SELECT challenge_lernziele_anlegen(${e.name}, ${e.ende}::date, ${uuidListe(e.lernziele)}, ${zeitzone}) AS id`,
        )
      ).rows[0],
    );
    const { id } = z.object({ id: z.string().nullable() }).parse(zeile);
    if (id === null) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return c.json({ id }, 201);
  });

  geschuetzt.get("/challenges", async (c) => {
    const [zeilen, lernzielZeilen] = await alsPerson(db, c.var.personId, async (tx) => [
      (await tx.execute(sql`SELECT * FROM challenge_liste(${zeitzone})`)).rows,
      (await tx.execute(sql`SELECT * FROM challenge_lernziel_liste()`)).rows,
    ]);
    const lernziele = z.array(z.object({ challenge_id: z.string(), id: z.string(), wortlaut: z.string() })).parse(lernzielZeilen);
    const liste = z
      .array(
        z.object({
          id: z.string(),
          art: z.enum(["xp", "lernziele"]),
          ziel_xp: z.number().nullable(),
          name: z.string(),
          beginn: z.string(),
          ende: z.string(),
          eigene: z.boolean(),
          aenderbar: z.boolean(),
          beigetreten: z.boolean(),
          benutzername: z.string(),
          du: z.boolean(),
          xp: z.number().nullable(),
          erreicht: z.number().nullable(),
        }),
      )
      .parse(zeilen);
    const nachId = new Map<string, Challenge>();
    for (const z of liste) {
      const ch = nachId.get(z.id) ?? {
        id: z.id,
        art: z.art,
        zielXp: z.ziel_xp,
        name: z.name,
        beginn: z.beginn,
        ende: z.ende,
        eigene: z.eigene,
        aenderbar: z.aenderbar,
        beigetreten: z.beigetreten,
        lernziele: lernziele.filter((l) => l.challenge_id === z.id).map((l) => ({ id: l.id, wortlaut: l.wortlaut })),
        teilnehmende: [],
      };
      ch.teilnehmende.push({ benutzername: z.benutzername, du: z.du, xp: z.xp, erreicht: z.erreicht });
      nachId.set(z.id, ch);
    }
    return c.json<Challenge[]>([...nachId.values()]);
  });

  // Ticket 273: Nur die anlegende Person, und nur solange keine andere beigetreten ist. Das prüft die Datenbank beim Speichern.
  geschuetzt.patch("/challenges/:id", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, challengeAendernSchema);
    const e = eingabe;
    const [zielXp, name] = "zielXp" in e ? [e.zielXp, null] : [null, e.name];
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_aendern(${id}::uuid, ${zielXp}::integer, ${name}::text, ${e.ende}::date, ${zeitzone}) AS ergebnis`)).rows[0],
    );
    const { ergebnis } = z.object({ ergebnis: z.enum(["geaendert", "nicht_gefunden", "schon_beigetreten", "ungueltig"]) }).parse(zeile);
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "schon_beigetreten") return c.json<Fehler>({ code: "schon_beigetreten" }, 409);
    if (ergebnis === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return c.body(null, 204);
  });

  geschuetzt.post("/challenges/:id/einladen", async (c) => {
    const id = idAusPfad(c);
    const eingabe = challengeEinladenSchema.safeParse(await c.req.json().catch(() => null));
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_einladen(${id}::uuid, ${eingabe.data.benutzername}, ${zeitzone}) AS ergebnis`)).rows[0],
    );
    const { ergebnis } = z.object({ ergebnis: z.enum(["eingeladen", "nicht_gefunden", "kein_freund", "schon_dabei"]) }).parse(zeile);
    if (ergebnis === "eingeladen") return c.body(null, 204);
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Fehler>({ code: ergebnis }, 409);
  });

  geschuetzt.post("/challenges/:id/beitreten", async (c) => {
    const id = idPflicht(c);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_beitreten(${id}::uuid, ${zeitzone}) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  geschuetzt.post("/challenges/:id/austreten", async (c) => {
    const id = idPflicht(c);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_austreten(${id}::uuid) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  // Ticket 169: Nur die erstellende Person ändert die Liste. Die Kopien der Teilnehmenden ändern sich mit.
  geschuetzt.patch("/challenges/:id/lernziele/:lernziel", async (c) => {
    const id = idAusPfad(c);
    const lernziel = z.uuid().safeParse(c.req.param("lernziel"));
    if (!id || !lernziel.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = await eingabeLesen(c, challengeLernzielAendernSchema);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_lernziel_aendern(${id}::uuid, ${lernziel.data}::uuid, ${eingabe.wortlaut}) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  geschuetzt.post("/challenges/:id/lernziele", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, challengeLernzieleHinzufuegenSchema);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_lernziele_hinzufuegen(${id}::uuid, ${uuidListe(eingabe.lernziele)}) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  // Die Kopien bei den Teilnehmenden bleiben. Das letzte Lernziel der Liste bleibt, sonst gäbe es kein Ziel mehr.
  geschuetzt.delete("/challenges/:id/lernziele/:lernziel", async (c) => {
    const id = idAusPfad(c);
    const lernziel = z.uuid().safeParse(c.req.param("lernziel"));
    if (!id || !lernziel.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT challenge_lernziel_entfernen(${id}::uuid, ${lernziel.data}::uuid) AS ergebnis`)).rows[0],
    );
    const { ergebnis } = z.object({ ergebnis: z.enum(["entfernt", "nicht_gefunden", "letztes"]) }).parse(zeile);
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "letztes") return c.json<Fehler>({ code: "letztes_lernziel" }, 409);
    return c.body(null, 204);
  });

  return geschuetzt;
}
