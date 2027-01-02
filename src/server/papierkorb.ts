import { belegteNummern, freieNummern } from "./lernziel-nummern";
import { Hono, type Context } from "hono";
import { PgBoss } from "pg-boss";
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import {
  befinden,
  diagramm,
  dokument,
  karteikarte,
  lernhandlung,
  lernziel,
  mitschrift,
  nacherzaehlung,
  nachricht,
  nebenfrage,
  planaenderung,
  notiz,
  notizBild,
  ordner,
  planungThema,
  reibung,
  schritt,
  session,
  sessionLernziel,
  skizze,
  tagebuch,
  termin,
  thema,
  todo,
  ueberspringen,
  versuch,
} from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import { geteilteOrdnen, mitErstemThema, ohneSession, ohneThema, themenGeteilter, vonBesitzer } from "./dokumente/besitz";
import { fehlerZahl } from "./fehler";
import { BILD_ADRESSE, bilderIn } from "./notiz-markdown";
import { markdownDerVerlinkendenErneuern, markdownLesen, markdownMitSkizzeErneuern, markdownZumDokumentErneuern } from "./notizen";
import { svgBloeckeKuerzen, svgSuchtext } from "../shared/svg-diagramm";
import { alleEintraegeLesen } from "./mitschrift";
import { idAusPfad, type Angemeldet } from "./http";
import {
  PAPIERKORB_ARTEN,
  PAPIERKORB_EINTRAG_ARTEN,
  PLANUNG_UMSETZUNGSFRAGEN,
  PLANUNG_ZIELFRAGEN,
  type Fehler,
  type NotizBlock,
  type PapierkorbArt,
  type PapierkorbEintrag,
  type SessionLoeschenWahl,
  type SessionUmfang,
  type ThemaLoeschenWahl,
  type ThemaUmfang,
  type PapierkorbEintragArt,
} from "../shared/schemas";

/** Wie lange ein Eintrag im Papierkorb liegt, bevor das Aufräumen ihn endgültig löscht (02-datenmodell.md, "Papierkorb"). */
export const PAPIERKORB_TAGE = 30;

/** Ticket 582: die Antworten eines Tagebucheintrags für die Wortsuche unter Inhalte und im Papierkorb. */
export const tagebuchText = sql<string>`concat_ws(E'\n', nullif(${tagebuch.satz}, ''), nullif(${tagebuch.prioritaeten}, ''), nullif(${tagebuch.fokus}, ''),
  nullif(${tagebuch.gelungen}, ''), nullif(${tagebuch.hindernis}, ''), nullif(${tagebuch.vorhaben}, ''))`;

/** Ticket 583: die Antworten zu einem Thema der Planung für die Wortsuche im Papierkorb. */
const planungText = sql<string>`concat_ws(E'\n', ${sql.join(
  [...PLANUNG_ZIELFRAGEN, ...PLANUNG_UMSETZUNGSFRAGEN].map((f) => sql`nullif(${planungThema[f]}, '')`),
  sql`, `,
)})`;

/** Ticket 361: Nur diese Arten haben einen Text neben dem Titel, den die Suche im Papierkorb mitliest. */
const TABELLEN = {
  notiz: { tabelle: notiz, titel: notiz.titel, text: notiz.markdown },
  // Ticket 793: Eine Mitschrift trägt den Namen ihrer Session, ihr Text steht in ihrer Notiz.
  mitschrift: {
    tabelle: mitschrift,
    titel: sql`(SELECT s.name FROM session s WHERE s.id = mitschrift.session_id)`,
    text: sql`(SELECT n.markdown FROM notiz n WHERE n.mitschrift_id = mitschrift.id)`,
  },
  skizze: { tabelle: skizze, titel: skizze.titel },
  diagramm: { tabelle: diagramm, titel: diagramm.titel },
  karteikarte: { tabelle: karteikarte, titel: karteikarte.frage, text: karteikarte.antwort },
  todo: { tabelle: todo, titel: todo.titel },
  tagebuch: {
    tabelle: tagebuch,
    // Ohne Worte, damit der Titel in jeder Sprache stimmt: der Tag oder die Spanne der Woche.
    titel: sql`CASE WHEN ${tagebuch.art} = 'tag' THEN to_char(${tagebuch.datum}, 'FMDD.FMMM.YYYY')
      ELSE to_char(${tagebuch.datum}, 'FMDD.FMMM.') || '–' || to_char(${tagebuch.datum} + 6, 'FMDD.FMMM.YYYY') END`,
    text: tagebuchText,
  },
  planung: { tabelle: planungThema, titel: sql`(SELECT name FROM thema WHERE thema.id = ${planungThema.themaId})`, text: planungText },
  dokument: { tabelle: dokument, titel: dokument.dateiname },
  thema: { tabelle: thema, titel: thema.name },
  ordner: { tabelle: ordner, titel: ordner.name },
  session: { tabelle: session, titel: session.name, text: session.schwerpunkt },
  lernziel: { tabelle: lernziel, titel: lernziel.wortlaut, text: lernziel.erkennbarAn },
} as const;

/**
 * Ticket 190: Was mit einem Ordner, Thema oder einer Session (Ticket 198) in den Papierkorb gehen kann. `geloescht_mit`
 * nennt dann die Wurzel; im Papierkorb steht nur diese, und sie nimmt die Zeilen beim Wiederherstellen mit zurück.
 */
const MITNEHMBAR = [notiz, todo, dokument, session, thema, ordner, versuch, mitschrift] as const;
type Mitnehmbar = (typeof MITNEHMBAR)[number];

/** Nicht mit einem Ordner oder Thema in den Papierkorb gegangen. Skizzen, Diagramme und Karten gehen nie mit. */
function selbstGeloescht(art: PapierkorbArt): SQL | undefined {
  // Ticket 198: Eine Session, die das Aufräumen bis auf ihre Zeile geleert hat, liegt nicht mehr im Papierkorb.
  if (art === "session") return and(isNull(session.geloeschtMit), isNull(session.geleertAm));
  // Ticket 583: Liegt auch das Thema im Papierkorb, kommt zuerst dieses zurück. Ohne es wäre der Teil der Planung unsichtbar.
  if (art === "planung") return sql`EXISTS (SELECT 1 FROM ${thema} WHERE ${thema.id} = ${planungThema.themaId} AND ${thema.geloeschtAm} IS NULL)`;
  const { tabelle } = TABELLEN[art];
  return "geloeschtMit" in tabelle ? isNull(tabelle.geloeschtMit) : undefined;
}

