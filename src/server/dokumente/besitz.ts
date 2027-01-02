import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, not, notExists, or, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { dokument, dokumentThema, session, sessionDokument, thema } from "../db/schema";
import { startlage } from "../../shared/einlesestand";
import { sessionOffen, type DokumentZustand, type Einlesestatus } from "../../shared/schemas";

// Wem ein Dokument gehört, siehe 02-datenmodell.md, "Ordnung" (Ticket 68). Nur dieses Modul liest und setzt die Spalten
// thema_id und session_id von dokument und die Tabelle dokument_thema. Routen, Sessions und Viewer fragen hier.
//
// Ticket 759, ADR 0018: Ein Dokument kann zu mehreren Themen gehören. Das erste steht in thema_id, die weiteren in
// dokument_thema. Solange eines sichtbar ist, also nicht im Papierkorb, ist das erste sichtbar; dafür sorgt
// `geteilteOrdnen`. Ein Dokument geht darum nur mit einem Thema in den Papierkorb, wenn es in keinem anderen mehr steht.

/**
 * Der Besitzer eines Dokuments: ein Thema oder eine Session ohne Thema. `nichtZugeordnet`: hochgeladen bei Thema "Keine" und
 * keiner gestarteten Session gegeben, im Glossar "Nicht zugeordnet" (Ticket 81). Mit dem Start einer Session gehört es ihr.
 */
export type Besitzer = { art: "thema"; themaId: string } | { art: "session"; sessionId: string } | { art: "nichtZugeordnet" };

/**
 * Die Spalten von dokument, die Besitzer und Ort tragen. Zum Einfügen eines neuen Dokuments und beim Wechsel des
 * Besitzers: Ein Dokument mit Thema oder Session liegt in keinem Ordner (Ticket 98), es liegt dann im Thema.
 */
export function besitzerSpalten(b: Besitzer): { themaId: string | null; sessionId: string | null; ordnerId: null } {
  return {
    themaId: b.art === "thema" ? b.themaId : null,
    sessionId: b.art === "session" ? b.sessionId : null,
    ordnerId: null,
  };
}

/** Bedingung auf dokument: gehört auch zu einem weiteren Thema, das `bedingung` erfüllt und nicht im Papierkorb liegt. */
function inWeiteremThema(tx: AppDb, bedingung?: SQL): SQL {
  return exists(
    tx
      .select({ id: dokumentThema.themaId })
      .from(dokumentThema)
      .innerJoin(thema, eq(thema.id, dokumentThema.themaId))
      .where(and(eq(dokumentThema.dokumentId, dokument.id), isNull(thema.geloeschtAm), bedingung)),
  );
}

/**
 * Nach dem Löschen oder Wiederherstellen eines Themas, mit sichtbarem Papierkorb: Liegt das erste Thema eines geteilten
 * Dokuments im Papierkorb, tauscht es den Platz mit einem sichtbaren. So hat das gelöschte Thema es nach dem
 * Wiederherstellen wieder. Ging ein Dokument mit seinem letzten Thema in den Papierkorb und ist nun ein früher gelöschtes
 * zurück, kommt es mit diesem. Gibt die IDs dieser Dokumente zurück.
 */
export async function geteilteOrdnen(tx: AppDb): Promise<string[]> {
  const zurueck = await tx
    .update(dokument)
    .set({ geloeschtAm: null, geloeschtMit: null })
    .where(and(isNotNull(dokument.geloeschtMit), inWeiteremThema(tx)))
    .returning({ id: dokument.id });
  const ohneErstes = await tx
    .select({ id: dokument.id, personId: dokument.personId, themaId: dokument.themaId })
    .from(dokument)
    .leftJoin(thema, eq(thema.id, dokument.themaId))
    .where(and(or(isNull(dokument.themaId), isNotNull(thema.geloeschtAm)), inWeiteremThema(tx)));
  for (const d of ohneErstes) {
    await naechstesThemaZuerst(tx, d.id);
    if (d.themaId) await tx.insert(dokumentThema).values({ personId: d.personId, dokumentId: d.id, themaId: d.themaId });
  }
  return zurueck.map((d) => d.id);
}

