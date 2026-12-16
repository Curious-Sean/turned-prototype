import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { link, nachricht, NOTIZ_BILD_ARTEN, notiz, notizBild, person, session, skizze, thema } from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import { idAusPfad, istFremdschluesselFehler, type Angemeldet } from "./http";
import { notizFuerObsidian } from "./notiz-export";
import { ausPapierkorbHolen, bilderNachfuehren, inPapierkorbLegen, loeschenAntwort } from "./papierkorb";
import { linkNamenLesen, linksNachfuehren, notizenZumDokument, verlinktVon, zielNamenLesen } from "./notiz-links";
import { antwortAlsMarkdown, bloeckeAusMarkdown, titelAusMarkdown } from "./notiz-aus-antwort";
import { markdownAusBloecken, skizzenIn, skizzenNamen } from "./notiz-markdown";
import { dokumenteLesen } from "./session-dokumente";
import { istSvg, svgAlsPng } from "./svg-png";
import { zipPacken } from "./zip";
import { antwortZerlegen } from "../shared/antwort";
import { uebersetzen } from "../shared/woerterbuch";
import { notizAendernSchema, notizAnlegenSchema, type Fehler, type Notiz, type NotizBild, type NotizBlock, type NotizKurz, type VerlinktVon } from "../shared/schemas";

/** Grösstes Bild in einer Notiz. Ein Foto vom Handy hat selten mehr. Startwert ohne Evidenz. */
export const GROESSTES_BILD_BYTES = 20 * 1024 * 1024;

const KURZ = { id: notiz.id, titel: notiz.titel, themaId: notiz.themaId, ordnerId: notiz.ordnerId };

/**
 * Eigene Notizen der Person (Ticket 96, GLOSSARY "Eigene Notiz") mit ihren Bildern (Ticket 112). Row-Level Security
 * lässt nur Notizen und Bilder der Person durch, die in `personId` steht. Die Anmeldung prüft der Webserver davor, er
 * hängt diese Wege unter /api ein. Die Dateien der Bilder liegen in derselben Ablage wie die der Dokumente.
 */
