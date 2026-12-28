import { dateiseite } from "../shared/seitenbereich";
import { Hono } from "hono";
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { alias } from "drizzle-orm/pg-core";
import { diagramm, dokument, link, lernziel, markierung, mitschrift, notiz, ordner, person, session, skizze, thema } from "./db/schema";
import { type Angemeldet, idPflicht } from "./http";
import { linkTeil, type LinkName } from "./notiz-markdown";
import { mitPapierkorb } from "./papierkorb";
import { abschnittSchluessel, mitschriftAbschnitteIn, notizLinksIn, ueberschriftenIn, zielLinksIn, zielSchluessel, type ZielLink } from "../shared/notiz-links";
import { ABSCHNITT_NAMEN, abschnittVon } from "../shared/mitschrift-inhalt";
import { uebersetzen } from "../shared/woerterbuch";
import type { LinkZiele, NotizBlock, VerlinktVon, VerlinktVonNachZiel } from "../shared/schemas";

/**
 * Ticket 100: ersetzt die Links der Notiz in der Tabelle `link` durch die Links im gespeicherten Inhalt. Liest und
 * schreibt als die Person in `tx`. Ein Link auf eine Notiz, die es für die Person nicht gibt, bleibt im Text, kommt aber
 * nicht in die Tabelle; so zeigt nie eine fremde Notiz "Verlinkt von". Ticket 101: ebenso Links auf Lernziele,
 * Mitschriften, Seiten eines PDFs und Markierungen. Bei einer Dokumentseite ist `anker` die Seite, gezählt wie im Viewer.
 */
export async function linksNachfuehren(tx: AppDb, personId: string, notizId: string, inhalt: NotizBlock[]): Promise<void> {
  await tx.delete(link).where(eq(link.notizId, notizId));
  const ziele = notizLinksIn(inhalt);
  // Ticket 99: Auch ein Ziel im Papierkorb bleibt in der Tabelle. Holt die Person es zurück, zeigt es "Verlinkt von".
  const eigene =
    ziele.length === 0
      ? new Set<string>()
      : new Set(
          (
            await mitPapierkorb(tx, () => tx.select({ id: notiz.id }).from(notiz).where(inArray(notiz.id, [...new Set(ziele.map((z) => z.notizId))])))
          ).map((n) => n.id),
        );
  // Ticket 197: ebenso eine Seite oder Markierung eines Dokuments im Papierkorb.
  const andere = await mitPapierkorb(tx, () => gueltigeZiele(tx, zielLinksIn(inhalt)));
  const zeilen = [
    ...ziele
      .filter((z) => eigene.has(z.notizId))
      .map((z) => ({ personId, notizId, zielArt: "notiz" as const, zielId: z.notizId, anker: z.ueberschriftId })),
    ...andere.map((z) => ({ personId, notizId, zielArt: z.art, zielId: z.zielId, anker: z.art === "dokumentseite" ? String(z.seite) : "" })),
  ];
  if (zeilen.length > 0) await tx.insert(link).values(zeilen).onConflictDoNothing();
}

/**
 * Ticket 101: die Ziele, die es für die Person gibt, gelesen als sie in `tx`. Eine Dokumentseite nur in einem PDF und
 * nur, wenn das PDF die Seite hat.
 */