/** Macht ein sichtbares weiteres Thema zum ersten. False, wenn es keines gibt. */
async function naechstesThemaZuerst(tx: AppDb, dokumentId: string): Promise<boolean> {
  const [naechstes] = await tx
    .select({ themaId: dokumentThema.themaId })
    .from(dokumentThema)
    .innerJoin(thema, eq(thema.id, dokumentThema.themaId))
    .where(and(eq(dokumentThema.dokumentId, dokumentId), isNull(thema.geloeschtAm)))
    .orderBy(asc(thema.angelegtAm), asc(thema.id))
    .limit(1);
  if (!naechstes) return false;
  await tx.update(dokument).set(besitzerSpalten({ art: "thema", themaId: naechstes.themaId })).where(eq(dokument.id, dokumentId));
  await tx.delete(dokumentThema).where(and(eq(dokumentThema.dokumentId, dokumentId), eq(dokumentThema.themaId, naechstes.themaId)));
  return true;
}

/**
 * Nimmt ein Dokument nur aus diesem Thema (ADR 0018). False, wenn es dort nicht steht oder in keinem anderen Thema mehr:
 * Dann legt der Aufrufer es in den Papierkorb.
 */
export async function ausThemaNehmen(tx: AppDb, dokumentId: string, themaId: string): Promise<boolean> {
  const [d] = await tx.select({ themaId: dokument.themaId }).from(dokument).where(eq(dokument.id, dokumentId)).for("update");
  if (!d) return false;
  if (d.themaId === themaId) return naechstesThemaZuerst(tx, dokumentId);
  const weg = await tx
    .delete(dokumentThema)
    .where(and(eq(dokumentThema.dokumentId, dokumentId), eq(dokumentThema.themaId, themaId)))
    .returning({ id: dokumentThema.dokumentId });
  return weg.length > 0;
}

/** Die Namen der Themen je Dokument, das erste zuerst. Nur Dokumente mit mehreren Themen. */
export async function themenGeteilter(tx: AppDb): Promise<Map<string, { id: string; name: string }[]>> {
  const weitere = await tx
    .select({ dokumentId: dokumentThema.dokumentId, id: thema.id, name: thema.name })
    .from(dokumentThema)
    .innerJoin(thema, eq(thema.id, dokumentThema.themaId))
    .orderBy(asc(thema.angelegtAm), asc(thema.id));
  if (weitere.length === 0) return new Map();
  const erste = await tx
    .select({ dokumentId: dokument.id, id: thema.id, name: thema.name })
    .from(dokument)
    .innerJoin(thema, eq(thema.id, dokument.themaId))
    .where(inArray(dokument.id, weitere.map((w) => w.dokumentId)));
  return new Map(erste.map((e) => [e.dokumentId, [e, ...weitere.filter((w) => w.dokumentId === e.dokumentId)].map(({ id, name }) => ({ id, name }))]));
}

/** Bedingung auf dokument: in mindestens einem Thema des Dokuments `dokumentId`, samt ihm selbst. */
export function imSelbenThema(tx: AppDb, dokumentId: string): SQL {
  const themen = tx
    .select({ id: thema.id })
    .from(thema)
    .where(
      or(
        inArray(thema.id, tx.select({ id: dokument.themaId }).from(dokument).where(eq(dokument.id, dokumentId))),
        inArray(thema.id, tx.select({ id: dokumentThema.themaId }).from(dokumentThema).where(eq(dokumentThema.dokumentId, dokumentId))),
      ),
    );
  const weitere = tx.select({ id: dokumentThema.dokumentId }).from(dokumentThema).where(inArray(dokumentThema.themaId, themen));
  return or(inArray(dokument.themaId, themen), inArray(dokument.id, weitere)) ?? sql`false`;
}

/** Bedingung auf dokument: ohne Thema und Session, also in einem Ordner oder unter "Nicht zugeordnet" (Ticket 98). */
export function lose(): SQL {
  return and(isNull(dokument.themaId), isNull(dokument.sessionId)) ?? sql`false`;
}

/**
 * Legt ein Dokument ohne Thema und Session in einen Ordner, mit `ordnerId` null unter "Nicht zugeordnet" (Ticket 98).
 * Turny liest es dort nicht. Ticket 251: Auch ein Dokument eines Themas geht dorthin, solange keine Session es nutzt, damit
 * die Person ein Ablegen im Thema zurücknehmen kann. Eines in mehreren Themen nicht, sonst verlören die anderen es
 * (Ticket 759). False, wenn es kein solches Dokument der Person gibt.
 * Einen fremden Ordner weist der Fremdschlüssel ab, der Aufrufer fängt den Fehler.
 */
