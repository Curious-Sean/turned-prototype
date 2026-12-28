import { Hono } from "hono";
import { asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { ordner, person } from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import { idAusPfad, istFremdschluesselFehler, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { dateiname, notizenAlsBaum } from "./notiz-export";
import { ordnerInPapierkorbLegen } from "./papierkorb";
import { zipPacken } from "./zip";
import { uebersetzen } from "../shared/woerterbuch";
import { ordnerAendernSchema, ordnerAnlegenSchema, ordnerReihenfolgeSchema, type Fehler, type Ordner, type ThemenOrdner } from "../shared/schemas";

const SPALTEN = { id: ordner.id, name: ordner.name, oberordnerId: ordner.oberordnerId };

const REIHENFOLGE = [asc(ordner.reihenfolge), asc(ordner.angelegtAm), asc(ordner.id)];

/** Alle gewöhnlichen Ordner der Person in ihrer Reihenfolge. Row-Level Security lässt nur ihre eigenen durch. */
export function ordnerLesen(tx: AppDb): Promise<Ordner[]> {
  return tx.select(SPALTEN).from(ordner).where(isNull(ordner.themaId)).orderBy(...REIHENFOLGE);
}

/** Ticket 577: die Ordner innerhalb der Themen der Person, in ihrer Reihenfolge. */
export async function themenOrdnerLesen(tx: AppDb): Promise<ThemenOrdner[]> {
  const zeilen = await tx.select({ ...SPALTEN, themaId: ordner.themaId }).from(ordner).where(isNotNull(ordner.themaId)).orderBy(...REIHENFOLGE);
  return zeilen.flatMap(({ themaId, ...o }) => (themaId === null ? [] : [{ ...o, themaId }]));
}

/**
 * Ticket 577: ob die Person diesen Ordner hat und er in diesem Thema liegt, bei `themaId` null in keinem. Dieselbe Regel
 * hält die Datenbank mit dem Trigger `ordner_im_selben_thema`.
 */
export async function ordnerPasst(tx: AppDb, ordnerId: string, themaId: string | null): Promise<boolean> {
  const [o] = await tx.select({ themaId: ordner.themaId }).from(ordner).where(eq(ordner.id, ordnerId));
  return o !== undefined && o.themaId === themaId;
}

/**
 * Ordner der Person (02-datenmodell.md, "Ordnung"): anlegen, umbenennen, verschieben und ordnen. Seit Ticket 98 beliebig
 * tief verschachtelt. Ein Oberordner, den es für die Person nicht gibt, gibt 404: Der Fremdschlüssel nennt person_id mit.
 * Ticket 577: ebenso ein Oberordner in einem anderen Thema, den weist der Trigger `ordner_im_selben_thema` ab.
 */
export function ordnerRouten({ db, ablage }: { db: Datenbank; ablage: Ablage }) {
  const routen = new Hono<Angemeldet>();

  routen.post("/ordner", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, ordnerAnlegenSchema);
    const neu = await mitOrdnerPruefung(() =>
      alsPerson(db, personId, async (tx) => {
        const [zeile] = await tx
          .insert(ordner)
          // Ans Ende: Row-Level Security lässt nur die eigenen Ordner zählen. Legen zwei Anfragen zugleich an,
          // können zwei Ordner dieselbe Zahl bekommen. Dann entscheidet beim Lesen der Zeitpunkt des Anlegens,
          // bis die Person umsortiert. PUT /ordner/reihenfolge vergibt die Zahlen 1 bis n neu.
          .values({
            personId,
            name: eingabe.name,
            oberordnerId: eingabe.oberordnerId,
            themaId: eingabe.themaId,
            reihenfolge: sql`(SELECT coalesce(max(${ordner.reihenfolge}), 0) + 1 FROM ${ordner})`,
          })
          .returning(SPALTEN);
        if (!zeile) throw new Error("Ordner nicht gespeichert");
        return zeile;
      }),
    );
    if (neu === FEHLT) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Ordner>(neu, 201);
  });

  // Setzt die Reihenfolge aller gewöhnlichen Ordner der Person oder aller Ordner eines Themas (Ticket 577) in einem
  // Schritt. Die Liste nennt genau diese Ordner, jeden einmal.
  // Ein Ordner, den es für die Person nicht gibt, gibt 404 wie beim Umbenennen. Fehlt einer, ändert sich nichts.
  // "Als MD und PNG herunterladen" (Ticket 98, Text aus Ticket 195): der Ordner als ZIP mit seinen Unterordnern, Themen und eigenen Notizen,
  // jede Notiz wie "Als MD und PNG". Das ZIP heisst wie der Ordner, darin liegt sein Inhalt.
  routen.get("/ordner/:id/obsidian", async (c) => {
    const id = idPflicht(c);
    const { personId } = c.var;
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const [o] = await tx.select({ name: ordner.name }).from(ordner).where(eq(ordner.id, id));
      if (!o) return null;
      const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
      const dateien = await notizenAlsBaum(tx, ablage, personId, id, uebersetzen(p?.sprache ?? "de", "notiz.unbenannt"));
      return dateien && { name: dateiname(o.name) || "Ordner", dateien };
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(zipPacken(gelesen.dateien), 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="ordner.zip"; filename*=UTF-8''${encodeURIComponent(`${gelesen.name}.zip`)}`,
    });
  });

  routen.put("/ordner/reihenfolge", async (c) => {
    const { ids } = await eingabeLesen(c, ordnerReihenfolgeSchema);
    const ergebnis = await alsPerson(db, c.var.personId, async (tx) => {
      // Row-Level Security lässt nur die eigenen Ordner durch. FOR UPDATE hält gleichzeitiges Umsortieren an.
      const themaVon = new Map((await tx.select({ id: ordner.id, themaId: ordner.themaId }).from(ordner).for("update")).map((o) => [o.id, o.themaId]));
      if (ids.some((id) => !themaVon.has(id))) return "nicht_gefunden" as const;
      const thema = themaVon.get(ids[0] ?? "") ?? null;
      const erwartet = [...themaVon.values()].filter((t) => t === thema).length;
      if (ids.length !== erwartet || ids.some((id) => themaVon.get(id) !== thema)) return "ungueltige_eingabe" as const;
      for (const [stelle, id] of ids.entries()) {
        await tx.update(ordner).set({ reihenfolge: stelle + 1 }).where(eq(ordner.id, id));
      }
      return "geordnet" as const;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "ungueltige_eingabe") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.body(null, 204);
  });

  // Umbenennen, verschieben oder beides. Drizzle lässt Felder mit undefined weg, so ändert sich nur, was die Anfrage nennt.
  routen.patch("/ordner/:id", async (c) => {
    const id = idPflicht(c);
    const { name, oberordnerId } = await eingabeLesen(c, ordnerAendernSchema);
    const ergebnis = await mitOrdnerPruefung(() =>
      alsPerson(db, c.var.personId, async (tx): Promise<Ordner | "nicht_gefunden" | "ordner_in_sich_selbst"> => {
        if (oberordnerId) {
          // Zwei gleichzeitige Verschiebungen könnten zusammen einen Kreis schliessen, A in B und B in A. Die Sperre
          // reiht sie hintereinander; die zweite sieht dann den Kreis.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ordner-baum:${c.var.personId}`}, 0))`);
          if (await liegtIn(tx, oberordnerId, id)) return "ordner_in_sich_selbst";
        }
        const [zeile] =
          name === undefined && oberordnerId === undefined
            ? await tx.select(SPALTEN).from(ordner).where(eq(ordner.id, id))
            : await tx.update(ordner).set({ name, oberordnerId }).where(eq(ordner.id, id)).returning(SPALTEN);
        return zeile ?? "nicht_gefunden";
      }),
    );
    if (ergebnis === FEHLT || ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "ordner_in_sich_selbst") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.json<Ordner>(ergebnis);
  });

  // Ticket 190: legt den Ordner samt Inhalt in den Papierkorb. Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  routen.delete("/ordner/:id", async (c) => {
    const id = idAusPfad(c);
    const gelegt = id !== null && (await alsPerson(db, c.var.personId, (tx) => ordnerInPapierkorbLegen(tx, id)));
    return gelegt ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  return routen;
}

/** True, wenn Ordner `id` gleich `vorfahr` ist oder irgendwo darunter liegt. */
async function liegtIn(tx: AppDb, id: string, vorfahr: string): Promise<boolean> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    WITH RECURSIVE kette AS (
      SELECT id, oberordner_id FROM ${ordner} WHERE id = ${id}
      UNION
      SELECT o.id, o.oberordner_id FROM ${ordner} o JOIN kette k ON o.id = k.oberordner_id
    )
    SELECT id FROM kette WHERE id = ${vorfahr}`);
  return rows.length > 0;
}

/** Nennt `arbeit` einen Ordner, den es für die Person nicht gibt, kommt `FEHLT` statt des Fehlers. */
const FEHLT = Symbol("ordner_fehlt");
async function mitOrdnerPruefung<T>(arbeit: () => Promise<T>): Promise<T | typeof FEHLT> {
  try {
    return await arbeit();
  } catch (fehler) {
    if (istFremdschluesselFehler(fehler)) return FEHLT;
    throw fehler;
  }
}