/**
 * Macht für den Rest der Transaktion `tx` sichtbar, was im Papierkorb liegt. Sonst blendet die Row-Level Security es
 * aus (Migration 0090), für Turny, Suche, Inhalte und jede andere Abfrage.
 */
export async function papierkorbSehen(tx: AppDb): Promise<void> {
  await tx.execute(sql`SELECT set_config('turned.papierkorb', 'an', true)`);
}

/**
 * Führt `arbeit` aus, während der Papierkorb sichtbar ist, und stellt danach den Stand von vorher her. So bleibt er
 * sichtbar, wenn ein Aufruf darin selbst `mitPapierkorb` nutzt, etwa im Datenexport (Ticket 193).
 */
export async function mitPapierkorb<T>(tx: AppDb, arbeit: () => Promise<T>): Promise<T> {
  const { rows } = await tx.execute<{ vorher: string | null }>(sql`SELECT current_setting('turned.papierkorb', true) AS vorher`);
  await papierkorbSehen(tx);
  try {
    return await arbeit();
  } finally {
    await tx.execute(sql`SELECT set_config('turned.papierkorb', ${rows[0]?.vorher ?? ""}, true)`);
  }
}

/**
 * Legt die Zeile in den Papierkorb. Falsch, wenn es sie für die Person nicht gibt oder sie schon dort liegt. Die
 * Row-Level Security lässt nur Zeilen der Person zu, bei Skizzen nur solche unter Skizzen (Migration 0055).
 */
export async function inPapierkorbLegen(tx: AppDb, art: PapierkorbArt, id: string): Promise<boolean> {
  const { tabelle } = TABELLEN[art];
  // Das Setzen braucht den sichtbaren Papierkorb: Die neue Zeile muss die Regel für SELECT erfüllen.
  const zeilen = await mitPapierkorb(tx, () =>
    tx
      .update(tabelle)
      .set({ geloeschtAm: sql`now()` })
      .where(and(eq(tabelle.id, id), isNull(tabelle.geloeschtAm)))
      .returning({ id: tabelle.id }),
  );
  if (zeilen.length === 0) return false;
  await verweiseErneuern(tx, art, id);
  return true;
}

/**
 * Das Markdown einer Notiz für Turny nennt Skizzen darin und Notizen, auf die sie zeigt, Ticket 197 auch Seiten und
 * Markierungen von Dokumenten. Kommt eine davon in den Papierkorb oder zurück, schreibt der Server das Markdown dieser Notizen neu, ohne das, was im Papierkorb liegt.
 */
async function verweiseErneuern(tx: AppDb, art: PapierkorbArt, id: string): Promise<void> {
  if (art === "skizze") await markdownMitSkizzeErneuern(tx, id);
  if (art === "notiz") await markdownDerVerlinkendenErneuern(tx, id);
  if (art === "mitschrift") await markdownDerVerlinkendenErneuern(tx, id, "mitschrift");
  if (art === "dokument") await markdownZumDokumentErneuern(tx, id);
}

/**
 * Ticket 199: Nach dem Legen eines Ordners, Themas oder einer Session in den Papierkorb, bei ausgeblendetem Papierkorb:
 * erneuert die Verweise auf die Notizen und Dokumente, die mit `wurzel` gingen, wie bei einzeln gelöschten.
 */
async function verweiseDerMitgenommenenErneuern(tx: AppDb, wurzel: string): Promise<void> {
  const [notizen, dokumente] = await mitPapierkorb(tx, async () => [
    await tx.select({ id: notiz.id }).from(notiz).where(eq(notiz.geloeschtMit, wurzel)),
    await tx.select({ id: dokument.id }).from(dokument).where(eq(dokument.geloeschtMit, wurzel)),
  ]);
  for (const n of notizen) await verweiseErneuern(tx, "notiz", n.id);
  for (const d of dokumente) await verweiseErneuern(tx, "dokument", d.id);
}

/** Alles im Papierkorb der Person in `tx`, zuletzt Gelöschtes zuerst. */
export async function papierkorbLesen(tx: AppDb): Promise<PapierkorbEintrag[]> {
  return mitPapierkorb(tx, async () => {
    const eintraege: PapierkorbEintrag[] = [];
    for (const art of Object.keys(TABELLEN) as PapierkorbArt[]) {
      const eintrag: { tabelle: (typeof TABELLEN)[PapierkorbArt]["tabelle"]; titel: SQL | AnyPgColumn; text?: SQL | AnyPgColumn } = TABELLEN[art];
      const { tabelle, titel } = eintrag;
      const zeilen = await tx
        .select({ id: tabelle.id, titel: sql<string>`${titel}`, text: sql<string>`coalesce(${eintrag.text ?? sql`''`}, '')`, geloeschtAm: tabelle.geloeschtAm })
        .from(tabelle)
        .where(and(isNotNull(tabelle.geloeschtAm), selbstGeloescht(art)))
        .orderBy(desc(tabelle.geloeschtAm));
      for (const z of zeilen) {
        if (z.geloeschtAm) eintraege.push({ art, id: z.id, titel: z.titel, text: svgBloeckeKuerzen(z.text, svgSuchtext), geloeschtAm: z.geloeschtAm.toISOString() });
      }
    }
    // Ticket 192: Bilder, die die Person aus dem Text einer Notiz gelöscht hat. Liegt die Notiz selbst im Papierkorb,
    // gehen ihre Bilder mit ihr und stehen nicht einzeln da.
    const bilder = await tx
      .select({ id: notizBild.id, titel: notiz.titel, geloeschtAm: notizBild.entferntAm })
      .from(notizBild)
      .innerJoin(notiz, eq(notiz.id, notizBild.notizId))
      .where(and(isNotNull(notizBild.entferntAm), isNull(notiz.geloeschtAm)));
    for (const b of bilder) {
      if (b.geloeschtAm) eintraege.push({ art: "bild", id: b.id, titel: b.titel, text: "", geloeschtAm: b.geloeschtAm.toISOString() });
    }
    return eintraege.sort((a, b) => b.geloeschtAm.localeCompare(a.geloeschtAm));
  });
}

/**
 * Holt die Zeile aus dem Papierkorb zurück, einen Ordner oder ein Thema samt allem, was mit ihm ging. Liegt ihr Ordner
 * oder ihr Thema inzwischen im Papierkorb, kommt sie unter "Nicht zugeordnet", ein Ordner samt Inhalt auf die oberste
 * Ebene (Tickets 190 und 596). Falsch, wenn sie für die Person nicht selbst im Papierkorb liegt. Ein Teil der Planung braucht dazu seine
 * Lerntermine und die Uhr, ihn holt `planungsteilWiederherstellen` (planung.ts).
 */
