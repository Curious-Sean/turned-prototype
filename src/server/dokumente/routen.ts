import { dateiseite } from "../../shared/seitenbereich";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { bodyLimit } from "hono/body-limit";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { alsPerson, type Datenbank } from "../db/client";
import { dokument, ordner, person, seite, session, thema } from "../db/schema";
import { zustimmungenSpeichern } from "../einwilligung";
import { idAusPfad, istFremdschluesselFehler, type Angemeldet, eingabeLesen, idPflicht } from "../http";
import { loeschenAntwort } from "../papierkorb";
import {
  dokumentEinordnenSchema,
  zeitstempelformatSchema,
  zeitstempelPositionSchema,
  type Dokument,
  type DokumentHochgeladen,
  type DokumentMitOrt,
  type BelegAusschnitt,
  type DokumentInhalt,
  type Dokumentart,
  type Fehler,
} from "../../shared/schemas";
import { dokumentPasst } from "../../shared/seitengrenze";
import { ausschnittKuerzen, ersterSatz, zeilenBereich } from "../../shared/seitentext";
import { stelleAufSeite } from "./belegstelle";
import { textfassung } from "../../shared/zustimmungen";
import type { Ablage } from "./ablage";
import { dateienSchreiben } from "./dateisperre";
import {
  ausThemaNehmen,
  besitzerVorhanden,
  besitzerSpalten,
  EINORDNEN_STATUS,
  inOrdnerLegen,
  lose,
  einordnen,
  themenGeteilter,
  laufendenUploadLoeschen,
  vonBesitzer,
  type Besitzer,
  type EinordnungAbgelehnt,
} from "./besitz";
import { GANZ, vorpruefen, type Angabe, type Ausschnitt } from "./material";
import type { Warteschlange } from "./warteschlange";

/** Grösste Datei, die der Server annimmt. Ein Skript mit Bildern hat selten mehr. Startwert ohne Evidenz. */
export const GROESSTE_DATEI_BYTES = 100 * 1024 * 1024;

export const DOKUMENT_SPALTEN = {
  id: dokument.id,
  themaId: dokument.themaId,
  sessionId: dokument.sessionId,
  ordnerId: dokument.ordnerId,
  art: dokument.art,
  zeitstempelformat: dokument.zeitstempelformat,
  zeitstempelPosition: dokument.zeitstempelPosition,
  dateiname: dokument.dateiname,
  seitenzahl: dokument.seitenzahl,
  ersteSeite: dokument.ersteSeite,
  originalseiten: dokument.originalseiten,
  woerter: dokument.woerter,
  status: dokument.status,
  webadresse: dokument.webadresse,
  /** Ticket 800, siehe `dokumentSchema`. Die Spalten stehen ausgeschrieben, denn drizzle lässt ihre Tabelle sonst je nach Abfrage weg. */
  bilder: sql<Dokument["bilder"]>`(
    SELECT CASE WHEN dokument.status = 'bereit' AND count(*) > 0
      THEN json_build_object('seiten', count(*), 'gelesen', count(b.nr), 'fertig', dokument.bilder_fertig_am IS NOT NULL) END
    FROM seite s LEFT JOIN bildbeschreibung b ON b.dokument_id = s.dokument_id AND b.nr = s.nr
    WHERE s.dokument_id = dokument.id AND jsonb_array_length(s.meldegruende) > 0)`,
};


/**
 * Upload und Lesen von Dokumenten. Der Upload prüft Häkchen, Format und die Seitengrenze pro Dokument und reiht das
 * Einlesen in die Warteschlange. Jeder Upload wird ein eigenes Dokument mit eigener Datei in der Ablage und wird für
 * sich eingelesen, auch dieselbe Datei im selben Thema (02-datenmodell.md, "Dokumente in einer Session", Tickets 74 und 75).
 * Upload und Liste gibt es pro Thema und ohne Thema. Ohne Thema liegt das Dokument unter "Nicht zugeordnet", bis die Person
 * es einer Session oder einem Thema gibt oder löscht (Tickets 68 und 81, besitz.ts).
 */