async function gueltigeZiele(tx: AppDb, links: ZielLink[]): Promise<ZielLink[]> {
  const ids = (art: ZielLink["art"]) => [...new Set(links.filter((l) => l.art === art).map((l) => l.zielId))];
  const vorhanden = async (ausgewaehlt: string[], lesen: (ids: string[]) => Promise<{ id: string }[]>) =>
    new Set(ausgewaehlt.length === 0 ? [] : (await lesen(ausgewaehlt)).map((z) => z.id));
  const lernziele = await vorhanden(ids("lernziel"), (i) => tx.select({ id: lernziel.id }).from(lernziel).where(inArray(lernziel.id, i)));
  const mitschriften = await vorhanden(ids("mitschrift"), (i) => tx.select({ id: mitschrift.id }).from(mitschrift).where(inArray(mitschrift.id, i)));
  const markierungen = await vorhanden(ids("markierung"), (i) => tx.select({ id: markierung.id }).from(markierung).where(inArray(markierung.id, i)));
  const diagramme = await vorhanden(ids("diagramm"), (i) => tx.select({ id: diagramm.id }).from(diagramm).where(inArray(diagramm.id, i)));
  const dokIds = ids("dokumentseite");
  const pdfs = new Map(
    (dokIds.length === 0
      ? []
      : await tx
          .select({ id: dokument.id, ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten, seitenzahl: dokument.seitenzahl })
          .from(dokument)
          .where(and(inArray(dokument.id, dokIds), eq(dokument.art, "pdf")))
    ).map((d) => [d.id, d]),
  );
  return links.filter((l) => {
    if (l.art === "lernziel") return lernziele.has(l.zielId);
    if (l.art === "mitschrift") return mitschriften.has(l.zielId);
    if (l.art === "markierung") return markierungen.has(l.zielId);
    if (l.art === "diagramm") return diagramme.has(l.zielId);
    const d = pdfs.get(l.zielId);
    return d !== undefined && dateiseite(d, l.seite) !== null;
  });
}

/** Die Seite einer Markierung im Original, wie `originalseite`. Markierungen zählen ihre Seite in der Datei. */
const ORIGINALSEITE = sql<number>`coalesce((${dokument.originalseiten} ->> (${markierung.seite} - 1))::int, ${markierung.seite} + ${dokument.ersteSeite} - 1)`;

/** Ticket 101: "Verlinkt von" je Lernziel des Themas. Lernziele ohne Links fehlen. */
async function verlinktVonLernziele(tx: AppDb, themaId: string): Promise<VerlinktVonNachZiel> {
  const zeilen = await tx
    .selectDistinct({ ziel: link.zielId, id: notiz.id, titel: notiz.titel })
    .from(link)
    .innerJoin(notiz, eq(notiz.id, link.notizId))
    .innerJoin(lernziel, and(eq(link.zielArt, "lernziel"), eq(lernziel.id, link.zielId)))
    .where(eq(lernziel.themaId, themaId))
    .orderBy(asc(notiz.titel), asc(notiz.id));
  return gruppieren(await mitschriftenBenennen(tx, zeilen));
}

/** Ticket 101: "Verlinkt von" bei der Mitschrift einer Session. Leer, solange es keine Mitschrift gibt. */
async function verlinktVonMitschrift(tx: AppDb, sessionId: string): Promise<VerlinktVon> {
  const zeilen = await tx
    .selectDistinct({ id: notiz.id, titel: notiz.titel })
    .from(link)
    .innerJoin(notiz, eq(notiz.id, link.notizId))
    .innerJoin(mitschrift, and(eq(link.zielArt, "mitschrift"), eq(mitschrift.id, link.zielId)))
    // Ticket 204: Ein Link der Mitschrift auf sich selbst zählt nicht, wie bei einer Notiz.
    .where(and(eq(mitschrift.sessionId, sessionId), or(isNull(notiz.mitschriftId), ne(notiz.mitschriftId, mitschrift.id))))
    .orderBy(asc(notiz.titel), asc(notiz.id));
  return mitschriftenBenennen(tx, zeilen);
}

/** Ticket 220: "Verlinkt von" bei einem Diagramm, die Notizen, die es einbetten. */
async function verlinktVonDiagramm(tx: AppDb, diagrammId: string): Promise<VerlinktVon> {
  const zeilen = await tx
    .selectDistinct({ id: notiz.id, titel: notiz.titel })
    .from(link)
    .innerJoin(notiz, eq(notiz.id, link.notizId))
    .where(and(eq(link.zielArt, "diagramm"), eq(link.zielId, diagrammId)))
    .orderBy(asc(notiz.titel), asc(notiz.id));
  return mitschriftenBenennen(tx, zeilen);
}