export async function wiederherstellen(tx: AppDb, art: PapierkorbEintragArt, id: string): Promise<boolean> {
  if (art === "bild") return bildWiederherstellen(tx, id);
  const { tabelle } = TABELLEN[art];
  if (art === "tagebuch") await neuenTagebucheintragWeglegen(tx, id);
  if (art === "mitschrift") await neueMitschriftWeglegen(tx, id);
  const zurueck = await mitPapierkorb(tx, async () => {
    if (art === "lernziel") await nummerFreimachen(tx, id);
    const zeilen = await tx
      .update(tabelle)
      .set({ geloeschtAm: null })
      .where(and(eq(tabelle.id, id), isNotNull(tabelle.geloeschtAm), selbstGeloescht(art)))
      .returning({ id: tabelle.id });
    if (zeilen.length === 0) return null;
    const notizen: string[] = [];
    const dokumente: string[] = [];
    if (art === "ordner" || art === "thema" || art === "session") {
      await verdraengteMitschriftenLoesen(tx, id);
      for (const t of MITNEHMBAR) {
        const mit = await tx.update(t).set({ geloeschtAm: null, geloeschtMit: null }).where(eq(t.geloeschtMit, id)).returning({ id: t.id });
        if (t === notiz) notizen.push(...mit.map((n) => n.id));
        if (t === dokument) dokumente.push(...mit.map((d) => d.id));
      }
    }
    // Ticket 759: Mit dem Thema kommen seine geteilten Dokumente, auch die, die ein später gelöschtes Thema mitnahm.
    if (art === "ordner" || art === "thema" || art === "dokument") dokumente.push(...(await geteilteOrdnen(tx)));
    return { notizen, dokumente };
  });
  if (zurueck === null) return false;
  await ortPruefen(tx, art, id);
  await verweiseErneuern(tx, art, id);
  for (const n of zurueck.notizen) await verweiseErneuern(tx, "notiz", n);
  for (const d of zurueck.dokumente) await verweiseErneuern(tx, "dokument", d);
  return true;
}

/**
 * Ticket 757: Trägt inzwischen ein anderes Lernziel die Kurznummer von `id`, bekommt dieses vor dem Wiederherstellen die
 * kleinste freie. Mit sichtbarem Papierkorb aufrufen.
 */
async function nummerFreimachen(tx: AppDb, id: string): Promise<void> {
  const [l] = await tx.select({ nr: lernziel.nr, themaId: lernziel.themaId, sessionId: lernziel.sessionId }).from(lernziel).where(and(eq(lernziel.id, id), isNotNull(lernziel.geloeschtAm)));
  if (!l) return;
  if (l.themaId !== null) await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, l.themaId)).for("update");
  else if (l.sessionId !== null) await tx.select({ id: session.id }).from(session).where(eq(session.id, l.sessionId)).for("update");
  const belegt = await belegteNummern(tx, l.themaId === null ? { sessionId: l.sessionId ?? "" } : { themaId: l.themaId });
  if (belegt.has(l.nr)) await tx.update(lernziel).set({ nr: freieNummern(belegt, 1)[0] ?? 0 }).where(eq(lernziel.id, id));
}

/**
 * Ticket 582: Vor dem Wiederherstellen des Tagebucheintrags `id`: Hat der Tag oder die Woche inzwischen einen neuen
 * Eintrag, kommt der neue in den Papierkorb. So geht keiner der beiden verloren.
 */
async function neuenTagebucheintragWeglegen(tx: AppDb, id: string): Promise<void> {
  await mitPapierkorb(tx, () =>
    tx.execute(sql`
      UPDATE tagebuch AS neu SET geloescht_am = now() FROM tagebuch AS alt
      WHERE alt.id = ${id} AND alt.geloescht_am IS NOT NULL
        AND neu.person_id = alt.person_id AND neu.art = alt.art AND neu.datum = alt.datum AND neu.geloescht_am IS NULL`),
  );
}

/**
 * Ticket 793: Vor dem Wiederherstellen der Mitschrift `id`: Hat ihre Session inzwischen eine neue, kommt die neue in den
 * Papierkorb, wie beim Tagebuch.
 */
async function neueMitschriftWeglegen(tx: AppDb, id: string): Promise<void> {
  const weg = await mitPapierkorb(tx, async () => {
    const { rows } = await tx.execute<{ id: string }>(sql`
      UPDATE mitschrift AS neu SET geloescht_am = now() FROM mitschrift AS alt
      WHERE alt.id = ${id} AND alt.geloescht_am IS NOT NULL AND alt.geloescht_mit IS NULL
        AND neu.session_id = alt.session_id AND neu.geloescht_am IS NULL
      RETURNING neu.id`);
    return rows;
  });
  for (const m of weg) await verweiseErneuern(tx, "mitschrift", m.id);
}

/**
 * Ticket 793: Vor dem Wiederherstellen von `wurzel`, mit sichtbarem Papierkorb: Holte die Person inzwischen eine ältere
 * Mitschrift derselben Session zurück, bleibt die mit `wurzel` gegangene als eigener Eintrag im Papierkorb.
 */
async function verdraengteMitschriftenLoesen(tx: AppDb, wurzel: string): Promise<void> {
  await tx.execute(sql`
    UPDATE mitschrift AS m SET geloescht_mit = NULL
    WHERE m.geloescht_mit = ${wurzel}
      AND EXISTS (SELECT 1 FROM mitschrift AS da WHERE da.session_id = m.session_id AND da.geloescht_am IS NULL)`);
}

/** Bedingung: Die Zeile nennt einen Ordner, den die Person nicht sieht, weil er im Papierkorb liegt. */
function ordnerFort(spalte: AnyPgColumn): SQL {
  return sql`${spalte} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${ordner} WHERE ${ordner.id} = ${spalte})`;
}

/** Wie `ordnerFort`, für ein Thema. */
function themaFort(spalte: AnyPgColumn): SQL {
  return sql`${spalte} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${thema} WHERE ${thema.id} = ${spalte})`;
}

/** Wie `ordnerFort`, für eine Session. */
function sessionFort(spalte: AnyPgColumn): SQL {
  return sql`${spalte} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${session} WHERE ${session.id} = ${spalte})`;
}

/**
 * Nach dem Wiederherstellen, bei ausgeblendetem Papierkorb: Liegt der Ordner oder das Thema der Zeile im Papierkorb,
 * kommt sie unter "Nicht zugeordnet" (Ticket 190). Sonst bliebe sie wiederhergestellt und doch unsichtbar.
 */
