import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "./db/client";
import { idAusPfad, type Angemeldet } from "./http";
import { streakZaehlen } from "./profil";
import {
  blockierenSchema,
  einladungSchema,
  offeneEinladungSchema,
  type Einladung,
  type Fehler,
  type Freund,
  type OffeneEinladung,
} from "../shared/schemas";

/**
 * Freunde, Ticket 39 (04-oberflaeche.md, "Freunde"; 05-transparenz-datenschutz.md, "Sichtbarkeit"). Was eine Person von
 * anderen sieht, holen die Funktionen `freunde_*` der Migration 0074 aus der Datenbank, unter der Person der Sitzung.
 * Sie entscheiden, wer wen sieht und welche Zahlen; hier steht nur, wie die Zahlen in die Antwort kommen.
 */

/** Gespeichert ist nur der Hash des Links. Wer die Datenbank liest, kann damit keine Einladung annehmen. */
function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}


export function freundeRouten({ db, zeitzone }: { db: Datenbank; zeitzone: string }) {
  const geschuetzt = new Hono<Angemeldet>();

  geschuetzt.post("/freunde/einladungen", async (c) => {
    const token = randomBytes(24).toString("base64url");
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT id, gueltig_bis FROM freunde_einladung_anlegen(${tokenHash(token)})`)).rows[0],
    );
    const e = z.object({ id: z.string(), gueltig_bis: z.coerce.date() }).parse(zeile);
    return c.json<Einladung>(einladungSchema.parse({ id: e.id, token, gueltigBis: e.gueltig_bis.toISOString() }), 201);
  });

  geschuetzt.get("/freunde/einladungen", async (c) => {
    const zeilen = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT id, gueltig_bis FROM freunde_einladungen_offen()`)).rows,
    );
    const liste = z.array(z.object({ id: z.string(), gueltig_bis: z.coerce.date() })).parse(zeilen);
    return c.json<OffeneEinladung[]>(liste.map((e) => offeneEinladungSchema.parse({ id: e.id, gueltigBis: e.gueltig_bis.toISOString() })));
  });

  geschuetzt.delete("/freunde/einladungen/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT freunde_einladung_widerrufen(${id}::uuid) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  geschuetzt.get("/einladung/:token", async (c) => {
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT freunde_einladung_vorschau(${tokenHash(c.req.param("token"))}) AS benutzername`)).rows[0],
    );
    const { benutzername } = z.object({ benutzername: z.string().nullable() }).parse(zeile);
    if (benutzername === null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json({ benutzername });
  });

  geschuetzt.post("/einladung/:token", async (c) => {
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT freunde_einladung_annehmen(${tokenHash(c.req.param("token"))}) AS ergebnis`)).rows[0],
    );
    const { ergebnis } = z.object({ ergebnis: z.enum(["bestaetigt", "ungueltig", "eigene", "verbunden"]) }).parse(zeile);
    if (ergebnis === "bestaetigt") return c.body(null, 204);
    if (ergebnis === "ungueltig") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Fehler>({ code: ergebnis === "eigene" ? "eigene_einladung" : "schon_verbunden" }, 409);
  });

  geschuetzt.get("/freunde", async (c) => {
    const { heute, zeilen } = await alsPerson(db, c.var.personId, async (tx) => ({
      heute: z
        .object({ heute: z.iso.date() })
        .parse((await tx.execute(sql`SELECT to_char(now() AT TIME ZONE ${zeitzone}, 'YYYY-MM-DD') AS heute`)).rows[0]).heute,
      zeilen: (await tx.execute(sql`SELECT benutzername, lerntage, xp_tage, ziel_erreicht FROM freunde_zahlen(${zeitzone})`)).rows,
    }));
    const liste = z
      .array(z.object({ benutzername: z.string(), lerntage: z.array(z.iso.date()), xp_tage: z.array(z.number()).length(14), ziel_erreicht: z.boolean() }))
      .parse(zeilen);
    return c.json<Freund[]>(
      liste.map((f) => ({
        benutzername: f.benutzername,
        streak: streakZaehlen(new Set(f.lerntage), heute),
        xpWoche: f.xp_tage.slice(7).reduce((a, b) => a + b, 0),
        xpTage: f.xp_tage,
        zielErreicht: f.ziel_erreicht,
      })),
    );
  });

  geschuetzt.post("/blockieren", async (c) => {
    const eingabe = blockierenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT freunde_blockieren(${eingabe.data.benutzername}) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  // Ticket 182: Wer blockiert hat, sieht die Liste und nimmt es zurück. Die Freundschaft kommt dabei nicht zurück.
  geschuetzt.get("/blockiert", async (c) => {
    const zeilen = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT freunde_blockierte AS benutzername FROM freunde_blockierte()`)).rows,
    );
    return c.json<string[]>(z.array(z.object({ benutzername: z.string() })).parse(zeilen).map((b) => b.benutzername));
  });

  geschuetzt.delete("/blockiert/:benutzername", async (c) => {
    const zeile = await alsPerson(db, c.var.personId, async (tx) =>
      (await tx.execute(sql`SELECT freunde_entblocken(${c.req.param("benutzername")}) AS ok`)).rows[0],
    );
    if (!z.object({ ok: z.boolean() }).parse(zeile).ok) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  return geschuetzt;
}