/**
 * Ticket 204: Steht ein Link in einer Mitschrift (ADR 0009), heisst der Eintrag in "Verlinkt von" wie ihre Session und
 * öffnet die Session mit der Mitschrift. Die Notiz der Mitschrift hat keinen Titel.
 */
async function mitschriftenBenennen<Z extends { id: string; titel: string }>(tx: AppDb, zeilen: Z[]): Promise<(Z & { art?: "mitschrift"; sessionId?: string })[]> {
  const ids = [...new Set(zeilen.map((z) => z.id))];
  const mitschriften =
    ids.length === 0
      ? []
      : await tx
          .select({ id: notiz.id, sessionId: mitschrift.sessionId, name: session.name })
          .from(notiz)
          .innerJoin(mitschrift, eq(mitschrift.id, notiz.mitschriftId))
          .leftJoin(session, eq(session.id, mitschrift.sessionId))
          .where(inArray(notiz.id, ids));
  const nachId = new Map(mitschriften.map((m) => [m.id, m]));
  return zeilen.map((z) => {
    const m = nachId.get(z.id);
    return m ? { ...z, titel: m.name ?? "", art: "mitschrift" as const, sessionId: m.sessionId } : z;
  });
}

/**
 * Ticket 101: "Verlinkt von" je Seite eines Dokuments, gezählt wie im Viewer. Ein Link auf eine Markierung zählt bei
 * der Seite, auf der sie steht. Seiten ohne Links fehlen.
 */
async function verlinktVonDokument(tx: AppDb, dokumentId: string): Promise<VerlinktVonNachZiel> {
  const [d] = await tx.select({ id: dokument.id }).from(dokument).where(eq(dokument.id, dokumentId));
  if (!d) return {};
  const zeilen = await tx
    .selectDistinct({
      // Markierungen zählen ihre Seite in der Datei, der Viewer zeigt sie ab der ersten Seite im Original.
      ziel: sql<string>`coalesce(${ORIGINALSEITE}, nullif(${link.anker}, '')::int)::text`,
      id: notiz.id,
      titel: notiz.titel,
    })
    .from(link)
    .innerJoin(notiz, eq(notiz.id, link.notizId))
    .leftJoin(markierung, and(eq(link.zielArt, "markierung"), eq(markierung.id, link.zielId)))
    .leftJoin(dokument, eq(dokument.id, markierung.dokumentId))
    .where(
      or(
        and(eq(link.zielArt, "dokumentseite"), eq(link.zielId, dokumentId)),
        and(eq(link.zielArt, "markierung"), eq(markierung.dokumentId, dokumentId)),
      ),
    )
    .orderBy(asc(notiz.titel), asc(notiz.id));
  const nachZiel = gruppieren(await mitschriftenBenennen(tx, zeilen));
  // Ticket 105: Skizzen aus "Seite skizzieren" zeigen auf ihre Seite, nach den Notizen der Seite.
  const skizzen = await tx
    .select({ ziel: sql<string>`${skizze.seite}::text`, id: skizze.id, titel: skizze.titel })
    .from(skizze)
    .where(eq(skizze.dokumentId, dokumentId))
    .orderBy(asc(skizze.titel), asc(skizze.id));
  for (const { ziel, id, titel } of skizzen) (nachZiel[ziel] ??= []).push({ id, titel, art: "skizze" });
  return nachZiel;
}

function gruppieren(zeilen: { ziel: string; id: string; titel: string; art?: "mitschrift"; sessionId?: string }[]): VerlinktVonNachZiel {
  const nachZiel: VerlinktVonNachZiel = {};
  for (const { ziel, ...eintrag } of zeilen) {
    const liste = (nachZiel[ziel] ??= []);
    if (!liste.some((n) => n.id === eintrag.id)) liste.push(eintrag);
  }
  return nachZiel;
}