export async function inOrdnerLegen(tx: AppDb, dokumentId: string, ordnerId: string | null): Promise<boolean> {
  const inKeinerSession = notExists(
    tx.select({ id: sessionDokument.dokumentId }).from(sessionDokument).where(eq(sessionDokument.dokumentId, dokument.id)),
  );
  const gelegt = await tx
    .update(dokument)
    .set({ ...besitzerSpalten({ art: "nichtZugeordnet" }), ordnerId })
    .where(and(or(lose(), and(isNotNull(dokument.themaId), inKeinerSession, not(inWeiteremThema(tx)))), eq(dokument.id, dokumentId)))
    .returning({ id: dokument.id });
  return gelegt.length > 0;
}

/**
 * Ticket 190: Die Person löscht ein Thema ohne seine Dokumente. Sie kommen unter "Nicht zugeordnet", mit ihren
 * Markierungen und Notizen; Turny liest sie erst wieder, wenn die Person sie einem Thema oder einer Session gibt.
 * Geteilte hat `geteilteOrdnen` vorher einem anderen Thema gegeben.
 */
export async function ohneThema(tx: AppDb, themaId: string): Promise<void> {
  await tx
    .update(dokument)
    .set(besitzerSpalten({ art: "nichtZugeordnet" }))
    .where(and(mitErstemThema(themaId), isNull(dokument.geloeschtAm)));
}

/**
 * Ticket 198: Die Person löscht eine Session ohne ihre Dokumente. Sie kommen unter "Nicht zugeordnet" wie beim Thema.
 */
export async function ohneSession(tx: AppDb, sessionId: string): Promise<void> {
  await tx
    .update(dokument)
    .set(besitzerSpalten({ art: "nichtZugeordnet" }))
    .where(and(eq(dokument.sessionId, sessionId), isNull(dokument.geloeschtAm)));
}

/** Bedingung auf dokument: alle Dokumente dieses Besitzers. Row-Level Security beschränkt sie auf die eigene Person. */
export function vonBesitzer(b: Besitzer): SQL {
  switch (b.art) {
    case "thema":
      return sql`(${dokument.themaId} = ${b.themaId} OR EXISTS (
        SELECT 1 FROM ${dokumentThema} WHERE ${dokumentThema.dokumentId} = ${dokument.id} AND ${dokumentThema.themaId} = ${b.themaId}))`;
    case "session":
      return eq(dokument.sessionId, b.sessionId);
    case "nichtZugeordnet":
      return and(lose(), isNull(dokument.ordnerId)) ?? sql`false`;
  }
}

/** Bedingung auf dokument: Das Thema ist das erste. Nach `geteilteOrdnen` die, die mit diesem Thema gehen. */
export function mitErstemThema(themaId: string): SQL {
  return eq(dokument.themaId, themaId);
}

/** False, wenn es das Thema für diese Person nicht gibt. "Nicht zugeordnet" hat jede Person. */
export async function besitzerVorhanden(tx: AppDb, b: Besitzer): Promise<boolean> {
  if (b.art === "session") throw new Error("Uploads gehen nie direkt in eine Session");
  if (b.art === "nichtZugeordnet") return true;
  const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, b.themaId));
  return t !== undefined;
}

/**
 * Die Dokumente unter `ids`, die eine neue Session nutzen darf: seit Ticket 760 jedes der Person, auch aus einem anderen
 * Thema. Fehlt eines, gehört es jemand anderem (Row-Level Security) oder liegt im Papierkorb.
 */
export function waehlbareDokumente(tx: AppDb, ids: string[]) {
  if (ids.length === 0) return Promise.resolve([]);
  return tx
    .select({ id: dokument.id, dateiname: dokument.dateiname, status: dokument.status, seitenzahl: dokument.seitenzahl })
    .from(dokument)
    .where(inArray(dokument.id, ids));
}

/**
 * Ticket 705: Dokument und Stelle je neuem Lernziel, in der Reihenfolge der Eingabe. Leer, wenn die Person das Dokument
 * inzwischen entfernt hat oder es ihr nicht gehört: Das Lernziel zählt trotzdem.
 */