export function notizRouten({ db, ablage }: { db: Datenbank; ablage: Ablage }) {
  const routen = new Hono<Angemeldet>();

  // Alle eigenen Notizen, älteste zuerst. So springt keine Zeile in der Seitenleiste, während die Person schreibt.
  routen.get("/notizen", async (c) => {
    const liste = await alsPerson(db, c.var.personId, (tx) =>
      tx.select(KURZ).from(notiz).where(isNull(notiz.mitschriftId)).orderBy(asc(notiz.angelegtAm), asc(notiz.id)),
    );
    return c.json<NotizKurz[]>(liste);
  });

  // Eine neue, leere Notiz unter "Nicht zugeordnet", bis Ordner sie aufnehmen (Ticket 98). Mit `nachrichtId`:
  // "Speichern" unter einer Antwort von Turny (Ticket 104).
  routen.post("/notizen", async (c) => {
    const eingabe = notizAnlegenSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { personId } = c.var;
    const { nachrichtId } = eingabe.data;
    if (nachrichtId !== undefined) {
      const ergebnis = await alsPerson(db, personId, (tx) => ausAntwort(tx, personId, nachrichtId));
      if (ergebnis === "nicht_gefunden" || ergebnis === "diagramm") {
        return c.json<Fehler>({ code: ergebnis }, ergebnis === "diagramm" ? 400 : 404);
      }
      return c.json<Notiz>(ergebnis.notiz, ergebnis.neu ? 201 : 200);
    }
    const neu = await alsPerson(db, personId, async (tx) => {
      const [n] = await tx.insert(notiz).values({ personId }).returning({ id: notiz.id });
      return n && notizLesen(tx, n.id);
    });
    if (!neu) throw new Error("Notiz nicht gespeichert");
    return c.json<Notiz>(neu, 201);
  });

  // Ticket 157: Der zweite Klick auf "Speichern" unter einer Antwort nimmt es zurück und legt die Notiz in den Papierkorb
  // (Ticket 99). Hat die Person sie seither geändert, gibt es 409 `geaendert`; mit `?bestaetigt=1` hat sie die Warnung
  // bestätigt.
  routen.delete("/notizen/aus-antwort/:id", async (c) => {
    const nachrichtId = idAusPfad(c);
    if (!nachrichtId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const bestaetigt = c.req.query("bestaetigt") === "1";
    const { personId } = c.var;
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const [n] = await tx
        .select({ id: notiz.id, titel: notiz.titel, markdown: notiz.markdown })
        .from(notiz)
        .where(eq(notiz.herkunftNachrichtId, nachrichtId))
        .for("update");
      if (!n) return "nicht_gefunden" as const;
      if (!bestaetigt) {
        const frisch = await ausAntwortEntwurf(tx, nachrichtId);
        if (!frisch || frisch === "diagramm" || frisch.titel !== n.titel || frisch.markdown !== n.markdown) return "geaendert" as const;
      }
      await inPapierkorbLegen(tx, "notiz", n.id);
      return "geloescht" as const;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "geaendert") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.body(null, 204);
  });

  // Ticket 99: Löschen legt die Notiz in den Papierkorb. Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  // Ticket 204: Eine Mitschrift geht nur mit ihrer Session.
  routen.delete("/notizen/:id", async (c) => {
    const id = idAusPfad(c);
    const [n] = id ? await alsPerson(db, c.var.personId, (tx) => tx.select({ mitschriftId: notiz.mitschriftId }).from(notiz).where(eq(notiz.id, id))) : [];
    if (n?.mitschriftId != null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return loeschenAntwort(c, db, "notiz");
  });

  routen.get("/notizen/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const gefunden = await alsPerson(db, c.var.personId, (tx) => notizLesen(tx, id));
    if (!gefunden) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Notiz>(gefunden);
  });

  // Speichert Titel, Inhalt oder beides. Die Oberfläche ruft das ohne eigenen Knopf auf, kurz nach jeder Änderung.
  routen.patch("/notizen/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = notizAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { titel, inhalt, schliessen, ordnerId, themaId } = eingabe.data;
    const { personId } = c.var;
    // Drizzle lässt Felder mit undefined beim Ändern weg. So ändert sich nur, was die Anfrage nennt.
    const ergebnis = await ohneFremdenOrt(() => alsPerson(db, personId, async (tx) => {
      // Ticket 204: Den Inhalt einer Mitschrift speichert PATCH /api/sessions/:id/mitschrift. Er hat keinen Ort und keinen Titel.
      const [ziel] = await tx.select({ mitschriftId: notiz.mitschriftId }).from(notiz).where(eq(notiz.id, id));
      if (!ziel || ziel.mitschriftId !== null) return [];
      // Ticket 98: Verschieben ist keine Bearbeitung, `geaendert_am` bleibt.
      if (ordnerId !== undefined || themaId !== undefined) {
        const [n] = await tx
          .update(notiz)
          .set({ ordnerId: ordnerId ?? null, themaId: themaId ?? null })
          .where(eq(notiz.id, id))
          .returning(KURZ);
        if (!n) return [];
        if (titel === undefined && inhalt === undefined && !schliessen) return [n];
      }
      // Ticket 192: Der alte Inhalt sagt, wo ein Bild stand, das die Person jetzt aus dem Text löscht.
      const [vorher] = inhalt === undefined ? [] : await tx.select({ inhalt: notiz.inhalt }).from(notiz).where(eq(notiz.id, id));
      const zeilen = await tx
        .update(notiz)
        .set({
          titel,
          inhalt,
          // Das Markdown folgt immer dem gespeicherten Inhalt, nie einer Angabe des Browsers.
          markdown: inhalt === undefined ? undefined : await markdownLesen(tx, inhalt),
          geaendertAm: sql`now()`,
        })
        .where(eq(notiz.id, id))
        .returning(KURZ);
      const [n] = zeilen;
      // Ticket 100: Die Tabelle `link` folgt jedem Speichern des Inhalts.
      if (n && inhalt !== undefined) {
        await linksNachfuehren(tx, personId, id, inhalt);
        await bilderNachfuehren(tx, id, vorher?.inhalt ?? [], inhalt);
      }
      const fertig =
        !schliessen || !n || n.titel.trim() !== ""
          ? zeilen
          : await tx
              .update(notiz)
              .set({ titel: await unbenanntFrei(tx, personId) })
              .where(eq(notiz.id, id))
              .returning(KURZ);
      // Ticket 100: Titel und Überschriften stehen im Markdown jeder Notiz, die hierher zeigt. Umbenennen bricht keinen Link.
      if (n) await markdownDerVerlinkendenErneuern(tx, id);
      return fertig;
    }));
    const geaendert = ergebnis === FREMDER_ORT ? undefined : ergebnis[0];
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<NotizKurz>(geaendert);
  });

  // Ticket 100: "Verlinkt von" unter der Notiz. Für eine Notiz, die es für die Person nicht gibt, eine leere Liste.
  routen.get("/notizen/:id/verlinkt-von", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<VerlinktVon>(await alsPerson(db, c.var.personId, (tx) => verlinktVon(tx, id)));
  });

  // "Als MD und PNG" (Ticket 107, Name aus Ticket 153): die Notiz als ZIP mit der Markdown-Datei und den Skizzen als PNG.
  routen.get("/notizen/:id/obsidian", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { personId } = c.var;
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
      return notizFuerObsidian(tx, ablage, personId, id, uebersetzen(p?.sprache ?? "de", "notiz.unbenannt"));
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(zipPacken(gelesen.dateien), 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="notiz.zip"; filename*=UTF-8''${encodeURIComponent(`${gelesen.name}.zip`)}`,
    });
  });

  // Ein Bild für die Notiz, als multipart/form-data im Feld `datei`. Antwort ist die Adresse, die der Editor im Block
  // speichert. Gespeichert werden nur Rasterbilder. Ein SVG kann Skripte enthalten, darum wandelt der Server es hier in
  // ein PNG und verwirft das Original (Ticket 113).
  routen.post(
    "/notizen/:id/bilder",
    bodyLimit({ maxSize: GROESSTES_BILD_BYTES, onError: (c) => c.json<Fehler>({ code: "datei_zu_gross" }, 413) }),
    async (c) => {
      const notizId = idAusPfad(c);
      if (!notizId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      const formular = await c.req.parseBody().catch(() => null);
      const datei = formular?.datei;
      if (!(datei instanceof File)) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
      let daten: Uint8Array = new Uint8Array(await datei.arrayBuffer());
      if (istSvg(daten)) {
        const umgewandelt = await svgAlsPng(daten);
        if (!umgewandelt.ok) return c.json<Fehler>({ code: "svg_unlesbar" }, 400);
        daten = umgewandelt.png;
      }
      const art = bildart(daten);
      if (!art) return c.json<Fehler>({ code: "format_unbekannt" }, 400);
      const { personId } = c.var;
      const neu = await alsPerson(db, personId, async (tx) => {
        const [n] = await tx.select({ id: notiz.id }).from(notiz).where(eq(notiz.id, notizId));
        if (!n) return null;
        const [b] = await tx.insert(notizBild).values({ personId, notizId, art, groesse: daten.length }).returning({ id: notizBild.id });
        if (!b) throw new Error("Bild nicht gespeichert");
        return b;
      });
      if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      // Erst die Zeile, dann die Datei, wie beim Upload von Dokumenten. Scheitert das Schreiben, zeigt die Adresse nichts.
      await ablage.speichern(personId, neu.id, daten);
      return c.json<NotizBild>({ url: `/api/notiz-bilder/${neu.id}` }, 201);
    },
  );

  routen.get("/notiz-bilder/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const [b] = await alsPerson(db, c.var.personId, (tx) =>
      tx.select({ art: notizBild.art }).from(notizBild).where(eq(notizBild.id, id)),
    );
    if (!b) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const daten = await ablage.lesen(c.var.personId, id);
    return c.body(daten, 200, {
      "content-type": b.art,
      "x-content-type-options": "nosniff",
      // Ein Bild ändert sich nie. Zwischenspeichern darf nur der Browser der Person.
      "cache-control": "private, max-age=86400",
    });
  });

  return routen;
}

/** Nennt `arbeit` einen Ordner oder ein Thema, das es für die Person nicht gibt, kommt `FREMDER_ORT` statt des Fehlers. */
const FREMDER_ORT = Symbol("fremder_ort");
async function ohneFremdenOrt<T>(arbeit: () => Promise<T>): Promise<T | typeof FREMDER_ORT> {
  try {
    return await arbeit();
  } catch (fehler) {
    if (istFremdschluesselFehler(fehler)) return FREMDER_ORT;
    throw fehler;
  }
}

/** Eine Notiz mit Thema und Herkunft, gelesen als die Person in `tx`. null: Es gibt sie für die Person nicht. */
async function notizLesen(tx: AppDb, id: string): Promise<Notiz | null> {
  const [n] = await tx
    .select({
      id: notiz.id,
      titel: notiz.titel,
      inhalt: notiz.inhalt,
      themaId: thema.id,
      themaName: thema.name,
      sessionId: session.id,
      sessionName: session.name,
      nachrichtId: nachricht.id,
    })
    .from(notiz)
    .leftJoin(thema, eq(thema.id, notiz.themaId))
    .leftJoin(nachricht, eq(nachricht.id, notiz.herkunftNachrichtId))
    .leftJoin(session, eq(session.id, nachricht.sessionId))
    .where(eq(notiz.id, id));
  if (!n) return null;
  return {
    id: n.id,
    titel: n.titel,
    inhalt: n.inhalt,
    thema: n.themaId !== null && n.themaName !== null ? { id: n.themaId, name: n.themaName } : null,
    herkunft:
      n.sessionId !== null && n.sessionName !== null && n.nachrichtId !== null
        ? { sessionId: n.sessionId, session: n.sessionName, nachrichtId: n.nachrichtId }
        : null,
  };
}

/**
 * "Speichern" unter einer Antwort von Turny (Ticket 104, 03-lernablauf.md "Nebenfrage und Visualisieren"): Der Text wird
 * eine eigene Notiz im Thema der Session, bei einer Session ohne Thema unter "Nicht zugeordnet". Gibt es zur Antwort
 * schon eine Notiz, kommt diese zurück. Ein Diagramm bleibt ein Diagramm und wartet auf Ticket 152.
 */
async function ausAntwort(
  tx: AppDb,
  personId: string,
  nachrichtId: string,
): Promise<{ notiz: Notiz; neu: boolean } | "nicht_gefunden" | "diagramm"> {
  // Ticket 99: Nahm die Person das Speichern zurück, liegt die Notiz im Papierkorb. Ein neues Speichern holt sie zurück.
  await ausPapierkorbHolen(tx, "notiz", eq(notiz.herkunftNachrichtId, nachrichtId));
  const [vorhanden] = await tx.select({ id: notiz.id }).from(notiz).where(eq(notiz.herkunftNachrichtId, nachrichtId));
  const alt = vorhanden && (await notizLesen(tx, vorhanden.id));
  if (alt) return { notiz: alt, neu: false };
  const entwurf = await ausAntwortEntwurf(tx, nachrichtId);
  if (!entwurf) return "nicht_gefunden";
  if (entwurf === "diagramm") return "diagramm";
  const [neu] = await tx
    .insert(notiz)
    .values({ personId, ...entwurf, herkunftNachrichtId: nachrichtId })
    .returning({ id: notiz.id });
  const gelesen = neu && (await notizLesen(tx, neu.id));
  if (!gelesen) throw new Error("Notiz nicht gespeichert");
  return { notiz: gelesen, neu: true };
}

/**
 * Die Notiz, die "Speichern" aus der Antwort macht, noch nicht gespeichert. Ticket 157: Weicht die gespeicherte Notiz in
 * Titel oder Markdown davon ab, hat die Person sie seither geändert. null: Es gibt die Antwort für die Person nicht.
 */
async function ausAntwortEntwurf(tx: AppDb, nachrichtId: string) {
  const [n] = await tx
    .select({ text: nachricht.text, sessionId: session.id, themaId: session.themaId })
    .from(nachricht)
    .innerJoin(session, eq(session.id, nachricht.sessionId))
    .where(and(eq(nachricht.id, nachrichtId), eq(nachricht.rolle, "turny")));
  if (!n) return null;
  if ((antwortZerlegen(n.text).diagramme ?? []).length > 0) return "diagramm" as const;
  const markdown = antwortAlsMarkdown(n.text, await dokumenteLesen(tx, n.sessionId));
  const inhalt = bloeckeAusMarkdown(markdown);
  return { titel: titelAusMarkdown(markdown), inhalt, markdown: await markdownLesen(tx, inhalt), themaId: n.themaId };
}

/** Was mit einer eigenen Notiz an Turny geht (Ticket 102): Titel, Markdown und das PNG jeder eingebetteten Skizze. */
export interface NotizFuerTurny {
  titel: string;
  markdown: string;
  /** In der Reihenfolge der Notiz, jede Skizze einmal. Im Markdown steht jede als `![[Name]]` mit diesem Namen. */
  skizzen: { titel: string; png: Uint8Array }[];
}

/**
 * Die Notiz so, wie Turny sie bekommt, wenn die Person sie schickt (Ticket 103). Liest als die Person in `tx`, eine
 * fremde Notiz gibt null. Skizzen, die die Person nicht mehr hat, fehlen wie im Markdown.
 */
export async function notizFuerTurny(tx: AppDb, notizId: string): Promise<NotizFuerTurny | null> {
  const [n] = await tx.select({ titel: notiz.titel, inhalt: notiz.inhalt, markdown: notiz.markdown }).from(notiz).where(eq(notiz.id, notizId));
  if (!n) return null;
  const ids = skizzenIn(n.inhalt);
  const zeilen =
    ids.length === 0
      ? []
      : await tx.select({ id: skizze.id, titel: skizze.titel, png: skizze.vorschau }).from(skizze).where(inArray(skizze.id, ids));
  const nachId = new Map(zeilen.map((z) => [z.id, z]));
  const namen = skizzenNamen(ids, new Map(zeilen.map((z) => [z.id, z.titel])));
  const skizzen = ids.flatMap((id) => {
    const z = nachId.get(id);
    const name = namen.get(id);
    return z && name !== undefined ? [{ titel: name, png: z.png }] : [];
  });
  return { titel: n.titel, markdown: n.markdown, skizzen };
}

/**
 * Ticket 131: Eine überschriebene Skizze kann einen neuen Titel haben. Das Markdown jeder Notiz der Person, die sie
 * einbettet, schreibt der Code darum neu. `geaendert_am` der Notizen bleibt, die Person hat sie nicht bearbeitet.
 */
export async function markdownMitSkizzeErneuern(tx: AppDb, skizzeId: string): Promise<void> {
  for (const n of await notizenMitSkizze(tx, skizzeId)) {
    await tx
      .update(notiz)
      .set({ markdown: await markdownLesen(tx, n.inhalt) })
      .where(eq(notiz.id, n.id));
  }
}

/**
 * Ticket 100: schreibt das Markdown jeder Notiz der Person neu, die auf diese Notiz zeigt, auch das der Notiz selbst, wenn
 * sie auf eine eigene Überschrift zeigt. `geaendert_am` bleibt, die Person hat diese Notizen nicht bearbeitet.
 */
export async function markdownDerVerlinkendenErneuern(tx: AppDb, zielId: string): Promise<void> {
  const quellen = await tx
    .selectDistinct({ id: notiz.id, inhalt: notiz.inhalt })
    .from(link)
    .innerJoin(notiz, eq(notiz.id, link.notizId))
    .where(and(eq(link.zielArt, "notiz"), eq(link.zielId, zielId)));
  for (const q of quellen) {
    await tx
      .update(notiz)
      .set({ markdown: await markdownLesen(tx, q.inhalt) })
      .where(eq(notiz.id, q.id));
  }
}

/**
 * Ticket 197: Kommt ein Dokument in den Papierkorb oder zurück, schreibt der Code das Markdown jeder Notiz neu, die auf
 * eine Seite oder Markierung darin zeigt. So nennt es Turny nur, solange es nicht im Papierkorb liegt.
 */
export async function markdownZumDokumentErneuern(tx: AppDb, dokumentId: string): Promise<void> {
  const ids = await notizenZumDokument(tx, dokumentId);
  if (ids.length === 0) return;
  for (const n of await tx.select({ id: notiz.id, inhalt: notiz.inhalt }).from(notiz).where(inArray(notiz.id, ids))) {
    await tx
      .update(notiz)
      .set({ markdown: await markdownLesen(tx, n.inhalt) })
      .where(eq(notiz.id, n.id));
  }
}

/** Die Notizen der Person, die die Skizze einbetten. */
async function notizenMitSkizze(tx: AppDb, skizzeId: string) {
  // Grobe Vorauswahl über den Text des Inhalts, genau prüft skizzenIn.
  const kandidaten = await tx
    .select({ id: notiz.id, inhalt: notiz.inhalt })
    .from(notiz)
    .where(sql`${notiz.inhalt}::text LIKE ${`%${skizzeId}%`}`);
  return kandidaten.filter((n) => skizzenIn(n.inhalt).includes(skizzeId));
}

/** Ticket 157: Die Skizze steht in mindestens einer Notiz der Person. Dann warnt die Oberfläche vor dem Löschen. */
export async function stehtInNotiz(tx: AppDb, skizzeId: string): Promise<boolean> {
  return (await notizenMitSkizze(tx, skizzeId)).length > 0;
}

/**
 * Der Name für eine Notiz, die die Person ohne Titel schliesst (Ticket 153, Regel "Unbenannte Notizen"): "Unbenannt",
 * sonst "Unbenannt 1", "Unbenannt 2" mit der kleinsten freien Nummer, in der Sprache der Person. Gezählt wird über alle
 * Notizen der Person, einen Papierkorb für Notizen gibt es noch nicht (Ticket 99). Die Sperre gilt bis zum Ende der
 * Transaktion; so wartet ein zweites Schliessen derselben Person, bis der erste Name gespeichert ist.
 */
async function unbenanntFrei(tx: AppDb, personId: string): Promise<string> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`notiz-unbenannt:${personId}`}, 0))`);
  const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
  const basis = uebersetzen(p?.sprache ?? "de", "notiz.unbenannt");
  const vergeben = new Set((await tx.select({ titel: notiz.titel }).from(notiz)).map((z) => z.titel.trim()));
  if (!vergeben.has(basis)) return basis;
  let nummer = 1;
  while (vergeben.has(`${basis} ${String(nummer)}`)) nummer++;
  return `${basis} ${String(nummer)}`;
}