/** Ticket 101: alles ausser eigenen Notizen, worauf die Person einen Link setzen kann, für die Liste nach "[[". */
async function linkZieleLesen(tx: AppDb): Promise<LinkZiele> {
  const lernziele = await tx
    .select({ id: lernziel.id, themaId: lernziel.themaId, thema: thema.name, sessionId: lernziel.sessionId, nr: lernziel.nr, wortlaut: lernziel.wortlaut })
    .from(lernziel)
    // Ticket 292: Ein Lernziel einer Session ohne Thema hat kein Thema, die Session sieht die Row-Level Security.
    .leftJoin(thema, eq(thema.id, lernziel.themaId))
    .orderBy(sql`${thema.name} NULLS LAST`, asc(thema.id), asc(lernziel.sessionId), asc(lernziel.nr));
  const mitschriften = await tx
    .select({ id: mitschrift.id, sessionId: session.id, name: session.name })
    .from(mitschrift)
    .innerJoin(session, eq(session.id, mitschrift.sessionId))
    .orderBy(asc(session.name), asc(session.id));
  const { dokumente, markierungen } = await pdfsLesen(tx, isNull(dokument.geloeschtAm));
  // Ticket 197: Ein Link auf ein PDF im Papierkorb oder eine Markierung darin behält so seinen Text.
  const papierkorb = await mitPapierkorb(tx, async () => ({
    ...(await pdfsLesen(tx, isNotNull(dokument.geloeschtAm))),
    mitschriften: await mitschriftenImPapierkorb(tx),
    diagramme: await tx.select({ id: diagramm.id, titel: diagramm.titel }).from(diagramm).where(isNotNull(diagramm.geloeschtAm)).orderBy(asc(diagramm.titel), asc(diagramm.id)),
  }));
  // Ticket 220: Die Row-Level Security blendet Diagramme im Papierkorb aus.
  const diagramme = await tx.select({ id: diagramm.id, titel: diagramm.titel }).from(diagramm).orderBy(asc(diagramm.titel), asc(diagramm.id));
  return { lernziele, mitschriften, dokumente, markierungen, papierkorb, diagramme };
}

/**
 * Ticket 220: die Mitschriften im Papierkorb mit dem Namen ihrer Session und der Wurzel, mit der sie gingen. Nur bei
 * sichtbarem Papierkorb aufrufen.
 */
async function mitschriftenImPapierkorb(tx: AppDb): Promise<LinkZiele["papierkorb"]["mitschriften"]> {
  const wurzelSession = alias(session, "wurzel_session");
  const zeilen = await tx
    .select({
      id: mitschrift.id,
      name: session.name,
      wurzelId: mitschrift.geloeschtMit,
      session: wurzelSession.name,
      thema: thema.name,
      ordner: ordner.name,
    })
    .from(mitschrift)
    .leftJoin(session, eq(session.id, mitschrift.sessionId))
    .leftJoin(wurzelSession, and(eq(wurzelSession.id, mitschrift.geloeschtMit), isNotNull(wurzelSession.geloeschtAm)))
    .leftJoin(thema, and(eq(thema.id, mitschrift.geloeschtMit), isNotNull(thema.geloeschtAm)))
    .leftJoin(ordner, and(eq(ordner.id, mitschrift.geloeschtMit), isNotNull(ordner.geloeschtAm)))
    .where(isNotNull(mitschrift.geloeschtAm))
    .orderBy(asc(session.name), asc(mitschrift.id));
  return zeilen.map((z) => {
    const wurzel =
      z.wurzelId === null
        ? null
        : z.session !== null
          ? { art: "session" as const, id: z.wurzelId, name: z.session }
          : z.thema !== null
            ? { art: "thema" as const, id: z.wurzelId, name: z.thema }
            : z.ordner !== null
              ? { art: "ordner" as const, id: z.wurzelId, name: z.ordner }
              : null;
    return { id: z.id, name: z.name ?? "", wurzel };
  });
}