async function ortPruefen(tx: AppDb, art: PapierkorbArt, id: string): Promise<void> {
  switch (art) {
    case "notiz":
      await tx.update(notiz).set({ ordnerId: null }).where(and(eq(notiz.id, id), ordnerFort(notiz.ordnerId)));
      await tx.update(notiz).set({ themaId: null, ordnerId: null }).where(and(eq(notiz.id, id), themaFort(notiz.themaId)));
      return;
    case "todo":
      await tx.update(todo).set({ ordnerId: null }).where(and(eq(todo.id, id), ordnerFort(todo.ordnerId)));
      await tx.update(todo).set({ themaId: null }).where(and(eq(todo.id, id), themaFort(todo.themaId)));
      return;
    case "dokument":
      await tx.update(dokument).set({ ordnerId: null }).where(and(eq(dokument.id, id), ordnerFort(dokument.ordnerId)));
      // Ticket 198: Ein Dokument eines Themas oder einer Session, das im Papierkorb liegt, kommt unter "Nicht zugeordnet".
      await tx.update(dokument).set({ themaId: null }).where(and(eq(dokument.id, id), themaFort(dokument.themaId)));
      await tx.update(dokument).set({ sessionId: null }).where(and(eq(dokument.id, id), sessionFort(dokument.sessionId)));
      return;
    case "thema":
      await tx.update(thema).set({ ordnerId: null }).where(and(eq(thema.id, id), ordnerFort(thema.ordnerId)));
      return;
    case "ordner":
      await tx.update(ordner).set({ oberordnerId: null }).where(and(eq(ordner.id, id), ordnerFort(ordner.oberordnerId)));
      await themaDesOrdnersPruefen(tx, id);
      return;
    case "session":
      await tx.update(session).set({ themaId: null, ordnerId: null }).where(and(eq(session.id, id), themaFort(session.themaId)));
      await tx.update(session).set({ ordnerId: null }).where(and(eq(session.id, id), ordnerFort(session.ordnerId)));
      return;
    default:
      return;
  }
}

/**
 * Ticket 596: Liegt das Thema des wiederhergestellten Ordners `id` im Papierkorb, wird er mit seinen Unterordnern ein
 * gewöhnlicher Ordner auf der obersten Ebene, seine Sessions und Notizen stehen darin ohne Thema. Was vom Thema sichtbar
 * ist, kam gerade mit `id`: Alles andere ging mit dem Thema.
 */
async function themaDesOrdnersPruefen(tx: AppDb, id: string): Promise<void> {
  const [o] = await tx.select({ themaId: ordner.themaId }).from(ordner).where(and(eq(ordner.id, id), themaFort(ordner.themaId)));
  const themaId = o?.themaId;
  if (!themaId) return;
  const baum = await tx.select({ id: ordner.id, oberordnerId: ordner.oberordnerId }).from(ordner).where(eq(ordner.themaId, themaId));
  const ids = baum.map((z) => z.id);
  // Einzeln Gelöschtes bleibt beim Thema im Papierkorb. Es verlässt den Ordner, sonst läge es nach dem Wiederherstellen
  // unsichtbar in einem Ordner ausserhalb seines Themas.
  await mitPapierkorb(tx, async () => {
    await tx.update(session).set({ ordnerId: null }).where(and(inArray(session.ordnerId, ids), isNotNull(session.geloeschtAm)));
    await tx.update(notiz).set({ ordnerId: null }).where(and(inArray(notiz.ordnerId, ids), isNotNull(notiz.geloeschtAm)));
    await tx.update(ordner).set({ oberordnerId: null }).where(and(inArray(ordner.oberordnerId, ids), isNotNull(ordner.geloeschtAm)));
  });
  // Der Trigger `ordner_im_selben_thema` prüft jede Zeile einzeln gegen ihren Oberordner: erst alle lösen, dann einhängen.
  await tx.update(ordner).set({ themaId: null, oberordnerId: null }).where(inArray(ordner.id, ids));
  for (const { id: unter, oberordnerId } of baum) {
    if (oberordnerId) await tx.update(ordner).set({ oberordnerId }).where(eq(ordner.id, unter));
  }
  await tx.update(session).set({ themaId: null }).where(eq(session.themaId, themaId));
  await tx.update(notiz).set({ themaId: null }).where(eq(notiz.themaId, themaId));
}

/** Legt, was `bedingung` trifft und nicht schon im Papierkorb liegt, mit `wurzel` in den Papierkorb. Gibt die IDs zurück. */
async function mitnehmen(tx: AppDb, wurzel: string, tabelle: Mitnehmbar, bedingung: SQL | undefined): Promise<string[]> {
  const zeilen = await tx
    .update(tabelle)
    .set({ geloeschtAm: sql`now()`, geloeschtMit: wurzel })
    .where(and(bedingung, isNull(tabelle.geloeschtAm)))
    .returning({ id: tabelle.id });
  return zeilen.map((z) => z.id);
}

/**
 * Was ein Thema mitnimmt (02-datenmodell.md, Regel "Papierkorb"): Sessions, Dokumente und eigene Notizen nach `wahl`,
 * die übrigen kommen unter "Nicht zugeordnet". Ein Dokument, das in einem anderen Thema steht, bleibt dort (ADR 0018).
 * Lernziele, Termine und Karteikarten gehen immer mit; sie tragen keine
 * eigene Spalte, die Row-Level Security blendet sie mit ihrem Thema aus (Migration 0096). Todos gehen nie mit.
 */