export async function herkunftPruefen(
  tx: AppDb,
  neu: { dokumentId?: string | undefined; fundstelle?: string | undefined }[],
): Promise<{ dokumentId?: string; fundstelle?: string | null }[]> {
  const ids = [...new Set(neu.flatMap((l) => l.dokumentId ?? []))];
  const da = new Set((await waehlbareDokumente(tx, ids)).map((d) => d.id));
  return neu.map((l) => (l.dokumentId && da.has(l.dokumentId) ? { dokumentId: l.dokumentId, fundstelle: l.fundstelle || null } : {}));
}

/**
 * Vergibt der Session `anzahl` neue Nummern für Kürzel und gibt die höchste zurück (Ticket 275). Der Zähler steht in der
 * Session und geht nie zurück: So bekommt ein neues Dokument nie die Nummer eines endgültig gelöschten.
 */
async function nummernVergeben(tx: AppDb, sessionId: string, anzahl: number): Promise<number> {
  const [s] = await tx
    .update(session)
    .set({ dokumentNummern: sql`${session.dokumentNummern} + ${anzahl}` })
    .where(eq(session.id, sessionId))
    .returning({ hoechste: session.dokumentNummern });
  if (!s) throw new Error("Session nicht gefunden");
  return s.hoechste;
}

/**
 * Gibt einer neuen Session ihr Material. Dokumente unter "Nicht zugeordnet" und in Ordnern gehören danach ihr, in einer
 * Session mit Thema dem Thema, und liegen in keinem Ordner mehr, wie nach "Hinzufügen zu" (Tickets 191 und 760). Eines
 * aus einem anderen Thema oder einer anderen Session bleibt dort. `ids` hat `waehlbareDokumente` geprüft.
 */
export async function materialGeben(
  tx: AppDb,
  personId: string,
  sessionId: string,
  themaId: string | null,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  // Die Kürzel D1, D2 folgen beim Start dem Hochladen, wie vor Ticket 275.
  const geordnet = await tx
    .select({ id: dokument.id })
    .from(dokument)
    .where(inArray(dokument.id, ids))
    .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
  const erste = (await nummernVergeben(tx, sessionId, geordnet.length)) - geordnet.length + 1;
  await tx.insert(sessionDokument).values(geordnet.map((d, i) => ({ personId, sessionId, dokumentId: d.id, nr: erste + i })));
  await tx
    .update(dokument)
    .set(besitzerSpalten(themaId === null ? { art: "session", sessionId } : { art: "thema", themaId }))
    .where(and(lose(), inArray(dokument.id, ids)));
}

/**
 * Gibt die Dokumente einer Session ohne Thema dem Thema, wenn die Person die Session ihm zuordnet. Sie wechseln nur den
 * Besitzer. Liegt dieselbe Datei schon im Thema, bleiben beide Dokumente, jedes mit seinen Markierungen und Notizen
 * (02-datenmodell.md, "Ordnung", Ticket 74). Ein Thema hat keine Seitengrenze.
 */
export async function insThemaUebergeben(tx: AppDb, sessionId: string, themaId: string): Promise<void> {
  await tx.update(dokument).set({ themaId, sessionId: null }).where(vonBesitzer({ art: "session", sessionId }));
}

/**
 * Die Dokumente, die mit der Session in ein anderes Thema gehen (Ticket 221): ohne Thema alle, die ihr gehören, sonst die
 * ihres Themas, die keine andere Session nutzt, auch keine im Papierkorb, und die in keinem weiteren Thema stehen
 * (Ticket 759). Ein geteiltes Dokument bleibt in seinen Themen, die Session liest es weiter. Der Aufrufer macht den Papierkorb sichtbar.
 */
export function mitSessionWandernd(tx: AppDb, s: { id: string; themaId: string | null }) {
  const genutzt = (bedingung: SQL) =>
    exists(tx.select({ id: sessionDokument.dokumentId }).from(sessionDokument).where(and(eq(sessionDokument.dokumentId, dokument.id), bedingung)));
  return tx
    .select({ id: dokument.id, dateiname: dokument.dateiname })
    .from(dokument)
    .where(
      and(
        isNull(dokument.geloeschtAm),
        s.themaId === null
          ? vonBesitzer({ art: "session", sessionId: s.id })
          : and(
              vonBesitzer({ art: "thema", themaId: s.themaId }),
              genutzt(eq(sessionDokument.sessionId, s.id)),
              not(genutzt(ne(sessionDokument.sessionId, s.id))),
              not(inWeiteremThema(tx)),
            ),
      ),
    )
    .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
}