/** Die PDFs der Person, für die `bedingung` gilt, und ihre Markierungen, Seiten gezählt wie im Viewer. */
async function pdfsLesen(tx: AppDb, bedingung: SQL): Promise<Pick<LinkZiele, "dokumente" | "markierungen">> {
  const dokumente = await tx
    .select({ id: dokument.id, dateiname: dokument.dateiname, ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten, seitenzahl: dokument.seitenzahl })
    .from(dokument)
    .where(and(eq(dokument.art, "pdf"), bedingung))
    .orderBy(asc(dokument.dateiname), asc(dokument.id));
  const markierungen = await tx
    .select({ id: markierung.id, dokumentId: markierung.dokumentId, seite: ORIGINALSEITE, text: markierung.text })
    .from(markierung)
    .innerJoin(dokument, eq(dokument.id, markierung.dokumentId))
    .where(bedingung)
    .orderBy(asc(markierung.dokumentId), asc(markierung.seite), asc(markierung.angelegtAm), asc(markierung.id));
  return { dokumente, markierungen };
}

/** Längster markierter Text im Markdown für Turny, danach "…". Startwert ohne Evidenz. */
const MARKIERUNG_ZEICHEN = 80;

/**
 * Ticket 101: was im Markdown für Turny in `[[…]]` steht, je Ziel nach `zielSchluessel`. Ein Lernziel wird
 * `lernziel:<Wortlaut>`, eine Mitschrift `mitschrift:<Name der Session>`, eine Dokumentseite `<Datei>#page=<Seite>` wie in
 * Obsidian, eine Markierung dasselbe mit ihrem Text nach "|". Liest als die Person in `tx`; fremde Ziele fehlen.
 */
export async function zielNamenLesen(tx: AppDb, inhalt: NotizBlock[]): Promise<Map<string, string>> {
  const links = await gueltigeZiele(tx, zielLinksIn(inhalt));
  const namen = new Map<string, string>();
  if (links.length === 0) return namen;
  const ids = (art: ZielLink["art"]) => [...new Set(links.filter((l) => l.art === art).map((l) => l.zielId))];
  const lesen = async <T>(i: string[], abfrage: (i: string[]) => Promise<T[]>) => (i.length === 0 ? [] : abfrage(i));
  const lernziele = new Map(
    (await lesen(ids("lernziel"), (i) => tx.select({ id: lernziel.id, wortlaut: lernziel.wortlaut }).from(lernziel).where(inArray(lernziel.id, i)))).map(
      (l) => [l.id, l.wortlaut],
    ),
  );
  const mitschriften = new Map(
    (
      await lesen(ids("mitschrift"), (i) =>
        tx.select({ id: mitschrift.id, name: session.name }).from(mitschrift).innerJoin(session, eq(session.id, mitschrift.sessionId)).where(inArray(mitschrift.id, i)),
      )
    ).map((m) => [m.id, m.name]),
  );
  const dateien = new Map(
    (await lesen(ids("dokumentseite"), (i) => tx.select({ id: dokument.id, dateiname: dokument.dateiname }).from(dokument).where(inArray(dokument.id, i)))).map(
      (d) => [d.id, d.dateiname],
    ),
  );
  const markierungen = new Map(
    (
      await lesen(ids("markierung"), (i) =>
        tx
          .select({ id: markierung.id, text: markierung.text, dateiname: dokument.dateiname, seite: ORIGINALSEITE })
          .from(markierung)
          .innerJoin(dokument, eq(dokument.id, markierung.dokumentId))
          .where(inArray(markierung.id, i)),
      )
    ).map((m) => [m.id, m]),
  );
  const diagramme = new Map(
    (await lesen(ids("diagramm"), (i) => tx.select({ id: diagramm.id, titel: diagramm.titel }).from(diagramm).where(inArray(diagramm.id, i)))).map((d) => [
      d.id,
      d.titel,
    ]),
  );
  for (const l of links) {
    const name =
      l.art === "diagramm"
        ? `diagramm:${linkTeil(diagramme.get(l.zielId) ?? "")}`
        : l.art === "lernziel"
        ? `lernziel:${linkTeil(lernziele.get(l.zielId) ?? "")}`
        : l.art === "mitschrift"
          ? `mitschrift:${linkTeil(mitschriften.get(l.zielId) ?? "")}`
          : l.art === "dokumentseite"
            ? `${linkTeil(dateien.get(l.zielId) ?? "")}#page=${String(l.seite)}`
            : markierungName(markierungen.get(l.zielId));
    if (name !== undefined) namen.set(zielSchluessel(l), name);
  }
  await abschnittNamenLesen(tx, inhalt, mitschriften, namen);
  return namen;
}