async function themaInhaltMitnehmen(tx: AppDb, wurzel: string, themaIds: string[], wahl: ThemaLoeschenWahl): Promise<void> {
  if (themaIds.length === 0) return;
  const imThema = (spalte: AnyPgColumn) => inArray(spalte, themaIds);
  if (wahl.sessions) {
    await mitnehmen(tx, wurzel, session, imThema(session.themaId));
    // Ticket 198: Versuche und Mitschrift gehen mit ihrer Session, auch die einer Session, die schon im Papierkorb liegt
    // und sie behielt: Ihre Lernziele gehen mit dem Thema.
    const sessionen = tx.select({ id: session.id }).from(session).where(imThema(session.themaId));
    await mitnehmen(tx, wurzel, versuch, inArray(versuch.sessionId, sessionen));
    await mitnehmen(tx, wurzel, mitschrift, inArray(mitschrift.sessionId, sessionen));
  } else await tx.update(session).set({ themaId: null, ordnerId: null }).where(and(imThema(session.themaId), isNull(session.geloeschtAm)));
  // Ticket 156: Ein Versuch beim Wiederholen hat keine Session. Er geht wie seine Karteikarte immer mit dem Thema.
  const ziele = tx.select({ id: lernziel.id }).from(lernziel).where(imThema(lernziel.themaId));
  await mitnehmen(tx, wurzel, versuch, and(isNull(versuch.sessionId), inArray(versuch.lernzielId, ziele)));
  await geteilteOrdnen(tx);
  for (const id of themaIds) {
    if (wahl.dokumente) await mitnehmen(tx, wurzel, dokument, mitErstemThema(id));
    else await ohneThema(tx, id);
  }
  if (wahl.notizen) await mitnehmen(tx, wurzel, notiz, imThema(notiz.themaId));
  else await tx.update(notiz).set({ themaId: null, ordnerId: null }).where(and(imThema(notiz.themaId), isNull(notiz.geloeschtAm)));
  await tx.update(todo).set({ themaId: null }).where(and(imThema(todo.themaId), isNull(todo.geloeschtAm)));
  // Ticket 577: Die Ordner im Thema gehen immer mit. Was bleibt, steht danach ohne Ordner da.
  await mitnehmen(tx, wurzel, ordner, imThema(ordner.themaId));
}

/**
 * Ticket 190: legt das Thema mit dem, was die Person in der Warnung gewählt hat, in den Papierkorb. Falsch, wenn es das
 * Thema für die Person nicht gibt oder es schon dort liegt.
 */
export async function themaInPapierkorbLegen(tx: AppDb, id: string, wahl: ThemaLoeschenWahl): Promise<boolean> {
  const gelegt = await mitPapierkorb(tx, async () => {
    const zeilen = await tx
      .update(thema)
      .set({ geloeschtAm: sql`now()` })
      .where(and(eq(thema.id, id), isNull(thema.geloeschtAm)))
      .returning({ id: thema.id });
    if (zeilen.length === 0) return false;
    await themaInhaltMitnehmen(tx, id, [id], wahl);
    return true;
  });
  if (!gelegt) return false;
  await verweiseDerMitgenommenenErneuern(tx, id);
  return true;
}

/**
 * Ticket 198: legt die Session mit dem, was die Person in der Warnung gewählt hat, in den Papierkorb (02-datenmodell.md,
 * Regel "Papierkorb"). Gespräch und Plan gehen immer mit, die Row-Level Security blendet sie mit der Session aus.
 * Abgewählte Dokumente kommen unter "Nicht zugeordnet", abgewählte Mitschrift und Versuche bleiben sichtbar. Karteikarten
 * und Lernziele hängen nicht an der Session und bleiben. Falsch, wenn es die Session für die Person nicht gibt oder sie
 * schon dort liegt.
 */
export async function sessionInPapierkorbLegen(tx: AppDb, id: string, wahl: SessionLoeschenWahl): Promise<boolean> {
  const gelegt = await mitPapierkorb(tx, async () => {
    const gelegt = await tx
      .update(session)
      .set({ geloeschtAm: sql`now()` })
      .where(and(eq(session.id, id), isNull(session.geloeschtAm)))
      .returning({ id: session.id });
    if (gelegt.length === 0) return false;
    if (wahl.fehler) await mitnehmen(tx, id, versuch, eq(versuch.sessionId, id));
    else {
      // "Meine Fehler" zählt nur Antworten aus dem Hauptgespräch (Ticket 164). Das Gespräch ist gleich verborgen und nach
      // dem Aufräumen gelöscht, darum hält der Versuch fest, ob seine Antwort dort stand.
      await tx
        .update(versuch)
        .set({
          antwortImGespraech: sql`EXISTS (SELECT 1 FROM ${nachricht} WHERE ${nachricht.id} = ${versuch.antwortNachrichtId} AND ${nachricht.sessionId} = ${versuch.sessionId})`,
        })
        .where(and(eq(versuch.sessionId, id), isNull(versuch.geloeschtAm)));
    }
    if (wahl.mitschrift) await mitnehmen(tx, id, mitschrift, eq(mitschrift.sessionId, id));
    if (wahl.dokumente) await mitnehmen(tx, id, dokument, vonBesitzer({ art: "session", sessionId: id }));
    else await ohneSession(tx, id);
    return true;
  });
  if (gelegt) await verweiseDerMitgenommenenErneuern(tx, id);
  return gelegt;
}

/** Ticket 198: was an der Session hängt und zur Wahl steht, für die Warnung. Null, wenn es die Session für die Person nicht gibt. */
export async function sessionUmfang(tx: AppDb, id: string): Promise<SessionUmfang | null> {
  const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, id));
  if (!s) return null;
  const [d] = await tx.select({ n: count() }).from(dokument).where(vonBesitzer({ art: "session", sessionId: id }));
  // Ticket 204: gezählt werden die Einträge, wie Turny sie liest.
  const m = [...(await alleEintraegeLesen(tx, id)).values()][0];
  return { dokumente: d?.n ?? 0, mitschrift: m?.eintraege.length ?? 0, fehler: await fehlerZahl(tx, id) };
}

/** Ticket 190: wie viel am Thema hängt, für die Warnung vor dem Löschen. Null, wenn es das Thema für die Person nicht gibt. */
export async function themaUmfang(tx: AppDb, id: string): Promise<ThemaUmfang | null> {
  const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, id));
  if (!t) return null;
  const zahl = async (tabelle: AnyPgTable, bedingung: SQL | undefined) => (await tx.select({ n: count() }).from(tabelle).where(bedingung))[0]?.n ?? 0;
  // Ticket 759: Geteilte Dokumente bleiben in ihren anderen Themen und stehen nicht zur Wahl.
  const geteilte = [...(await themenGeteilter(tx)).values()].filter((themen) => themen.some((x) => x.id === id)).length;
  return {
    sessions: await zahl(session, eq(session.themaId, id)),
    dokumente: (await zahl(dokument, vonBesitzer({ art: "thema", themaId: id }))) - geteilte,
    geteilteDokumente: geteilte,
    notizen: await zahl(notiz, eq(notiz.themaId, id)),
    lernziele: await zahl(lernziel, eq(lernziel.themaId, id)),
    termine: await zahl(termin, eq(termin.themaId, id)),
    karteikarten: (
      await tx.select({ n: count() }).from(karteikarte).innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId)).where(eq(lernziel.themaId, id))
    )[0]?.n ?? 0,
  };
}