export function dokumentRouten({
  db,
  ablage,
  warteschlange,
}: {
  db: Datenbank;
  ablage: Ablage;
  warteschlange: Warteschlange;
}) {
  const routen = new Hono<Angemeldet>();

  const grenze = bodyLimit({
    maxSize: GROESSTE_DATEI_BYTES,
    onError: (c) => c.json<Fehler>({ code: "datei_zu_gross" }, 413),
  });

  async function hochladen(c: Context<Angemeldet>, besitzer: Besitzer) {
    const { personId } = c.var;
    const formular = await c.req.parseBody().catch(() => null);
    if (!formular) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    // Ohne Häkchen kein Upload, siehe 05-transparenz-datenschutz.md. Die Datei liest der Server dann gar nicht erst.
    if (formular.nichtVertraulich !== "true") return c.json<Fehler>({ code: "nicht_vertraulich_fehlt" }, 400);
    const datei = formular.datei;
    if (!(datei instanceof File)) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    const angabe = angabeLesen(formular);
    if (!angabe) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ausschnitt = ausschnittLesen(formular);
    if (!ausschnitt) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    const daten = new Uint8Array(await datei.arrayBuffer());
    const geprueft = await vorpruefen(datei.name, daten, angabe);
    if (!geprueft.ok) return c.json<Fehler>({ code: geprueft.code }, 400);
    if (!dokumentPasst(geprueft.seitenzahl)) return c.json<Fehler>({ code: "zu_viele_seiten" }, 422);
    const { lesart } = geprueft;
    if (!ausschnittPasst(ausschnitt, lesart.art, geprueft.seitenzahl)) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    // Zeile, Datei und Auftrag unter der Sperre der Person: "Konto löschen" und "Turned zurücksetzen" in einem zweiten Tab
    // löschen alle drei oder keines davon (Ticket 636, dateisperre.ts).
    const gespeichert = await dateienSchreiben(personId, async () => {
      const ergebnis = await alsPerson(db, personId, async (tx): Promise<Dokument | Fehler["code"]> => {
        if (!(await besitzerVorhanden(tx, besitzer))) return "nicht_gefunden";
        const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
        const sprache = p?.sprache ?? "de";
        // Ticket 707: Die Person hat abgebrochen, während der Server die Datei las. Dann entsteht kein Dokument.
        if (c.req.raw.signal.aborted) return "ungueltige_eingabe";
        await zustimmungenSpeichern(tx, personId, ["nicht_vertraulich"], sprache);

        const [neu] = await tx
          .insert(dokument)
          .values({
            personId,
            ...besitzerSpalten(besitzer),
            ...lesart,
            dateiname: datei.name,
            seitenzahl: geprueft.seitenzahl,
            ...ausschnitt,
            woerter: geprueft.woerter,
            nichtVertraulichAm: new Date(),
            nichtVertraulichFassung: textfassung("nicht_vertraulich", sprache),
          })
          .returning(DOKUMENT_SPALTEN);
        if (!neu) throw new Error("Dokument nicht gespeichert");
        return neu;
      });
      if (typeof ergebnis === "string") return ergebnis;
      // Die Datei kommt erst nach dem Speichern des Dokuments in die Ablage: Ein abgelehnter Upload hinterlässt nichts.
      let gestartet = true;
      try {
        await ablage.speichern(personId, ergebnis.id, daten);
        await warteschlange.einreihen({ dokumentId: ergebnis.id, personId });
      } catch (fehler) {
        console.error("Einlesen nicht gestartet:", fehler);
        await alsPerson(db, personId, (tx) =>
          tx.update(dokument).set({ status: "fehlgeschlagen" }).where(eq(dokument.id, ergebnis.id)),
        );
        gestartet = false;
      }
      return { ergebnis, gestartet };
    });

    if (gespeichert === "nicht_gefunden") return c.json<Fehler>({ code: gespeichert }, 404);
    if (typeof gespeichert === "string") return c.json<Fehler>({ code: gespeichert }, 400);
    const { ergebnis, gestartet } = gespeichert;
    const ohneZeitmarken = geprueft.zeitmarken === 0;
    if (!gestartet) return c.json<DokumentHochgeladen>({ ...ergebnis, status: "fehlgeschlagen", ohneZeitmarken }, 201);
    return c.json<DokumentHochgeladen>({ ...ergebnis, ohneZeitmarken }, 201);
  }

  routen.post("/themen/:id/dokumente", grenze, async (c) => {
    const themaId = idPflicht(c);
    return hochladen(c, { art: "thema", themaId });
  });

  // Ohne Thema, aus "Neue Session" bei Thema "Keine". Das Dokument liegt unter "Nicht zugeordnet".
  routen.post("/dokumente", grenze, (c) => hochladen(c, { art: "nichtZugeordnet" }));

  // Die Dokumente unter "Nicht zugeordnet", älteste zuerst.
  routen.get("/dokumente", async (c) => {
    const liste = await alsPerson(db, c.var.personId, (tx) =>
      tx
        .select(DOKUMENT_SPALTEN)
        .from(dokument)
        .where(vonBesitzer({ art: "nichtZugeordnet" }))
        .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id)),
    );
    return c.json<Dokument[]>(liste);
  });

  // Ticket 760: alle eingelesenen Dokumente der Person für den Reiter "Bereits in Turned", neueste zuerst.
  routen.get("/dokumente/eingelesen", async (c) => {
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const zeilen = await tx
        .select({ d: DOKUMENT_SPALTEN, thema: thema.name, session: session.name, ordner: ordner.name })
        .from(dokument)
        .leftJoin(thema, eq(thema.id, dokument.themaId))
        .leftJoin(session, eq(session.id, dokument.sessionId))
        .leftJoin(ordner, eq(ordner.id, dokument.ordnerId))
        .where(eq(dokument.status, "bereit"))
        .orderBy(desc(dokument.hochgeladenAm), desc(dokument.id));
      const themen = await themenGeteilter(tx);
      return zeilen.map((z) => ({ ...z.d, ort: themen.get(z.d.id)?.map((x) => x.name).join(", ") ?? z.thema ?? z.session ?? z.ordner ?? "" }));
    });
    return c.json<DokumentMitOrt[]>(liste);
  });

  // Ticket 98: die Dokumente, die direkt in einem Ordner liegen, älteste zuerst. Für den Reiter "Ordner" der Seitenleiste.
  routen.get("/ordner/dokumente", async (c) => {
    const liste = await alsPerson(db, c.var.personId, (tx) =>
      tx
        .select(DOKUMENT_SPALTEN)
        .from(dokument)
        .where(and(lose(), isNotNull(dokument.ordnerId)))
        .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id)),
    );
    return c.json<Dokument[]>(liste);
  });

  // Die Dokumente eines Themas, älteste zuerst.
  routen.get("/themen/:id/dokumente", async (c) => {
    const themaId = idPflicht(c);
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
      if (!t) return null;
      const zeilen = await tx
        .select(DOKUMENT_SPALTEN)
        .from(dokument)
        .where(vonBesitzer({ art: "thema", themaId }))
        .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
      // Ticket 759: Für die Liste dieses Themas gehört auch ein geteiltes ihm, dazu stehen die Namen der anderen.
      const themen = await themenGeteilter(tx);
      return zeilen.map((d) => ({ ...d, themaId, auchIn: (themen.get(d.id) ?? []).filter((x) => x.id !== themaId).map((x) => x.name) }));
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Dokument[]>(liste);
  });

  // Tickets 189 und 198: legt ein Dokument in den Papierkorb (papierkorb.ts), auch das eines Themas oder einer Session. Endgültig
  // löscht es erst das Aufräumen oder "Papierkorb leeren", samt Seiten, Markierungen und Datei.
  // Ticket 759, ADR 0018: Mit `themaId` nimmt es ein geteiltes Dokument nur aus diesem Thema. Im letzten Thema geht es in den
  // Papierkorb.
  routen.delete("/dokumente/:id", async (c) => {
    const id = idAusPfad(c);
    const themaId = c.req.query("themaId");
    if (id && themaId && z.uuid().safeParse(themaId).success) {
      if (await alsPerson(db, c.var.personId, (tx) => ausThemaNehmen(tx, id, themaId))) return c.body(null, 204);
    }
    return loeschenAntwort(c, db, "dokument");
  });

  // Ticket 189: Bricht die Person in "Neue Session" einen Upload ab, der noch eingelesen wird, löscht der Server ihn sofort
  // endgültig (02-datenmodell.md, "Papierkorb"). Die Datei erst nach dem Dokument: Scheitert das Löschen der Datei, bleibt
  // nur eine Datei ohne Dokument zurück, nie umgekehrt.
  routen.post("/dokumente/:id/abbrechen", async (c) => {
    const id = idAusPfad(c);
    const { personId } = c.var;
    if (!id || !(await alsPerson(db, personId, (tx) => laufendenUploadLoeschen(tx, id)))) {
      return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    }
    await ablage.loeschen(personId, id);
    return c.body(null, 204);
  });

  // Gibt ein Dokument einem Thema, auch zusätzlich zu einem anderen (Ticket 759), oder eines unter "Nicht zugeordnet" oder in
  // einem Ordner einer offenen Session (Ticket 81, besitz.ts). Ticket 98: Mit `ordnerId` legt es ein solches Dokument in einen Ordner oder zurück unter "Nicht zugeordnet".
  routen.patch("/dokumente/:id", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, dokumentEinordnenSchema);
    const ziel = eingabe;
    if ("ordnerId" in ziel) {
      const gelegt = await alsPerson(db, c.var.personId, async (tx) => {
        if (!(await inOrdnerLegen(tx, id, ziel.ordnerId))) return null;
        const [d] = await tx.select(DOKUMENT_SPALTEN).from(dokument).where(eq(dokument.id, id));
        return d ?? null;
      }).catch((fehler: unknown) => {
        if (istFremdschluesselFehler(fehler)) return null;
        throw fehler;
      });
      if (!gelegt) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      return c.json<Dokument>(gelegt);
    }
    const ergebnis = await alsPerson(db, c.var.personId, async (tx): Promise<Dokument | EinordnungAbgelehnt> => {
      const stand = await einordnen(
        tx,
        c.var.personId,
        id,
        "themaId" in ziel ? { art: "thema", themaId: ziel.themaId } : { art: "session", sessionId: ziel.sessionId },
      );
      if (stand !== "ok") return stand;
      const [d] = await tx.select(DOKUMENT_SPALTEN).from(dokument).where(eq(dokument.id, id));
      if (!d) throw new Error("Dokument nicht lesbar");
      return d;
    });
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, EINORDNEN_STATUS[ergebnis]);
    return c.json<Dokument>(ergebnis);
  });

  // Ein Dokument mit Inhaltsverzeichnis und dem eingelesenen Text jeder Seite.
  routen.get("/dokumente/:id", async (c) => {
    const id = idPflicht(c);
    const inhalt = await alsPerson(db, c.var.personId, async (tx): Promise<DokumentInhalt | null> => {
      const [d] = await tx
        .select({ ...DOKUMENT_SPALTEN, inhaltsverzeichnis: dokument.inhaltsverzeichnis })
        .from(dokument)
        .where(eq(dokument.id, id));
      if (!d) return null;
      const seiten = await tx
        .select({
          nr: seite.nr,
          zeitmarke: seite.zeitmarke,
          zeitmarken: seite.zeitmarken,
          text: seite.text,
          zeichen: seite.zeichen,
          bilder: seite.bilder,
          bildlastig: seite.bildlastig,
        })
        .from(seite)
        .where(eq(seite.dokumentId, id))
        .orderBy(asc(seite.nr));
      const { inhaltsverzeichnis, ...rest } = d;
      return { dokument: rest, inhaltsverzeichnis, seiten };
    });
    if (!inhalt) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<DokumentInhalt>(inhalt);
  });

  // Ticket 126: der Satz der belegten Stelle aus dem gespeicherten Seitentext, für den geöffneten Beleg. Bei
  // `zeitmarke` ab der Stelle, an der ihr Text beginnt. Bei `seite` mit `zeilen` wie "2-3" der Text dieser Zeilen mit
  // ihrem Zeichenbereich (Ticket 132), 404, wenn es sie nicht gibt. Bei `seite` ohne `zeilen` der Satz um das Zitat aus
  // der Marke, mit dessen Zeichenbereich (Ticket 130), siehe `stelleAufSeite`.
  routen.get("/dokumente/:id/ausschnitt", async (c) => {
    const id = idAusPfad(c);
    const nr = Number(c.req.query("seite"));
    const zeitmarke = c.req.query("zeitmarke");
    if (!id || (!Number.isInteger(nr) && zeitmarke === undefined)) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ausschnitt = await alsPerson(db, c.var.personId, async (tx): Promise<BelegAusschnitt | null> => {
      const spalten = { text: seite.text, zeitmarken: seite.zeitmarken };
      if (zeitmarke === undefined) {
        const [s] = await tx.select(spalten).from(seite).where(and(eq(seite.dokumentId, id), eq(seite.nr, nr)));
        if (!s) return null;
        const zeilen = c.req.query("zeilen");
        if (zeilen === undefined) return stelleAufSeite(s.text, c.req.query("zitat") ?? "", c.req.query("aussage") ?? "");
        const [von = Number.NaN, bis = von] = zeilen.split("-").map(Number);
        const bereich = zeilenBereich(s.text, { von, bis });
        return bereich && { ausschnitt: ausschnittKuerzen(s.text.slice(bereich.von, bereich.bis)), bereich };
      }
      const seiten = await tx.select(spalten).from(seite).where(eq(seite.dokumentId, id)).orderBy(asc(seite.nr));
      for (const s of seiten) {
        const marke = s.zeitmarken.find((z) => z.zeitmarke === zeitmarke);
        if (marke) return { ausschnitt: ersterSatz(s.text, marke.stelle) };
      }
      return null;
    });
    if (ausschnitt === null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<BelegAusschnitt>(ausschnitt);
  });

  // Die hochgeladene Datei unverändert, für den Viewer Lector. Row-Level Security lässt nur die eigenen Dokumente durch.
  routen.get("/dokumente/:id/datei", async (c) => {
    const id = idPflicht(c);
    const [d] = await alsPerson(db, c.var.personId, (tx) =>
      tx.select({ art: dokument.art }).from(dokument).where(eq(dokument.id, id)),
    );
    if (!d) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const daten = await ablage.lesen(c.var.personId, id);
    return c.body(daten, 200, {
      "content-type": d.art === "pdf" ? "application/pdf" : "text/plain; charset=utf-8",
      // Die Datei eines Dokuments ändert sich nie. Zwischenspeichern darf nur der Browser der Person.
      "cache-control": "private, max-age=86400",
    });
  });

  return routen;
}