/** Gibt Dokumente eines Themas einem anderen Thema (Ticket 221). Markierungen und Notizen bleiben bei ihnen. */
export async function themaWechseln(tx: AppDb, ids: string[], themaId: string): Promise<void> {
  if (ids.length === 0) return;
  await tx.update(dokument).set(besitzerSpalten({ art: "thema", themaId })).where(inArray(dokument.id, ids));
}

/**
 * Löscht ein Dokument unter "Nicht zugeordnet", das noch eingelesen wird, sofort endgültig samt Seiten (Tickets 81 und
 * 189): ein laufender Upload, den die Person in "Neue Session" abbricht. Alles andere geht über den Papierkorb. False, wenn
 * es kein solches Dokument der Person gibt. Die Datei in der Ablage löscht der Aufrufer.
 */
export async function laufendenUploadLoeschen(tx: AppDb, dokumentId: string): Promise<boolean> {
  const geloescht = await tx
    .delete(dokument)
    .where(and(vonBesitzer({ art: "nichtZugeordnet" }), eq(dokument.id, dokumentId), eq(dokument.status, "wird_eingelesen")))
    .returning({ id: dokument.id });
  return geloescht.length > 0;
}

/** Wohin ein Dokument gehen kann (Tickets 81, 98 und 759). */
export type Einordnung = { art: "thema"; themaId: string } | { art: "session"; sessionId: string };

/** Warum ein Dokument nicht ans Ziel geht. Die Codes sind die von `Fehler`. */
export type EinordnungAbgelehnt =
  | "nicht_gefunden"
  | "bereits_erledigt"
  | "material_wird_eingelesen"
  | "ungueltige_eingabe"
  | "zu_viele_seiten";

/** HTTP-Status, wenn ein Dokument nicht ans Ziel geht. Wie beim Start einer Session. */
export const EINORDNEN_STATUS: Record<EinordnungAbgelehnt, 400 | 404 | 409 | 422> = {
  nicht_gefunden: 404,
  bereits_erledigt: 409,
  material_wird_eingelesen: 409,
  ungueltige_eingabe: 400,
  zu_viele_seiten: 422,
};

/**
 * Gibt ein Dokument einem Thema, das es neu hat (Ticket 759). Steht es schon in einem anderen, gehört es danach zu
 * beiden. Gehört es einer Session ohne Thema, geht es ins Thema, und die Session liest es weiter.
 */
async function demThemaGeben(tx: AppDb, personId: string, dokumentId: string, themaId: string): Promise<"ok" | "nicht_gefunden"> {
  const [d] = await tx.select({ themaId: dokument.themaId }).from(dokument).where(eq(dokument.id, dokumentId)).for("update");
  if (!d || !(await besitzerVorhanden(tx, { art: "thema", themaId }))) return "nicht_gefunden";
  if (d.themaId === null) await tx.update(dokument).set(besitzerSpalten({ art: "thema", themaId })).where(eq(dokument.id, dokumentId));
  else if (d.themaId !== themaId) await tx.insert(dokumentThema).values({ personId, dokumentId, themaId }).onConflictDoNothing();
  return "ok";
}

/**
 * Gibt ein Dokument einem Thema (`demThemaGeben`) oder eines unter "Nicht zugeordnet" (Ticket 81) oder in einem Ordner (Ticket 98) einer offenen
 * Session, ohne es neu hochzuladen. Erst dann liest Turny es. Markierungen und Notizen bleiben bei ihm. In einer Session
 * mit Thema gehört es danach dem Thema, sonst der Session; im Ordner liegt es nicht mehr. Für eine Session gilt wie beim
 * Start: eingelesen und zusammen mit ihrem Material höchstens 200 Seiten (seitengrenze.ts). `nicht_gefunden`, wenn ein
 * solches Dokument oder das Ziel der Person fehlen.
 */
export async function einordnen(
  tx: AppDb,
  personId: string,
  dokumentId: string,
  ziel: Einordnung,
): Promise<"ok" | EinordnungAbgelehnt> {
  if (ziel.art === "thema") return demThemaGeben(tx, personId, dokumentId, ziel.themaId);
  const [d] = await tx
    .select({ id: dokument.id, status: dokument.status, seitenzahl: dokument.seitenzahl })
    .from(dokument)
    .where(and(lose(), eq(dokument.id, dokumentId)))
    .for("update");
  if (!d) return "nicht_gefunden";

  const stand = await inSessionAufnehmen(tx, personId, ziel.sessionId, d);
  if (stand.art === "abgelehnt") return stand.grund;
  const besitzer: Besitzer =
    stand.themaId === null ? { art: "session", sessionId: ziel.sessionId } : { art: "thema", themaId: stand.themaId };
  await tx.update(dokument).set(besitzerSpalten(besitzer)).where(eq(dokument.id, dokumentId));
  return "ok";
}