/**
 * Ticket 220: trägt für jeden eingebetteten Abschnitt einer Mitschrift `mitschrift:<Session>#<Überschrift>` unter
 * `abschnittSchluessel` in `namen` ein. Ein fester Abschnitt heisst wie im Markdown der Mitschrift, in der Sprache der Person.
 */
async function abschnittNamenLesen(tx: AppDb, inhalt: NotizBlock[], mitschriften: Map<string, string>, namen: Map<string, string>): Promise<void> {
  const abschnitte = mitschriftAbschnitteIn(inhalt).filter((a) => mitschriften.has(a.mitschriftId));
  if (abschnitte.length === 0) return;
  const zeilen = await tx
    .select({ mitschriftId: notiz.mitschriftId, inhalt: notiz.inhalt, sprache: person.sprache })
    .from(notiz)
    .innerJoin(person, eq(person.id, notiz.personId))
    .where(inArray(notiz.mitschriftId, [...new Set(abschnitte.map((a) => a.mitschriftId))]));
  const ueberschriften = new Map(
    zeilen.map((z) => {
      const feste = z.inhalt.flatMap((b) => {
        const a = abschnittVon(b);
        return a === null ? [] : [[b.id, ABSCHNITT_NAMEN[z.sprache][a]] as const];
      });
      return [z.mitschriftId ?? "", new Map([...feste, ...ueberschriftenIn(z.inhalt).map((u) => [u.id, u.text] as const)])];
    }),
  );
  for (const a of abschnitte) {
    const text = ueberschriften.get(a.mitschriftId)?.get(a.ueberschriftId);
    if (text !== undefined) namen.set(abschnittSchluessel(a.mitschriftId, a.ueberschriftId), `mitschrift:${linkTeil(mitschriften.get(a.mitschriftId) ?? "")}#${linkTeil(text)}`);
  }
}

function markierungName(m: { text: string; dateiname: string; seite: number } | undefined): string | undefined {
  if (!m) return undefined;
  const text = linkTeil(m.text);
  const kurz = text.length > MARKIERUNG_ZEICHEN ? `${text.slice(0, MARKIERUNG_ZEICHEN).trimEnd()}…` : text;
  return `${linkTeil(m.dateiname)}#page=${String(m.seite)}${kurz === "" ? "" : `|${kurz}`}`;
}

/**
 * Ticket 197: die Notizen der Person, die auf eine Seite oder Markierung des Dokuments zeigen oder eine Seite davon
 * einbetten, auch wenn das Dokument im Papierkorb liegt.
 */
export async function notizenZumDokument(tx: AppDb, dokumentId: string): Promise<string[]> {
  const zeilen = await mitPapierkorb(tx, () =>
    tx
      .selectDistinct({ id: link.notizId })
      .from(link)
      .leftJoin(markierung, and(eq(link.zielArt, "markierung"), eq(markierung.id, link.zielId)))
    .leftJoin(dokument, eq(dokument.id, markierung.dokumentId))
      .where(
        or(
          and(eq(link.zielArt, "dokumentseite"), eq(link.zielId, dokumentId)),
          and(eq(link.zielArt, "markierung"), eq(markierung.dokumentId, dokumentId)),
        ),
      ),
  );
  return zeilen.map((z) => z.id);
}