/**
 * Die Angabe "Transkript" aus dem Formular des Uploads. `transkript` "true" heisst Transkript, ohne Zeitstempelformat
 * im Format "Zeilenanfang", wie die Auswahlliste vorwählt, beim eigenen Format mit dem Stempel am Zeilenanfang. Null
 * bei einem unbekannten Zeitstempelformat oder einer unbekannten Position.
 */
function angabeLesen(formular: Record<string, unknown>): Angabe | null {
  const format = zeitstempelformatSchema.safeParse(formular.zeitstempelformat ?? "zeilenanfang");
  const position = zeitstempelPositionSchema.safeParse(formular.zeitstempelPosition ?? "zeilenanfang");
  if (!format.success || !position.success) return null;
  const beispiel = formular.zeitstempelBeispiel;
  return {
    transkript: formular.transkript === "true",
    zeitstempelformat: format.data,
    zeitstempelBeispiel: typeof beispiel === "string" ? beispiel : null,
    zeitstempelPosition: position.data,
  };
}

/** Eine Liste ganzer Zahlen als JSON aus dem Formular. null: fehlt oder ist keine. */
function zahlenLesen(feld: unknown): number[] | null {
  if (typeof feld !== "string") return null;
  try {
    return z.array(z.number().int().positive()).parse(JSON.parse(feld));
  } catch {
    return null;
  }
}

