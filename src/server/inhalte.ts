import { Hono } from "hono";
import { asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { diagrammeFuerInhalte } from "./diagramme";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { dokument, karteikarte, lernziel, mitschrift, notiz, ordner, seite, session, sessionLernziel, skizze, thema } from "./db/schema";
import { themenGeteilter } from "./dokumente/besitz";
import type { Angemeldet } from "./http";
import { mitPapierkorb } from "./papierkorb";
import { tagebuchLesen } from "./tagebuch";
import { todosLesen } from "./todos";
import { aufraeumen, type Tagesuhr } from "./tages-todos";
import { inhaltArtSchema, type Fehler, type InhaltArt, type InhaltEintrag, type SkizzeSzene } from "../shared/schemas";
import { svgBloeckeKuerzen, svgSuchtext } from "../shared/svg-diagramm";
import { alleEintraegeLesen } from "./mitschrift";

/**
 * Inhalte nach Art (Ticket 36, 04-oberflaeche.md "Inhalte"). Jede Art liefert alle Einträge der Person mit Titel und
 * Text; die Suche darin läuft im Browser (01-architektur.md, "Drei Arten von Suche"). Row-Level Security lässt nur
 * Zeilen der Person durch, die in `personId` steht.
 */
export function inhalteRouten(db: Datenbank, uhr: Tagesuhr) {
  const routen = new Hono<Angemeldet>();

  routen.get("/inhalte/:art", async (c) => {
    const art = inhaltArtSchema.safeParse(c.req.param("art"));
    if (!art.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { personId } = c.var;
    const liste = await alsPerson(db, personId, async (tx) => {
      // Ticket 359: Erledigte Tages-Todos vergangener Tage stehen danach bei den übrigen Todos.
      if (art.data === "todos") await aufraeumen(tx, personId, uhr);
      return LESEN[art.data](tx, personId);
    });
    // Ticket 602: Von einem SVG zählt für Suche und Vorschau nur sein lesbarer Text.
    return c.json<InhaltEintrag[]>(liste.map((e) => ({ ...e, text: svgBloeckeKuerzen(e.text, svgSuchtext) })));
  });

  return routen;
}

const OHNE_ORT = { ort: "", themaId: null, sessionId: null } as const;

const LESEN: Record<InhaltArt, (tx: AppDb, personId: string) => Promise<InhaltEintrag[]>> = {
  // Ticket 152: gespeicherte Diagramme, die in Mitschriften und die ungespeicherten aus dem Chat.
  diagramme: diagrammeFuerInhalte,

  // Wie die Liste der Seitenleiste: älteste zuerst. Ort ist das Thema, in dem die Notiz liegt (Ticket 104).
  notizen: async (tx) => {
    const zeilen = await tx
      .select({ id: notiz.id, titel: notiz.titel, text: notiz.markdown, ort: thema.name, themaId: thema.id })
      .from(notiz)
      .leftJoin(thema, eq(thema.id, notiz.themaId))
      // Ticket 204: Mitschriften stehen unter "Mitschriften".
      .where(isNull(notiz.mitschriftId))
      .orderBy(asc(notiz.angelegtAm), asc(notiz.id));
    return zeilen.map((z) => ({ ...z, ort: z.ort ?? "", sessionId: null }));
  },

  // Ticket 108: alle Todos, älteste zuerst. Die Oberfläche ordnet sie nach `todosOrdnen`.
  todos: (tx) => todosLesen(tx),

  // Ticket 582: Rückblicke auf Tage und Wochen, neueste zuerst.
  tagebuch: tagebuchLesen,

  // Wie GET /api/skizzen: nur Skizzen unter Skizzen, neueste zuerst. Text sind die Textelemente der Zeichnung.
  skizzen: async (tx) => {
    const zeilen = await tx
      .select({ id: skizze.id, titel: skizze.titel, szene: skizze.szene })
      .from(skizze)
      .where(eq(skizze.unterSkizzen, true))
      .orderBy(desc(skizze.angelegtAm), desc(skizze.id));
    return zeilen.map((z) => ({ id: z.id, titel: z.titel, text: texteDerSzene(z.szene), ...OHNE_ORT }));
  },

  // Nach Thema, darin in der Reihenfolge der Lernziele. Ein Lernziel steht in der Mitschrift jeder Session, in der es
  // Ziel war und die eine Mitschrift hat (Ticket 152, Reiter wie im Mockup). Ticket 292: Lernziele einer Session ohne
  // Thema stehen zuletzt, mit leerem Ort; die Oberfläche schreibt "Ohne Thema".
  lernziele: async (tx) => {
    const zeilen = await tx
      .select({ l: lernziel, ort: thema.name })
      .from(lernziel)
      .leftJoin(thema, eq(thema.id, lernziel.themaId))
      .orderBy(sql`${thema.name} NULLS LAST`, asc(thema.id), asc(lernziel.sessionId), asc(lernziel.nr));
    const inMitschrift = await tx
      .select({ lernzielId: sessionLernziel.lernzielId, sessionId: session.id, name: session.name })
      .from(sessionLernziel)
      .innerJoin(session, eq(session.id, sessionLernziel.sessionId))
      .innerJoin(mitschrift, eq(mitschrift.sessionId, session.id))
      .orderBy(asc(session.angelegtAm), asc(session.id));
    return zeilen.map(({ l, ort }) => ({
      id: l.id,
      titel: l.wortlaut,
      text: l.erkennbarAn,
      ort: ort ?? "",
      themaId: l.themaId,
      sessionId: l.sessionId,
      lernziel: {
        kurznummer: `L${String(l.nr)}`,
        denkstufe: l.denkstufe,
        stand: l.stand,
        mitschriften: inMitschrift.filter((m) => m.lernzielId === l.id).map(({ sessionId, name }) => ({ sessionId, name })),
      },
    }));
  },

  // Nach Thema, darin nach Lernziel und Alter der Karte. Stand ist der des Lernziels, wie beim Wiederholen. Ticket 292:
  // Karten zu Lernzielen einer Session ohne Thema stehen zuletzt, ohne Thema.
  karten: (tx) =>
    tx
      .select({ k: karteikarte, nr: lernziel.nr, stand: lernziel.stand, prioritaet: lernziel.prioritaet, sessionId: lernziel.sessionId, t: thema })
      .from(karteikarte)
      .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
      .leftJoin(thema, eq(thema.id, lernziel.themaId))
      .orderBy(sql`${thema.name} NULLS LAST`, asc(thema.id), asc(lernziel.sessionId), asc(lernziel.nr), asc(karteikarte.angelegtAm), asc(karteikarte.id))
      .then((zeilen) =>
        zeilen.map(({ k, nr, stand, prioritaet, sessionId, t }) => ({
          id: k.id,
          titel: k.frage,
          text: k.antwort,
          ort: t?.name ?? "",
          themaId: t?.id ?? null,
          sessionId: t === null ? sessionId : null,
          karte: {
            id: k.id,
            lernzielId: k.lernzielId,
            themaId: t?.id ?? null,
            thema: t?.name ?? null,
            kurznummer: `L${String(nr)}`,
            frage: k.frage,
            antwort: k.antwort,
            stand,
            prioritaet,
            unklar: k.unklar,
            gesperrt: k.gesperrt,
            booster: k.booster,
            faellig: k.faellig.toISOString(),
          },
        })),
      ),

  // Ticket 157: alle Dokumente, auch die unter "Nicht zugeordnet" und in Ordnern (04-oberflaeche.md, Reiter "Inhalte"),
  // neueste zuerst. Ort ist das Thema, die Session oder der Ordner (Ticket 98), leer unter "Nicht zugeordnet".
  // Text sind die Seiten in ihrer Reihenfolge.
  quellen: async (tx) => {
    const zeilen = await tx
      .select({ d: dokument, thema: thema.name, session: session.name, ordner: ordner.name })
      .from(dokument)
      .leftJoin(thema, eq(thema.id, dokument.themaId))
      .leftJoin(session, eq(session.id, dokument.sessionId))
      .leftJoin(ordner, eq(ordner.id, dokument.ordnerId))
      .orderBy(desc(dokument.hochgeladenAm), desc(dokument.id));
    const themen = await themenGeteilter(tx);
    const seiten = await tx.select({ dokumentId: seite.dokumentId, text: seite.text }).from(seite).orderBy(asc(seite.nr));
    return zeilen.map(({ d, thema: themaName, session: sessionName, ordner: ordnerName }) => ({
      id: d.id,
      titel: d.dateiname,
      text: seiten
        .filter((s) => s.dokumentId === d.id)
        .map((s) => s.text)
        .join("\n\n"),
      ort: themen.get(d.id)?.map((x) => x.name).join(", ") ?? themaName ?? sessionName ?? ordnerName ?? "",
      themaId: d.themaId,
      sessionId: d.sessionId,
      quelle: { art: d.art, hochgeladen: d.hochgeladenAm.toISOString() },
    }));
  },

  // Ticket 157: alle Sessions, neueste zuerst. Ort ist das Thema, leer bei einer Session ohne Thema.
  sessions: async (tx) => {
    const zeilen = await tx
      .select({ s: session, ort: thema.name, ordnerName: ordner.name })
      .from(session)
      .leftJoin(thema, eq(thema.id, session.themaId))
      .leftJoin(ordner, eq(ordner.id, session.ordnerId))
      .orderBy(desc(session.angelegtAm), desc(session.id));
    return zeilen.map(({ s, ort, ordnerName }) => ({
      id: s.id,
      titel: s.name,
      text: s.schwerpunkt,
      // Ticket 340: Eine Session ohne Thema in einem Ordner hat den Ordner als Ort.
      ort: ort ?? ordnerName ?? "",
      themaId: s.themaId,
      sessionId: s.id,
      ordnerId: s.ordnerId,
      session: { status: s.status, datum: s.angelegtAm.toISOString() },
    }));
  },

  // Eine Mitschrift pro Session, neueste Session zuerst. Text sind die Blöcke in der Reihenfolge der Abschnitte.
  mitschriften: async (tx) => {
    // Ticket 198: Behielt die Person beim Löschen einer Session die Mitschrift, bleibt diese hier unter dem Namen der
    // Session. Die Session selbst liegt im Papierkorb, darum liest der Code ihre Angaben mit sichtbarem Papierkorb.
    const mitschriften = await tx.select({ id: mitschrift.id, sessionId: mitschrift.sessionId }).from(mitschrift);
    const sitzungen =
      mitschriften.length === 0
        ? []
        : await mitPapierkorb(tx, () =>
            tx
              .select({ id: session.id, titel: session.name, themaId: session.themaId, status: session.status, angelegtAm: session.angelegtAm })
              .from(session)
              .where(
                inArray(
                  session.id,
                  mitschriften.map((m) => m.sessionId),
                ),
              )
              .orderBy(desc(session.angelegtAm), desc(session.id)),
          );
    const themen = await tx.select({ id: thema.id, name: thema.name }).from(thema);
    const sichtbar = new Set(
      (
        await tx
          .select({ id: session.id })
          .from(session)
          .where(
            inArray(
              session.id,
              sitzungen.map((s) => s.id),
            ),
          )
      ).map((s) => s.id),
    );
    const zeilen = sitzungen.map((s) => {
      const t = themen.find((x) => x.id === s.themaId);
      return {
        id: mitschriften.find((m) => m.sessionId === s.id)?.id ?? "",
        titel: s.titel,
        ort: t?.name ?? null,
        themaId: t ? s.themaId : null,
        sessionId: s.id,
        status: s.status,
        angelegtAm: s.angelegtAm,
        ohneSession: !sichtbar.has(s.id),
      };
    });
    // Ticket 204: Die Mitschrift steht in einer Notiz, ihre Einträge in der Reihenfolge des Inhalts.
    const inhalte = await alleEintraegeLesen(tx);
    const lernziele = await tx.select({ sessionId: sessionLernziel.sessionId }).from(sessionLernziel);
    return zeilen.map(({ status, angelegtAm, ohneSession, ...z }) => {
      const eigene = inhalte.get(z.id)?.eintraege ?? [];
      return {
        ...z,
        ort: z.ort ?? "",
        text: eigene.map((b) => b.inhalt).join("\n\n"),
        mitschrift: {
          status,
          datum: angelegtAm.toISOString(),
          lernziele: lernziele.filter((l) => l.sessionId === z.sessionId).length,
          konzepte: konzepteLesen(eigene.filter((b) => b.abschnitt === "konzepte").map((b) => b.inhalt)),
          ohneSession,
        },
      };
    });
  },
};

/** Die Konzepte einer Mitschrift wie im Mockup: jede Überschrift "### " im Abschnitt Konzepte. */
function konzepteLesen(bloecke: string[]): string[] {
  return bloecke.flatMap((b) => [...b.matchAll(/^###\s+(.+)$/gm)].map((m) => (m[1] ?? "").trim()));
}

/** Die Texte einer Excalidraw-Szene, eine Zeile pro Textelement. */
function texteDerSzene(szene: SkizzeSzene): string {
  return szene.elements
    .flatMap((e) => (e.type === "text" && typeof e.text === "string" ? [e.text] : []))
    .join("\n");
}
