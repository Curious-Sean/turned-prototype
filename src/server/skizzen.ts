import { dateiseite } from "../shared/seitenbereich";
import { Hono } from "hono";
import { z } from "zod";
import { bodyLimit } from "hono/body-limit";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { dokument, nachricht, nebenfrage, ordner, session, skizze } from "./db/schema";
import { eingabeLesen, type Angemeldet, idPflicht } from "./http";
import { markdownMitSkizzeErneuern, stehtInNotiz } from "./notizen";
import { ordnerPasst } from "./ordner";
import { ausPapierkorbHolen, inPapierkorbLegen, loeschenAntwort, mitPapierkorb } from "./papierkorb";
import {
  skizzeEinordnenSchema,
  skizzeSzeneSchema,
  skizzeTitelSchema,
  type Fehler,
  type Skizze,
  type SkizzeImBaum,
  type SkizzeKurz,
  type SkizzeSzene,
} from "../shared/schemas";

/** Grösste Anfrage mit einer Skizze: Szene und PNG zusammen. Eingefügte Fotos machen eine Szene gross. Startwert ohne Evidenz. */
const GROESSTE_SKIZZE_BYTES = 20 * 1024 * 1024;

/**
 * Längste Kante des PNGs in Pixeln. Grössere Bilder verkleinert Anthropic vor dem Lesen selbst, laut
 * platform.claude.com/docs/en/build-with-claude/vision, "Evaluate image size". Die Oberfläche exportiert darum höchstens
 * so gross. In der Testkonversation hatte eine Skizze 23637 × 7962 Pixel, das Modell las sie erst nach dem Verkleinern.
 */
export const LAENGSTE_KANTE = 1568;

/**
 * Skizzen der Person (Ticket 24, 02-datenmodell.md "skizze"). Row-Level Security lässt nur Skizzen der Person durch,
 * die in `personId` steht. Die Anmeldung prüft der Webserver davor, er hängt diese Wege unter /api ein.
 */