/**
 * Die gewählten Seiten aus dem Formular des Uploads (Tickets 66 und 629): `ersteSeite`, die erste Seite im Original,
 * `originalseiten`, alle Seiten im Original bei Lücken, und `bildseiten`, die Seiten mit eigenem Bild, beide als
 * JSON-Liste. Ohne alles ein ganzes Dokument. Null, wenn ein Feld nicht passt oder die Seiten nicht aufsteigen.
 */
function ausschnittLesen(formular: Record<string, unknown>): Ausschnitt | null {
  if (formular.ersteSeite === undefined && formular.originalseiten === undefined && formular.bildseiten === undefined) return GANZ;
  const erste = z.coerce.number().int().positive().safeParse(formular.ersteSeite ?? "1");
  if (!erste.success) return null;
  const bildseiten = zahlenLesen(formular.bildseiten);
  if (formular.bildseiten !== undefined && bildseiten === null) return null;
  if (formular.originalseiten === undefined) return { ersteSeite: erste.data, originalseiten: null, bildseiten };
  const originalseiten = zahlenLesen(formular.originalseiten);
  if (originalseiten?.[0] !== erste.data || originalseiten.some((s, i) => i > 0 && s <= (originalseiten[i - 1] ?? 0))) return null;
  return { ersteSeite: erste.data, originalseiten, bildseiten };
}

/** Einen Ausschnitt gibt es nur bei PDFs. Jede Seite der Datei hat eine im Original, und jede Bildseite gehört dazu. */
function ausschnittPasst(ausschnitt: Ausschnitt, art: Dokumentart, seitenzahl: number): boolean {
  if (ausschnitt === GANZ) return true;
  if (art !== "pdf") return false;
  if (ausschnitt.originalseiten && ausschnitt.originalseiten.length !== seitenzahl) return false;
  return (ausschnitt.bildseiten ?? []).every((nr) => dateiseite({ ...ausschnitt, seitenzahl }, nr) !== null);
}