/**
 * Ticket 190: legt den Ordner samt Inhalt in den Papierkorb (02-datenmodell.md, "auch einen Ordner samt Inhalt"):
 * Unterordner, Themen mit allem, was an ihnen hängt, eigene Notizen, Todos und Dokumente. Was schon im Papierkorb liegt,
 * bleibt ein eigener Eintrag. Falsch, wenn es den Ordner für die Person nicht gibt oder er schon dort liegt.
 */
export async function ordnerInPapierkorbLegen(tx: AppDb, id: string): Promise<boolean> {
  const gelegt = await mitPapierkorb(tx, async () => {
    const zeilen = await tx
      .update(ordner)
      .set({ geloeschtAm: sql`now()` })
      .where(and(eq(ordner.id, id), isNull(ordner.geloeschtAm)))
      .returning({ id: ordner.id });
    if (zeilen.length === 0) return false;
    const { rows } = await tx.execute<{ id: string }>(sql`
      WITH RECURSIVE baum AS (
        SELECT id FROM ${ordner} WHERE oberordner_id = ${id} AND geloescht_am IS NULL
        UNION
        SELECT o.id FROM ${ordner} o JOIN baum b ON o.oberordner_id = b.id WHERE o.geloescht_am IS NULL
      )
      SELECT id FROM baum`);
    const unter = rows.map((r) => r.id);
    const alle = [id, ...unter];
    if (unter.length > 0) await mitnehmen(tx, id, ordner, inArray(ordner.id, unter));
    const themen = await mitnehmen(tx, id, thema, inArray(thema.ordnerId, alle));
    await mitnehmen(tx, id, notiz, inArray(notiz.ordnerId, alle));
    await mitnehmen(tx, id, todo, inArray(todo.ordnerId, alle));
    await mitnehmen(tx, id, dokument, inArray(dokument.ordnerId, alle));
    // Ticket 340: Sessions im Ordner gehen mit, wie Notizen und Dokumente, seit Ticket 596 jede mit Versuchen und Mitschrift.
    const sessionen = await mitnehmen(tx, id, session, inArray(session.ordnerId, alle));
    await mitnehmen(tx, id, versuch, inArray(versuch.sessionId, sessionen));
    await mitnehmen(tx, id, mitschrift, inArray(mitschrift.sessionId, sessionen));
    await themaInhaltMitnehmen(tx, id, themen, { sessions: true, dokumente: true, notizen: true });
    return true;
  });
  if (!gelegt) return false;
  await verweiseDerMitgenommenenErneuern(tx, id);
  return true;
}

/**
 * Aus Ticket 112, Ticket 192: legt bei jedem Speichern des Inhalts die Bilder der Notiz in den Papierkorb, die `neu` nicht
 * mehr zeigt, mit ihrem Block und der Stelle in `alt`. Ein wieder eingefügtes Bild, etwa mit "Rückgängig" im Editor,
 * kommt aus dem Papierkorb heraus.
 */
export async function bilderNachfuehren(tx: AppDb, notizId: string, alt: NotizBlock[], neu: NotizBlock[]): Promise<void> {
  const gezeigt = bilderIn(neu);
  const dieser = eq(notizBild.notizId, notizId);
  const entfernt = await tx
    .select({ id: notizBild.id })
    .from(notizBild)
    .where(and(dieser, isNull(notizBild.entferntAm), gezeigt.length > 0 ? notInArray(notizBild.id, gezeigt) : undefined));
  const stellen = bildStellen(alt);
  for (const { id } of entfernt) {
    const stelle = stellen.get(id);
    await tx
      .update(notizBild)
      .set({ entferntAm: sql`now()`, entferntBlock: stelle?.block ?? null, entferntNach: stelle?.nach ?? null })
      .where(eq(notizBild.id, id));
  }
  if (gezeigt.length > 0) {
    await tx
      .update(notizBild)
      .set({ entferntAm: null, entferntBlock: null, entferntNach: null })
      .where(and(dieser, isNotNull(notizBild.entferntAm), inArray(notizBild.id, gezeigt)));
  }
}

/**
 * Wo jedes Bild in `bloecke` steht: sein Block und die ID des Blocks davor, beim ersten Block einer eingerückten Liste die
 * des Blocks darüber, beim ersten Block der Notiz null.
 */
function bildStellen(bloecke: NotizBlock[]): Map<string, { block: NotizBlock; nach: string | null }> {
  const stellen = new Map<string, { block: NotizBlock; nach: string | null }>();
  const sammeln = (liste: NotizBlock[], darueber: string | null) => {
    liste.forEach((b, i) => {
      const url = typeof b.props.url === "string" ? b.props.url : "";
      const bildId = b.type === "image" ? BILD_ADRESSE.exec(url)?.[1] : undefined;
      if (bildId && !stellen.has(bildId)) stellen.set(bildId, { block: b, nach: liste[i - 1]?.id ?? darueber });
      sammeln(b.children, b.id);
    });
  };
  sammeln(bloecke, null);
  return stellen;
}

/** Setzt `block` hinter den Block `nach`, bei null an den Anfang. Gibt es `nach` nicht mehr, kommt `block` ans Ende. */
function einsetzen(bloecke: NotizBlock[], block: NotizBlock, nach: string | null): NotizBlock[] {
  if (nach === null) return [block, ...bloecke];
  const suchen = (liste: NotizBlock[]): NotizBlock[] | null => {
    const i = liste.findIndex((b) => b.id === nach);
    if (i >= 0) return [...liste.slice(0, i + 1), block, ...liste.slice(i + 1)];
    for (const [j, b] of liste.entries()) {
      const kinder = suchen(b.children);
      if (kinder) return liste.map((x, k) => (k === j ? { ...x, children: kinder } : x));
    }
    return null;
  };
  return suchen(bloecke) ?? [...bloecke, block];
}

/**
 * Ticket 192: bringt ein Bild aus dem Papierkorb in den Text seiner Notiz zurück, an seine alte Stelle oder ans Ende.
 * Falsch, wenn das Bild für die Person nicht im Papierkorb liegt oder seine Notiz selbst dort liegt.
 */