export function skizzenRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  // Inhalte, Skizzen (Ticket 102): Skizzen unter Skizzen, neueste zuerst. Ticket 105: Die Skizze einer Seite liegt im
  // Baum, wo ihr Dokument liegt; der Ort folgt so jedem Verschieben des Dokuments.
  routen.get("/skizzen", async (c) => {
    const liste = await alsPerson(db, c.var.personId, (tx) =>
      tx
        .select({
          id: skizze.id,
          titel: skizze.titel,
          dokumentId: dokument.id,
          themaId: dokument.themaId,
          // Ticket 577: Ein Dokument mit Thema liegt in keinem Ordner, dann gilt der Ordner der Skizze in diesem Thema.
          ordnerId: sql<string | null>`coalesce(${dokument.ordnerId}, ${ordner.id})`,
          sessionId: dokument.sessionId,
        })
        .from(skizze)
        .leftJoin(dokument, eq(dokument.id, skizze.dokumentId))
        .leftJoin(ordner, and(eq(ordner.id, skizze.ordnerId), eq(ordner.themaId, dokument.themaId)))
        .where(eq(skizze.unterSkizzen, true))
        .orderBy(desc(skizze.angelegtAm), desc(skizze.id)),
    );
    return c.json<SkizzeImBaum[]>(
      liste.map(({ id, titel, dokumentId, themaId, ordnerId, sessionId }) => ({
        id,
        titel,
        ort: dokumentId === null ? null : { themaId, ordnerId, sessionId },
      })),
    );
  });

  // Ticket 135: "Frühere Skizzen" auf der Zeichenfläche einer Antwort. Nur Skizzen, die die Person in dieser Session als
  // Antwort schickte, die neueste zuerst. `skizze` kennt keine Session, die Nachricht mit der Skizze nennt sie. Eine
  // Skizze aus einer Notiz steht an keiner Antwort; die Bedingung auf `unter_skizzen` hält das auch bei einem Fehler.
  routen.get("/sessions/:id/skizzen", async (c) => {
    const sessionId = idPflicht(c);
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const [gefunden] = await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId));
      if (!gefunden) return null;
      return tx
        .select({ id: skizze.id, titel: skizze.titel })
        .from(nachricht)
        .innerJoin(skizze, eq(skizze.id, nachricht.skizzeId))
        .where(and(eq(nachricht.sessionId, sessionId), eq(nachricht.rolle, "person"), eq(skizze.unterSkizzen, false)))
        .orderBy(desc(nachricht.nr));
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<SkizzeKurz[]>(liste);
  });

  const groesse = bodyLimit({ maxSize: GROESSTE_SKIZZE_BYTES, onError: (c) => c.json<Fehler>({ code: "datei_zu_gross" }, 413) });

  // Eine neue Skizze als multipart/form-data: `szene` als JSON, `bild` als PNG, `titel` freiwillig. Ticket 102:
  // `unterSkizzen` "true" legt sie unter Inhalte, Skizzen ab.
  routen.post("/skizzen", groesse, async (c) => {
    const formular = await c.req.parseBody().catch(() => null);
    const gelesen = await skizzeAusFormular(formular);
    if ("code" in gelesen) return c.json<Fehler>({ code: gelesen.code }, 400);
    const unterSkizzen = formular?.unterSkizzen === "true";
    const seite = seiteAusFormular(formular);
    if (seite === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { personId } = c.var;
    const neu = await alsPerson(db, personId, async (tx) => {
      // Ticket 105: Nur ein eigenes PDF und nur eine Seite, die es hat. Die Skizze einer Seite liegt unter Skizzen.
      if (seite) {
        const [d] = await tx
          .select({ ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten, seitenzahl: dokument.seitenzahl })
          .from(dokument)
          .where(and(eq(dokument.id, seite.dokumentId), eq(dokument.art, "pdf")));
        if (!d) return "nicht_gefunden" as const;
        if (dateiseite(d, seite.seite) === null) return "ungueltige_eingabe" as const;
      }
      const [zeile] = await tx
        .insert(skizze)
        .values({ personId, ...gelesen, unterSkizzen: unterSkizzen || seite !== null, ...(seite ?? {}) })
        .returning({ id: skizze.id });
      return zeile;
    });
    if (neu === "nicht_gefunden") return c.json<Fehler>({ code: neu }, 404);
    if (neu === "ungueltige_eingabe") return c.json<Fehler>({ code: neu }, 400);
    if (!neu) throw new Error("Skizze nicht gespeichert");
    return c.json<Pick<Skizze, "id">>({ id: neu.id }, 201);
  });

  // Ticket 131: Bearbeiten in einer Notiz überschreibt die Skizze, Felder wie beim Anlegen. Das Markdown jeder Notiz mit
  // ihr folgt dem neuen Titel. Row-Level Security lässt nur
  // Skizzen unter Skizzen ohne Antwort durch, die Skizze einer Antwort ändert sich nie. Sonst 404.
  routen.put("/skizzen/:id", groesse, async (c) => {
    const id = idPflicht(c);
    const gelesen = await skizzeAusFormular(await c.req.parseBody().catch(() => null));
    if ("code" in gelesen) return c.json<Fehler>({ code: gelesen.code }, 400);
    const geaendert = await alsPerson(db, c.var.personId, async (tx) => {
      const [zeile] = await tx
        .update(skizze)
        .set({ ...gelesen, geaendertAm: sql`now()` })
        .where(eq(skizze.id, id))
        .returning({ id: skizze.id });
      if (zeile) await markdownMitSkizzeErneuern(tx, zeile.id);
      return zeile;
    });
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Pick<Skizze, "id">>({ id: geaendert.id });
  });

  // Ticket 577: legt die Skizze einer Seite in einen Ordner des Themas, in dem ihr Dokument liegt, mit null direkt ins Thema.
  routen.patch("/skizzen/:id/ordner", async (c) => {
    const id = idPflicht(c);
    const { ordnerId } = await eingabeLesen(c, skizzeEinordnenSchema);
    const gelegt = await alsPerson(db, c.var.personId, async (tx) => {
      const [ort] = await tx
        .select({ themaId: dokument.themaId })
        .from(skizze)
        .innerJoin(dokument, eq(dokument.id, skizze.dokumentId))
        .where(eq(skizze.id, id));
      if (!ort?.themaId || (ordnerId !== null && !(await ordnerPasst(tx, ordnerId, ort.themaId)))) return false;
      return (await tx.update(skizze).set({ ordnerId }).where(eq(skizze.id, id)).returning({ id: skizze.id })).length > 0;
    });
    return gelegt ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // Ticket 36: "Speichern" an einer Skizze aus einer Antwort legt eine Kopie unter Skizzen ab. Die Skizze der Antwort
  // bleibt unverändert; nur die Kopie lässt sich in Notizen einfügen und dort überschreiben (Ticket 131).
  routen.post("/skizzen/:id/speichern", async (c) => {
    const id = idPflicht(c);
    const { personId } = c.var;
    // Liegt die Skizze schon unter Skizzen oder gibt es ihre Kopie schon, bleibt es bei dieser: 200 statt 201.
    const kopie = await alsPerson(db, personId, async (tx) => {
      const [vorlage] = await tx
        .select({ titel: skizze.titel, szene: skizze.szene, vorschau: skizze.vorschau, unterSkizzen: skizze.unterSkizzen })
        .from(skizze)
        .where(eq(skizze.id, id));
      if (!vorlage) return null;
      if (vorlage.unterSkizzen) return { id, neu: false };
      // Ticket 99: Nahm die Person das Speichern zurück, liegt die Kopie im Papierkorb. Ein neues Speichern holt sie zurück.
      await ausPapierkorbHolen(tx, "skizze", eq(skizze.kopieVon, id));
      const [neu] = await tx
        .insert(skizze)
        .values({ personId, titel: vorlage.titel, szene: vorlage.szene, vorschau: vorlage.vorschau, unterSkizzen: true, kopieVon: id })
        .onConflictDoNothing({ target: skizze.kopieVon })
        .returning({ id: skizze.id });
      if (neu) return { id: neu.id, neu: true };
      const [alt] = await tx.select({ id: skizze.id }).from(skizze).where(eq(skizze.kopieVon, id));
      return alt ? { id: alt.id, neu: false } : null;
    });
    if (!kopie) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Pick<Skizze, "id">>({ id: kopie.id }, kopie.neu ? 201 : 200);
  });

  // Ticket 157: Der zweite Klick auf "Unter Skizzen speichern" nimmt es zurück und legt die Kopie in den Papierkorb
  // (Ticket 99). `:id` ist die Skizze der Antwort, sie bleibt. Vorher warnt die Oberfläche in zwei Fällen, der Server meldet sie mit 409:
  // `in_notiz`, wenn die Kopie in einer Notiz steht, `geaendert`, wenn Titel oder Zeichnung von der Antwort abweichen.
  // Mit `?bestaetigt=1` hat die Person die Warnung bestätigt.
  routen.delete("/skizzen/:id/speichern", async (c) => {
    const id = idPflicht(c);
    const bestaetigt = c.req.query("bestaetigt") === "1";
    const ergebnis = await alsPerson(db, c.var.personId, async (tx) => {
      const vorlage = alias(skizze, "vorlage");
      const [kopie] = await tx
        .select({
          id: skizze.id,
          gleich: sql<boolean>`${skizze.titel} = ${vorlage.titel} AND ${skizze.szene} = ${vorlage.szene}`,
        })
        .from(skizze)
        .innerJoin(vorlage, eq(vorlage.id, skizze.kopieVon))
        .where(eq(skizze.kopieVon, id))
        .for("update", { of: skizze });
      if (!kopie) return "nicht_gefunden" as const;
      if (!bestaetigt) {
        if (await stehtInNotiz(tx, kopie.id)) return "in_notiz" as const;
        if (!kopie.gleich) return "geaendert" as const;
      }
      // Notizen mit der Kopie zeigen sie nicht mehr, ihr Markdown folgt (in `inPapierkorbLegen`).
      await inPapierkorbLegen(tx, "skizze", kopie.id);
      return "geloescht" as const;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis !== "geloescht") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.body(null, 204);
  });

  // Ticket 99: Löschen legt eine Skizze unter Skizzen in den Papierkorb. Die Skizze einer Antwort bleibt beim Gespräch,
  // dafür sorgt die Row-Level Security (Regel skizze_nur_aus_notizen).
  routen.delete("/skizzen/:id", (c) => loeschenAntwort(c, db, "skizze"));

  routen.get("/skizzen/:id", async (c) => {
    const id = idPflicht(c);
    const gelesen = await alsPerson(db, c.var.personId, async (tx) => {
      const [gefunden] = await tx
        .select({ id: skizze.id, titel: skizze.titel, szene: skizze.szene, dokumentId: skizze.dokumentId, seite: skizze.seite })
        .from(skizze)
        .where(eq(skizze.id, id));
      if (!gefunden?.dokumentId) return gefunden && { gefunden, pdf: undefined };
      const dokumentId = gefunden.dokumentId;
      // Ticket 197: Auch ein Dokument im Papierkorb, damit der Link "Im Papierkorb" mit "Wiederherstellen" zeigt.
      const [pdf] = await mitPapierkorb(tx, () =>
        tx.select({ dateiname: dokument.dateiname, geloeschtAm: dokument.geloeschtAm }).from(dokument).where(eq(dokument.id, dokumentId)),
      );
      return { gefunden, pdf };
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { gefunden, pdf } = gelesen;
    const { dokumentId, seite, ...rest } = gefunden;
    // Ticket 105: die Seite, deren Bild die Skizze trägt, für den Link im Skizzeneditor.
    if (dokumentId === null || seite === null || !pdf) return c.json<Skizze>(rest);
    return c.json<Skizze>({ ...rest, seite: { dokumentId, dateiname: pdf.dateiname, seite, ...(pdf.geloeschtAm ? { imPapierkorb: true as const } : {}) } });
  });

  routen.get("/skizzen/:id/bild", async (c) => {
    const id = idPflicht(c);
    const [gefunden] = await alsPerson(db, c.var.personId, (tx) =>
      tx
        .select({
          vorschau: skizze.vorschau,
          unterSkizzen: skizze.unterSkizzen,
          fassung: sql<string>`(extract(epoch from ${skizze.geaendertAm}) * 1000000)::bigint::text`,
        })
        .from(skizze)
        .where(eq(skizze.id, id)),
    );
    if (!gefunden) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const kopf = { "content-type": "image/png", "x-content-type-options": "nosniff" };
    // Die Skizze einer Antwort ändert sich nie, der Browser der Person behält sie einen Tag. Ticket 131: Eine Skizze unter
    // Skizzen überschreibt das Bearbeiten. Der Browser fragt darum jedes Mal mit der Fassung nach und bekommt 304,
    // solange sie gilt.
    if (!gefunden.unterSkizzen) return c.body(gefunden.vorschau, 200, { ...kopf, "cache-control": "private, max-age=86400" });
    const marke = `"${gefunden.fassung}"`;
    const zwischenspeicher = { etag: marke, "cache-control": "private, no-cache" };
    if (c.req.header("if-none-match") === marke) return c.body(null, 304, zwischenspeicher);
    return c.body(gefunden.vorschau, 200, { ...kopf, ...zwischenspeicher });
  });

  return routen;
}

/**
 * Das PNG einer Skizze, die die Person mit einer Eingabe schickt (Tickets 24 und 264). Row-Level Security zeigt fremde
 * nicht. Ticket 131: Sie ist neu gezeichnet oder eingefügt, also nicht unter Skizzen und noch an keiner Nachricht und
 * keiner Nebenfrage. Sonst null.
 */
export async function neueSkizzeLesen(tx: AppDb, id: string): Promise<{ id: string; png: Uint8Array } | null> {
  const [gefunden] = await tx
    .select({ id: skizze.id, png: skizze.vorschau })
    .from(skizze)
    .leftJoin(nachricht, or(eq(nachricht.skizzeId, skizze.id), sql`${skizze.id} = ANY(${nachricht.weitereSkizzen})`))
    .leftJoin(
      nebenfrage,
      or(
        eq(nebenfrage.skizzeId, skizze.id),
        eq(nebenfrage.gedankeSkizzeId, skizze.id),
        sql`${skizze.id} = ANY(${nebenfrage.weitereSkizzen})`,
        sql`${skizze.id} = ANY(${nebenfrage.gedankeWeitereSkizzen})`,
      ),
    )
    .where(and(eq(skizze.id, id), eq(skizze.unterSkizzen, false), isNull(nachricht.id), isNull(nebenfrage.id)));
  return gefunden ?? null;
}

/** Die Bilder einer Eingabe: `erste` steht in `skizze_id`, `weitere` in `weitere_skizzen`. */
export interface Eingabebilder {
  erste: { id: string; png: Uint8Array } | null;
  weitere: { id: string; png: Uint8Array }[];
}

/**
 * Alle Bilder einer Eingabe, geprüft wie `neueSkizzeLesen` (Ticket 278). null, wenn eines nicht neu ist, doppelt
 * vorkommt oder weitere Bilder ohne erstes kommen.
 */
export async function eingabebilderLesen(tx: AppDb, skizzeId: string | null, weitereIds: string[]): Promise<Eingabebilder | null> {
  if (skizzeId === null) return weitereIds.length === 0 ? { erste: null, weitere: [] } : null;
  if (new Set([skizzeId, ...weitereIds]).size !== weitereIds.length + 1) return null;
  const erste = await neueSkizzeLesen(tx, skizzeId);
  if (!erste) return null;
  const weitere: Eingabebilder["weitere"] = [];
  for (const id of weitereIds) {
    const bild = await neueSkizzeLesen(tx, id);
    if (!bild) return null;
    weitere.push(bild);
  }
  return { erste, weitere };
}

/** Die PNGs der Skizzen `ids` in dieser Reihenfolge. Gelöschte fehlen. */
export async function skizzenPngs(tx: AppDb, ids: string[]): Promise<{ id: string; png: Uint8Array }[]> {
  if (ids.length === 0) return [];
  const zeilen = await tx.select({ id: skizze.id, png: skizze.vorschau }).from(skizze).where(inArray(skizze.id, ids));
  return ids.flatMap((id) => zeilen.filter((z) => z.id === id));
}

/** Titel, Szene und PNG aus dem Formular einer Skizze, geprüft. Sonst der Fehlercode für 400. */
async function skizzeAusFormular(
  formular: Record<string, unknown> | null,
): Promise<{ titel: string; szene: SkizzeSzene; vorschau: Uint8Array<ArrayBuffer> } | { code: Fehler["code"] }> {
  const bild = formular?.bild;
  const szeneText = formular?.szene;
  if (!(bild instanceof File) || typeof szeneText !== "string") return { code: "ungueltige_eingabe" };
  const szene = skizzeSzeneSchema.safeParse(jsonLesen(szeneText));
  const titel = skizzeTitelSchema.safeParse(typeof formular?.titel === "string" ? formular.titel : "");
  if (!szene.success || !titel.success) return { code: "ungueltige_eingabe" };
  const vorschau = new Uint8Array(await bild.arrayBuffer());
  const groesse = pngGroesse(vorschau);
  if (!groesse) return { code: "format_unbekannt" };
  if (Math.max(groesse.breite, groesse.hoehe) > LAENGSTE_KANTE) return { code: "bild_zu_gross" };
  return { titel: titel.data, szene: szene.data, vorschau };
}

/**
 * Ticket 105: Dokument und Seite aus dem Formular von "Seite skizzieren". null: keine Seite angegeben. "ungueltig": nur
 * eins von beiden oder keine Seitenzahl ab 1.
 */
function seiteAusFormular(formular: Record<string, unknown> | null): { dokumentId: string; seite: number } | null | "ungueltig" {
  const dokumentId = formular?.dokumentId;
  const seite = formular?.seite;
  if (dokumentId === undefined && seite === undefined) return null;
  const id = z.uuid().safeParse(dokumentId);
  const nr = z.coerce.number().int().min(1).safeParse(seite);
  if (!id.success || !nr.success || typeof seite !== "string") return "ungueltig";
  return { dokumentId: id.data, seite: nr.data };
}

function jsonLesen(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const PNG_SIGNATUR = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Breite und Höhe aus dem Kopf eines PNGs. null: kein PNG. */
function pngGroesse(daten: Uint8Array): { breite: number; hoehe: number } | null {
  const istPng = PNG_SIGNATUR.every((b, i) => daten[i] === b);
  // Das erste Stück eines PNGs ist IHDR, mit Breite und Höhe ab Byte 16.
  const ihdr = String.fromCharCode(...daten.subarray(12, 16)) === "IHDR";
  if (!istPng || !ihdr || daten.length < 24) return null;
  const sicht = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  return { breite: sicht.getUint32(16), hoehe: sicht.getUint32(20) };
}