/** Markdown zu einem Inhalt, mit den Namen der Skizzen. Row-Level Security lässt nur Skizzen der Person durch. */
export async function markdownLesen(tx: AppDb, inhalt: NotizBlock[]): Promise<string> {
  return (await schreiberLesen(tx, inhalt))(inhalt);
}

/**
 * Ticket 204: schreibt Teile von `inhalt` als Markdown, mit den Namen von Skizzen und Links wie `markdownLesen`. Die
 * Namen liest es einmal für den ganzen Inhalt.
 */
export async function schreiberLesen(tx: AppDb, inhalt: NotizBlock[]): Promise<(bloecke: NotizBlock[]) => string> {
  const ids = skizzenIn(inhalt);
  const zeilen = ids.length === 0 ? [] : await tx.select({ id: skizze.id, titel: skizze.titel }).from(skizze).where(inArray(skizze.id, ids));
  const skizzen = skizzenNamen(ids, new Map(zeilen.map((z) => [z.id, z.titel])));
  const links = await linkNamenLesen(tx, inhalt);
  const ziele = await zielNamenLesen(tx, inhalt);
  return (bloecke) => markdownAusBloecken(bloecke, skizzen, new Map(), links, ziele);
}

/**
 * Ticket 204: speichert den Inhalt einer Notiz mit allem, was daran hängt: Markdown, Links, Bilder und das Markdown der
 * Notizen, die hierher zeigen. Für die Mitschrift, deren Inhalt in einer Notiz steht (ADR 0009).
 */
export async function inhaltSpeichern(tx: AppDb, personId: string, notizId: string, vorher: NotizBlock[], inhalt: NotizBlock[]): Promise<void> {
  await tx
    .update(notiz)
    .set({ inhalt, markdown: await markdownLesen(tx, inhalt), geaendertAm: sql`now()` })
    .where(eq(notiz.id, notizId));
  await linksNachfuehren(tx, personId, notizId, inhalt);
  await bilderNachfuehren(tx, notizId, vorher, inhalt);
  await markdownDerVerlinkendenErneuern(tx, notizId);
}

/** Erkennt die Bildart an den ersten Bytes der Datei. Null heisst: kein Bild, das turned zeigt. */
function bildart(daten: Uint8Array): (typeof NOTIZ_BILD_ARTEN)[number] | null {
  const beginnt = (bytes: number[], ab = 0) => bytes.every((b, i) => daten[ab + i] === b);
  const ascii = (text: string) => Array.from(new TextEncoder().encode(text));
  if (beginnt([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (beginnt([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (beginnt(ascii("GIF87a")) || beginnt(ascii("GIF89a"))) return "image/gif";
  if (beginnt(ascii("RIFF")) && beginnt(ascii("WEBP"), 8)) return "image/webp";
  return null;
}