async function bildWiederherstellen(tx: AppDb, id: string): Promise<boolean> {
  const [b] = await tx
    .select({ notizId: notizBild.notizId, block: notizBild.entferntBlock, nach: notizBild.entferntNach, inhalt: notiz.inhalt })
    .from(notizBild)
    .innerJoin(notiz, eq(notiz.id, notizBild.notizId))
    .where(and(eq(notizBild.id, id), isNotNull(notizBild.entferntAm)))
    .for("update");
  if (!b) return false;
  // Ein Bild, das nie im Text stand, hat keinen Block: Es bekommt einen und kommt ans Ende.
  const inhalt = b.block
    ? einsetzen(b.inhalt, b.block, b.nach)
    : [...b.inhalt, { id: crypto.randomUUID(), type: "image", props: { url: `/api/notiz-bilder/${id}` }, children: [] }];
  await tx
    .update(notiz)
    .set({ inhalt, markdown: await markdownLesen(tx, inhalt), geaendertAm: sql`now()` })
    .where(eq(notiz.id, b.notizId));
  await tx
    .update(notizBild)
    .set({ entferntAm: null, entferntBlock: null, entferntNach: null })
    .where(eq(notizBild.id, id));
  return true;
}

/**
 * Holt alles dieser Art aus dem Papierkorb zurück, was `bedingung` erfüllt. Für ein neues "Speichern" im Gespräch,
 * nachdem die Person es zurückgenommen hat: Es findet das Gespeicherte wieder, statt ein zweites anzulegen.
 */
export async function ausPapierkorbHolen(tx: AppDb, art: PapierkorbArt, bedingung: SQL): Promise<void> {
  const { tabelle } = TABELLEN[art];
  const zurueck = await mitPapierkorb(tx, () =>
    tx.update(tabelle).set({ geloeschtAm: null }).where(and(bedingung, isNotNull(tabelle.geloeschtAm))).returning({ id: tabelle.id }),
  );
  for (const z of zurueck) await verweiseErneuern(tx, art, z.id);
}

/**
 * Löscht endgültig, was im Papierkorb der Person in `tx` liegt, mit `grenze` nur, was vor ihr hineinkam. Die Bilder einer
 * Notiz gehen über den Fremdschlüssel mit ihr, ebenso Seiten und Markierungen eines Dokuments. Gibt die IDs der Bilder und
 * Dokumente zurück: Ihre Dateien löscht der Aufrufer nach der Transaktion aus der Ablage, erst die Zeilen, dann die Dateien.
 */
export async function endgueltigLoeschen(tx: AppDb, grenze?: Date): Promise<string[]> {
  return mitPapierkorb(tx, async () => {
    const faellig = (spalte: AnyPgColumn) => (grenze ? lt(spalte, grenze) : isNotNull(spalte));
    const notizen = (await tx.select({ id: notiz.id }).from(notiz).where(faellig(notiz.geloeschtAm))).map((n) => n.id);
    const bilder =
      notizen.length === 0
        ? []
        : (await tx.select({ id: notizBild.id }).from(notizBild).where(inArray(notizBild.notizId, notizen))).map((b) => b.id);
    const dokumente = (await tx.select({ id: dokument.id }).from(dokument).where(faellig(dokument.geloeschtAm))).map((d) => d.id);
    for (const art of PAPIERKORB_ARTEN) {
      const { tabelle } = TABELLEN[art];
      if (art === "ordner") await ausOrdnernNehmen(tx, faellig(ordner.geloeschtAm));
      // Ticket 577: Mit einem Thema gehen seine Ordner über den Fremdschlüssel. Vorher verlässt sie, was in ihnen liegt.
      if (art === "thema") {
        const themen = tx.select({ id: thema.id }).from(thema).where(faellig(thema.geloeschtAm));
        await ausOrdnernNehmen(tx, inArray(ordner.themaId, themen));
      }
      if (art === "session") {
        await sessionsLeeren(tx, faellig(session.geloeschtAm));
        continue;
      }
      // Mit einem Thema gehen Sessions, Lernziele, Termine und Karten über die Fremdschlüssel (Ticket 190).
      await tx.delete(tabelle).where(faellig(tabelle.geloeschtAm));
    }
    // Ticket 793: Die Zeile einer geleerten Session blieb nur wegen dem, was die Person behielt. Ist nichts mehr da, geht sie.
    await tx.delete(session).where(
      and(
        isNotNull(session.geleertAm),
        sql`NOT EXISTS (SELECT 1 FROM mitschrift m WHERE m.session_id = session.id)
          AND NOT EXISTS (SELECT 1 FROM versuch v WHERE v.session_id = session.id)
          AND NOT EXISTS (SELECT 1 FROM lernziel l WHERE l.session_id = session.id)`,
      ),
    );
    // Ticket 156: Versuche ohne Session gehen nicht mit einer Session, sondern einzeln.
    await tx.delete(versuch).where(and(isNull(versuch.sessionId), faellig(versuch.geloeschtAm)));
    // Bilder, die die Person aus dem Text einer Notiz gelöscht hat (Ticket 192).
    const entfernt = await tx.delete(notizBild).where(faellig(notizBild.entferntAm)).returning({ id: notizBild.id });
    return [...bilder, ...dokumente, ...entfernt.map((b) => b.id)];
  });
}

/**
 * Ticket 198: löscht die Sessions, die `faellig` trifft, endgültig, samt allem, was mit ihnen ging. Behielt die Person
 * beim Löschen Mitschrift oder Versuche, hängen diese zwingend an der Session: Dann bleibt deren Zeile verborgen, und
 * das Aufräumen löscht Gespräch, Plan und alles andere einzeln. Ebenso, wenn ihre Mitschrift allein im Papierkorb liegt
 * und ihre 30 Tage noch laufen (Ticket 793). Versuche verlieren dabei ihren Schritt.
 */
async function sessionsLeeren(tx: AppDb, faellig: SQL): Promise<void> {
  const ids = (await tx.select({ id: session.id }).from(session).where(and(faellig, isNull(session.geleertAm)))).map((z) => z.id);
  if (ids.length === 0) return;
  const behalten = new Set(
    [
      ...(await tx.select({ id: versuch.sessionId }).from(versuch).where(and(inArray(versuch.sessionId, ids), isNull(versuch.geloeschtAm)))),
      ...(await tx.select({ id: mitschrift.sessionId }).from(mitschrift).where(and(inArray(mitschrift.sessionId, ids), or(isNull(mitschrift.geloeschtAm), isNull(mitschrift.geloeschtMit))))),
    ].flatMap((z) => (z.id === null ? [] : [z.id])),
  );
  const ganz = ids.filter((id) => !behalten.has(id));
  if (ganz.length > 0) await tx.delete(session).where(inArray(session.id, ganz));
  const leer = [...behalten];
  if (leer.length === 0) return;
  await tx.delete(versuch).where(and(inArray(versuch.sessionId, leer), isNotNull(versuch.geloeschtAm)));
  await tx.delete(mitschrift).where(and(inArray(mitschrift.sessionId, leer), isNotNull(mitschrift.geloeschtMit)));
  await tx.delete(nachricht).where(inArray(nachricht.sessionId, leer));
  await tx.delete(schritt).where(inArray(schritt.sessionId, leer));
  for (const t of [nebenfrage, nacherzaehlung, befinden, reibung, lernhandlung, ueberspringen, sessionLernziel, planaenderung]) {
    await tx.delete(t).where(inArray(t.sessionId, leer));
  }
  await tx.update(session).set({ geleertAm: sql`now()`, kompaktiertDurch: [], kompaktiertBis: null, abrufAntwort: null }).where(inArray(session.id, leer));
}