/**
 * Nimmt ein Dokument in das Material einer offenen Session auf, wenn beim Start dasselbe ginge: eingelesen und zusammen
 * höchstens 200 Seiten. Ein entferntes kommt so zurück. Der Besitzer ändert sich nicht.
 */
async function inSessionAufnehmen(
  tx: AppDb,
  personId: string,
  sessionId: string,
  d: { id: string; status: Einlesestatus; seitenzahl: number },
): Promise<{ art: "ok"; themaId: string | null } | { art: "abgelehnt"; grund: EinordnungAbgelehnt }> {
  const abgelehnt = (grund: EinordnungAbgelehnt) => ({ art: "abgelehnt" as const, grund });
  const [s] = await tx.select({ themaId: session.themaId, status: session.status }).from(session).where(eq(session.id, sessionId)).for("update");
  if (!s) return abgelehnt("nicht_gefunden");
  if (!sessionOffen(s.status)) return abgelehnt("bereits_erledigt");
  const material = await tx
    .select({ status: dokument.status, seitenzahl: dokument.seitenzahl })
    .from(sessionDokument)
    .innerJoin(dokument, eq(dokument.id, sessionDokument.dokumentId))
    .where(and(eq(sessionDokument.sessionId, sessionId), ne(sessionDokument.zustand, "entfernt"), ne(dokument.id, d.id)));
  const lage = startlage([...material, d]);
  if (lage.wartet.length > 0) return abgelehnt("material_wird_eingelesen");
  if (lage.gescheitert.length > 0) return abgelehnt("ungueltige_eingabe");
  if (lage.zuVieleSeiten) return abgelehnt("zu_viele_seiten");
  // Ein entferntes Dokument kommt mit seinem alten Kürzel zurück. Die Sperre auf der Session oben hält die Prüfung gültig.
  const dieses = and(eq(sessionDokument.sessionId, sessionId), eq(sessionDokument.dokumentId, d.id));
  const zurueck = await tx.update(sessionDokument).set({ zustand: "an" }).where(dieses).returning({ nr: sessionDokument.nr });
  if (zurueck.length === 0) {
    const nr = await nummernVergeben(tx, sessionId, 1);
    await tx.insert(sessionDokument).values({ personId, sessionId, dokumentId: d.id, hinzugefuegt: true, nr });
  }
  return { art: "ok", themaId: s.themaId };
}

/**
 * Schaltet ein Dokument der Session an oder aus, entfernt es oder holt es dazu ("Dokument hinzufügen", Ticket 174). Dazu
 * kommt jedes eingelesene Dokument der Person. Eines unter "Nicht zugeordnet" oder in einem Ordner gehört danach der
 * Session oder ihrem Thema.
 */
export async function sessionDokumentSetzen(
  tx: AppDb,
  personId: string,
  sessionId: string,
  dokumentId: string,
  zustand: DokumentZustand,
): Promise<"ok" | EinordnungAbgelehnt> {
  const dieses = and(eq(sessionDokument.sessionId, sessionId), eq(sessionDokument.dokumentId, dokumentId));
  const [da] = await tx.select({ zustand: sessionDokument.zustand }).from(sessionDokument).where(dieses);
  if (zustand !== "an" || da?.zustand === "aus") {
    if (!da) return "nicht_gefunden";
    await tx.update(sessionDokument).set({ zustand }).where(dieses);
    return "ok";
  }
  const [d] = await tx
    .select({ id: dokument.id, status: dokument.status, seitenzahl: dokument.seitenzahl, themaId: dokument.themaId, sessionId: dokument.sessionId })
    .from(dokument)
    .where(eq(dokument.id, dokumentId));
  if (!d) return "nicht_gefunden";
  if (d.themaId === null && d.sessionId === null) return einordnen(tx, personId, dokumentId, { art: "session", sessionId });
  const stand = await inSessionAufnehmen(tx, personId, sessionId, d);
  return stand.art === "ok" ? "ok" : stand.grund;
}