/** Wege für Links ausser zwischen Notizen (Ticket 101): die Ziele für "[[" und "Verlinkt von" bei jedem Ziel. */
export function linkRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  routen.get("/links/ziele", async (c) => c.json<LinkZiele>(await alsPerson(db, c.var.personId, linkZieleLesen)));

  routen.get("/themen/:id/verlinkt-von", async (c) => {
    const id = idPflicht(c);
    return c.json<VerlinktVonNachZiel>(await alsPerson(db, c.var.personId, (tx) => verlinktVonLernziele(tx, id)));
  });

  routen.get("/sessions/:id/mitschrift/verlinkt-von", async (c) => {
    const id = idPflicht(c);
    return c.json<VerlinktVon>(await alsPerson(db, c.var.personId, (tx) => verlinktVonMitschrift(tx, id)));
  });

  routen.get("/diagramme/:id/verlinkt-von", async (c) => {
    const id = idPflicht(c);
    return c.json<VerlinktVon>(await alsPerson(db, c.var.personId, (tx) => verlinktVonDiagramm(tx, id)));
  });

  routen.get("/dokumente/:id/verlinkt-von", async (c) => {
    const id = idPflicht(c);
    return c.json<VerlinktVonNachZiel>(await alsPerson(db, c.var.personId, (tx) => verlinktVonDokument(tx, id)));
  });

  return routen;
}

/** "Verlinkt von" (Ticket 100): die Notizen der Person, die auf diese Notiz oder eine Überschrift darin zeigen, ohne sie selbst. */
export async function verlinktVon(tx: AppDb, notizId: string): Promise<VerlinktVon> {
  const zeilen = await tx
    .selectDistinct({ id: notiz.id, titel: notiz.titel })
    .from(link)
    .innerJoin(notiz, eq(notiz.id, link.notizId))
    .where(and(eq(link.zielArt, "notiz"), eq(link.zielId, notizId), ne(link.notizId, notizId)))
    .orderBy(asc(notiz.titel), asc(notiz.id));
  return mitschriftenBenennen(tx, zeilen);
}

/**
 * Ticket 100: die Namen der Notizen, auf die der Inhalt zeigt, für `markdownAusBloecken`. Liest als die Person in `tx`,
 * fremde Notizen fehlen. `name` macht aus dem Titel den Namen im Link; Standard ist der Titel ohne Zeichen, die in
 * Obsidian einen Link teilen. Eine Notiz ohne Titel heisst "Unbenannt" in der Sprache der Person (Ticket 153).
 */
export async function linkNamenLesen(
  tx: AppDb,
  inhalt: NotizBlock[],
  name: (titel: string) => string = linkTeil,
): Promise<Map<string, LinkName>> {
  const ids = [...new Set(notizLinksIn(inhalt).map((l) => l.notizId))];
  if (ids.length === 0) return new Map();
  const ziele = await tx.select({ id: notiz.id, titel: notiz.titel, inhalt: notiz.inhalt }).from(notiz).where(inArray(notiz.id, ids));
  let unbenannt: string | undefined;
  const namen = new Map<string, LinkName>();
  for (const z of ziele) {
    let n = name(z.titel);
    if (n === "") {
      if (unbenannt === undefined) {
        const [p] = await tx.select({ sprache: person.sprache }).from(person).where(sql`${person.id} = aktuelle_person()`);
        unbenannt = uebersetzen(p?.sprache ?? "de", "notiz.unbenannt");
      }
      n = unbenannt;
    }
    namen.set(z.id, { name: n, ueberschriften: new Map(ueberschriftenIn(z.inhalt).map((u) => [u.id, u.text])) });
  }
  return namen;
}