/**
 * Vor dem endgültigen Löschen der Ordner, die `faellig` trifft: Was in ihnen liegt und bleibt, weil es später in den
 * Papierkorb kam, kommt unter "Nicht zugeordnet" oder auf die oberste Ebene. Die Fremdschlüssel auf ordner lassen
 * Ordner mit Inhalt nicht löschen. Was zugleich fällig war, hat die Schleife schon gelöscht.
 */
async function ausOrdnernNehmen(tx: AppDb, faellig: SQL): Promise<void> {
  const ids = (await tx.select({ id: ordner.id }).from(ordner).where(faellig)).map((o) => o.id);
  if (ids.length === 0) return;
  await tx.update(notiz).set({ ordnerId: null }).where(inArray(notiz.ordnerId, ids));
  await tx.update(skizze).set({ ordnerId: null }).where(inArray(skizze.ordnerId, ids));
  await tx.update(todo).set({ ordnerId: null }).where(inArray(todo.ordnerId, ids));
  await tx.update(dokument).set({ ordnerId: null }).where(inArray(dokument.ordnerId, ids));
  await tx.update(thema).set({ ordnerId: null }).where(inArray(thema.ordnerId, ids));
  await tx.update(session).set({ ordnerId: null }).where(inArray(session.ordnerId, ids));
  await tx.update(ordner).set({ oberordnerId: null }).where(and(inArray(ordner.oberordnerId, ids), notInArray(ordner.id, ids)));
}

/**
 * Das Aufräumen (Ticket 99): löscht bei allen Personen endgültig, was seit mehr als 30 Tagen vor `jetzt` im Papierkorb
 * liegt, Notizen samt ihren Bilddateien, Dokumente samt gespeicherter Datei. Läuft als Auftrag in pg-boss, siehe `aufraeumenStarten`.
 */
export async function papierkorbAufraeumen({ db, ablage, jetzt = new Date() }: { db: Datenbank; ablage: Ablage; jetzt?: Date }): Promise<void> {
  const grenze = new Date(jetzt.getTime() - PAPIERKORB_TAGE * 24 * 60 * 60 * 1000);
  // turned_app sieht nur eine Person. Wer etwas Fälliges hat, nennt eine Funktion der Datenbank (Migration 0090).
  const client = await db.pool.connect();
  let personen: string[];
  try {
    const r = await client.query<{ p: string }>("SELECT papierkorb_faellige_personen($1) AS p", [grenze]);
    personen = r.rows.map((z) => z.p);
  } finally {
    client.release();
  }
  for (const personId of personen) {
    const bilder = await alsPerson(db, personId, (tx) => endgueltigLoeschen(tx, grenze));
    for (const id of bilder) await ablage.loeschen(personId, id);
  }
}

const AUFRAEUMEN = "papierkorb-aufraeumen";

/**
 * Startet das Aufräumen als Auftrag in pg-boss: jede Nacht um 3:17 Uhr und einmal gleich nach dem Start, damit auch
 * ein Server, der nachts nicht läuft, aufräumt. `url` meldet sich als turned_app an, wie die Warteschlange zum Einlesen.
 */
export async function aufraeumenStarten(
  url: string,
  arbeit: () => Promise<void>,
  optionen: { abfrageSekunden?: number } = {},
): Promise<{ stoppen: () => Promise<void> }> {
  const boss = new PgBoss({ connectionString: url, schema: "pgboss", createSchema: false, max: 1 });
  boss.on("error", (fehler: unknown) => {
    console.error("Papierkorb aufräumen:", fehler);
  });
  await boss.start();
  // Läuft es zweimal, schadet das nicht: Was schon gelöscht ist, ist nicht mehr fällig.
  await boss.createQueue(AUFRAEUMEN, { expireInSeconds: 30 * 60, retryLimit: 2, retryDelay: 60, retryBackoff: true });
  await boss.work(AUFRAEUMEN, { pollingIntervalSeconds: optionen.abfrageSekunden ?? 60 }, async () => {
    await arbeit();
  });
  await boss.schedule(AUFRAEUMEN, "17 3 * * *");
  await boss.send(AUFRAEUMEN, {});
  return { stoppen: () => boss.stop({ graceful: true }) };
}

/** Wege zum Papierkorb unter /api (Ticket 99). Gelöscht wird über die Wege der einzelnen Arten. */
export function papierkorbRouten({ db, ablage }: { db: Datenbank; ablage: Ablage }) {
  const routen = new Hono<Angemeldet>();

  routen.get("/papierkorb", async (c) => c.json<PapierkorbEintrag[]>(await alsPerson(db, c.var.personId, papierkorbLesen)));

  routen.post("/papierkorb/:art/:id/wiederherstellen", async (c) => {
    const art = PAPIERKORB_EINTRAG_ARTEN.find((a) => a === c.req.param("art"));
    const id = idAusPfad(c);
    const zurueck = art !== undefined && id !== null && (await alsPerson(db, c.var.personId, (tx) => wiederherstellen(tx, art, id)));
    return zurueck ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // "Papierkorb leeren": Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  routen.delete("/papierkorb", async (c) => {
    const { personId } = c.var;
    const bilder = await alsPerson(db, personId, (tx) => endgueltigLoeschen(tx));
    for (const id of bilder) await ablage.loeschen(personId, id);
    return c.body(null, 204);
  });

  return routen;
}

/**
 * Ein Löschweg wie DELETE /api/notizen/:id: legt das Gesuchte der angemeldeten Person in den Papierkorb. 204, oder 404,
 * wenn es dieses für die Person nicht gibt. Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
 */
export async function loeschenAntwort(c: Context<Angemeldet>, db: Datenbank, art: PapierkorbArt): Promise<Response> {
  const id = idAusPfad(c);
  const gelegt = id !== null && (await alsPerson(db, c.var.personId, (tx) => inPapierkorbLegen(tx, art, id)));
  return gelegt ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
}
