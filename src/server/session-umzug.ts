import { belegteNummern, freieNummern } from "./lernziel-nummern";
import { and, asc, eq, inArray, isNull, ne, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { AppDb } from "./db/client";
import { bewertungspunkt, dokument, karteikarte, konzept, lernziel, schritt, schrittLernziel, session, sessionLernziel, thema, versuch } from "./db/schema";
import { besitzerSpalten as dokumentBesitzerSpalten, mitSessionWandernd, themaWechseln } from "./dokumente/besitz";
import { besitzerSpalten, gehoert, type Besitzer } from "./lernziel-besitz";
import { mitPapierkorb } from "./papierkorb";
import { pfeileLesen } from "./pfeile";
import { lernzieleEntfernen, lernzieleUmziehen, themenplanLesen, turnyPlantEin } from "./themenplan";
import type { SessionUmzug } from "../shared/schemas";

// Ticket 221: Eine Session zieht in ein anderes Thema, siehe 02-datenmodell.md, Regel "Session in ein anderes Thema"
// (entschieden am 16.12.2026 vom Gründer). Ihre Lernziele und Grundlagen gehen samt Stand mit. Nutzt eines auch eine
// andere Session, bleibt es, und das neue Thema bekommt eine Kopie mit demselben Stand: So kennt die Session nur
// Lernziele ihres Themas. Eine Session im Papierkorb zählt mit, denn die Person kann sie wiederherstellen.
// Ticket 268, ADR 0011: Auf die oberste Ebene gilt dasselbe, nur gehören die Lernziele danach der Session ohne Thema.
// Zieht eine Session ohne Thema in ein Thema, gehen alle ihre Lernziele ins Thema, denn keine andere Session nutzt sie.

interface SessionMitThema {
  id: string;
  themaId: string;
}

type Zeile = typeof lernziel.$inferSelect;
type AndereSession = SessionUmzug["bleiben"][number]["sessions"][number];

/** Die Lernziele der Session in ihrem Thema nach Kurznummer, auch die Grundlagen in ihren Schritten. */
async function zieleDerSession(tx: AppDb, s: SessionMitThema): Promise<Zeile[]> {
  const gewaehlt = tx.select({ id: sessionLernziel.lernzielId }).from(sessionLernziel).where(eq(sessionLernziel.sessionId, s.id));
  const imPlan = tx
    .select({ id: schrittLernziel.lernzielId })
    .from(schrittLernziel)
    .innerJoin(schritt, eq(schritt.id, schrittLernziel.schrittId))
    .where(eq(schritt.sessionId, s.id));
  return tx
    .select()
    .from(lernziel)
    .where(and(eq(lernziel.themaId, s.themaId), inArray(lernziel.id, gewaehlt.union(imPlan))))
    .orderBy(asc(lernziel.nr));
}

/** Je Lernziel die anderen Sessions, die es nutzen: gewählt, im Plan, in einer Frage oder für eine Karte. */
async function andereSessions(tx: AppDb, sessionId: string, ids: string[]): Promise<Map<string, AndereSession[]>> {
  if (ids.length === 0) return new Map();
  const spalten = { sessionId: session.id, name: session.name, geloeschtAm: session.geloeschtAm };
  // Eine Session, die das Aufräumen geleert hat, kommt nicht zurück (Ticket 198).
  const andere = (lernzielId: AnyPgColumn): SQL | undefined => and(ne(session.id, sessionId), isNull(session.geleertAm), inArray(lernzielId, ids));
  const zeilen = [
    ...(await tx
      .select({ ...spalten, lernzielId: sessionLernziel.lernzielId })
      .from(sessionLernziel)
      .innerJoin(session, eq(session.id, sessionLernziel.sessionId))
      .where(andere(sessionLernziel.lernzielId))),
    ...(await tx
      .select({ ...spalten, lernzielId: schrittLernziel.lernzielId })
      .from(schrittLernziel)
      .innerJoin(schritt, eq(schritt.id, schrittLernziel.schrittId))
      .innerJoin(session, eq(session.id, schritt.sessionId))
      .where(andere(schrittLernziel.lernzielId))),
    ...(await tx
      .selectDistinct({ ...spalten, lernzielId: versuch.lernzielId })
      .from(versuch)
      .innerJoin(session, eq(session.id, versuch.sessionId))
      .where(andere(versuch.lernzielId))),
    ...(await tx
      .selectDistinct({ ...spalten, lernzielId: karteikarte.lernzielId })
      .from(karteikarte)
      .innerJoin(session, eq(session.id, karteikarte.sessionId))
      .where(andere(karteikarte.lernzielId))),
  ];
  const ergebnis = new Map<string, Map<string, AndereSession>>();
  for (const z of zeilen) {
    if (z.lernzielId === null) continue;
    const je = ergebnis.get(z.lernzielId) ?? new Map<string, AndereSession>();
    je.set(z.sessionId, { name: z.name, imPapierkorb: z.geloeschtAm !== null });
    ergebnis.set(z.lernzielId, je);
  }
  return new Map([...ergebnis].map(([id, je]) => [id, [...je.values()]]));
}

const kurz = (l: Zeile) => ({ kurznummer: `L${String(l.nr)}`, wortlaut: l.wortlaut });

/** Was mit der Session in ein anderes Thema oder auf die oberste Ebene geht. Null, wenn `tx` sie nicht sieht. */
export async function umzugLesen(tx: AppDb, sessionId: string): Promise<SessionUmzug | null> {
  const [s] = await tx.select({ id: session.id, themaId: session.themaId }).from(session).where(eq(session.id, sessionId));
  if (!s) return null;
  return mitPapierkorb(tx, async () => {
    const { id, themaId } = s;
    const dokumente = (await mitSessionWandernd(tx, s)).map((d) => d.dateiname);
    if (themaId === null) {
      const eigene = await tx.select().from(lernziel).where(eq(lernziel.sessionId, id)).orderBy(asc(lernziel.nr));
      return { wandern: eigene.map(kurz), bleiben: [], dokumente, pfeile: 0 };
    }
    const ziele = await zieleDerSession(tx, { id, themaId });
    const andere = await andereSessions(tx, id, ziele.map((z) => z.id));
    const wandern = ziele.filter((z) => !andere.has(z.id));
    const fort = new Set(wandern.map((z) => z.id));
    const { plan } = await themenplanLesen(tx, themaId);
    return {
      wandern: wandern.map(kurz),
      bleiben: ziele.flatMap((z) => {
        const sessions = andere.get(z.id);
        return sessions ? [{ ...kurz(z), sessions }] : [];
      }),
      dokumente,
      pfeile: plan.pfeile.filter((p) => fort.has(p.von) !== fort.has(p.nach)).length,
    };
  });
}

/**
 * Je Lernziel seine Kurznummer im neuen Thema: die bisherige, wenn sie dort frei ist, sonst die kleinste freie. So stimmen
 * die Kurznummern im Gespräch der Session so oft wie möglich weiter. Ein Lernziel im Papierkorb belegt keine (Ticket 757).
 */
async function nummernVergeben(tx: AppDb, ziele: Zeile[], themaId: string): Promise<Map<string, number>> {
  const belegt = await belegteNummern(tx, { themaId });
  const sichtbare = ziele.filter((z) => z.geloeschtAm === null);
  const nummern = new Map<string, number>();
  for (const z of sichtbare) {
    if (belegt.has(z.nr)) continue;
    nummern.set(z.id, z.nr);
    belegt.add(z.nr);
  }
  for (const z of sichtbare) {
    if (nummern.has(z.id)) continue;
    const nr = freieNummern(belegt, 1)[0] ?? 0;
    nummern.set(z.id, nr);
    belegt.add(nr);
  }
  return nummern;
}

/** Stellt die Session vom Lernziel `alt` auf seine Kopie `neu` um: Wahl, Schritte, Versuche und Karten. */
async function aufKopieUmstellen(tx: AppDb, sessionId: string, alt: string, neu: string): Promise<void> {
  const schritte = tx.select({ id: schritt.id }).from(schritt).where(eq(schritt.sessionId, sessionId));
  await tx
    .update(sessionLernziel)
    .set({ lernzielId: neu })
    .where(and(eq(sessionLernziel.sessionId, sessionId), eq(sessionLernziel.lernzielId, alt)));
  await tx
    .update(schrittLernziel)
    .set({ lernzielId: neu })
    .where(and(inArray(schrittLernziel.schrittId, schritte), eq(schrittLernziel.lernzielId, alt)));
  await tx.update(versuch).set({ lernzielId: neu }).where(and(eq(versuch.sessionId, sessionId), eq(versuch.lernzielId, alt)));
  await tx.update(karteikarte).set({ lernzielId: neu }).where(and(eq(karteikarte.sessionId, sessionId), eq(karteikarte.lernzielId, alt)));
}

/**
 * Die Konzepte, die Fragen der Session abfragten, gehen mit, wenn keine andere Session sie abfragte. Sonst bleibt das
 * Konzept, und das neue Thema bekommt eine Kopie. Gibt es den Namen dort schon, gilt der Stand von dort; eine
 * Fehlvorstellung übernimmt es nur, wenn es keine hat.
 */
async function konzepteUmziehen(tx: AppDb, s: SessionMitThema, nach: Besitzer): Promise<void> {
  const spalten = besitzerSpalten(nach);
  const punkte = await tx
    .select({ id: bewertungspunkt.id, konzeptId: konzept.id, sessionId: versuch.sessionId })
    .from(bewertungspunkt)
    .innerJoin(versuch, eq(versuch.id, bewertungspunkt.versuchId))
    .innerJoin(konzept, eq(konzept.id, bewertungspunkt.konzeptId))
    .where(eq(konzept.themaId, s.themaId));
  const eigene = new Set(punkte.filter((p) => p.sessionId === s.id).map((p) => p.konzeptId));
  if (eigene.size === 0) return;
  const versuche = new Set((await tx.select({ id: versuch.id }).from(versuch).where(eq(versuch.sessionId, s.id))).map((v) => v.id));
  for (const k of await tx.select().from(konzept).where(inArray(konzept.id, [...eigene]))) {
    const geteilt = punkte.some((p) => p.konzeptId === k.id && p.sessionId !== s.id);
    const [dort] = await tx.select().from(konzept).where(and(gehoert(konzept, nach), eq(konzept.name, k.name)));
    if (!geteilt && !dort) {
      await tx.update(konzept).set(spalten).where(eq(konzept.id, k.id));
      continue;
    }
    const ausDieserSession = k.fehlvorstellungVersuchId !== null && versuche.has(k.fehlvorstellungVersuchId);
    const fehlvorstellung = ausDieserSession
      ? {
          fehlvorstellungWortlaut: k.fehlvorstellungWortlaut,
          fehlvorstellungUrsache: k.fehlvorstellungUrsache,
          fehlvorstellungSicherheit: k.fehlvorstellungSicherheit,
          fehlvorstellungVersuchId: k.fehlvorstellungVersuchId,
        }
      : null;
    let zielId = dort?.id;
    if (dort && fehlvorstellung && dort.fehlvorstellungWortlaut === null) {
      await tx.update(konzept).set(fehlvorstellung).where(eq(konzept.id, dort.id));
    }
    if (zielId === undefined) {
      const [kopie] = await tx
        .insert(konzept)
        .values({ personId: k.personId, ...spalten, name: k.name, stand: k.stand, ...fehlvorstellung })
        .returning({ id: konzept.id });
      if (!kopie) throw new Error("Konzept nicht angelegt");
      zielId = kopie.id;
    }
    const meine = punkte.filter((p) => p.konzeptId === k.id && p.sessionId === s.id).map((p) => p.id);
    await tx.update(bewertungspunkt).set({ konzeptId: zielId }).where(inArray(bewertungspunkt.id, meine));
    if (!geteilt) await tx.delete(konzept).where(eq(konzept.id, k.id));
  }
}

/**
 * Zieht eine Session samt Lernzielen, Grundlagen, Dokumenten und Konzepten in ein anderes Thema. Die Person hat vorher
 * bestätigt, was `umzugLesen` nennt. Der Aufrufer hält die Session gesperrt. False, wenn `tx` das Thema nicht sieht.
 */
export async function sessionUmziehen(tx: AppDb, personId: string, s: SessionMitThema, themaId: string): Promise<boolean> {
  // Beide Themen in fester Reihenfolge sperren, damit zwei gleichzeitige Umzüge nicht aufeinander warten.
  const themen = await tx
    .select({ id: thema.id })
    .from(thema)
    .where(inArray(thema.id, [s.themaId, themaId]))
    .orderBy(asc(thema.id))
    .for("update");
  if (themen.length !== 2) return false;
  await mitPapierkorb(tx, async () => {
    const ziele = await zieleDerSession(tx, s);
    const andere = await andereSessions(tx, s.id, ziele.map((z) => z.id));
    const dokumente = await mitSessionWandernd(tx, s);
    const nummern = await nummernVergeben(tx, ziele, themaId);
    const nummer = (z: Zeile) => nummern.get(z.id) ?? z.nr;

    const neueId = new Map(ziele.map((z) => [z.id, andere.has(z.id) ? crypto.randomUUID() : z.id]));
    const fort = new Set(ziele.filter((z) => !andere.has(z.id)).map((z) => z.id));
    await lernzieleUmziehen(tx, personId, s.themaId, themaId, neueId, fort);
    for (const z of ziele) {
      const id = neueId.get(z.id) ?? z.id;
      if (id === z.id) {
        await tx.update(lernziel).set({ themaId, nr: nummer(z) }).where(eq(lernziel.id, z.id));
        continue;
      }
      // Die Kopie zählt nicht für eine Challenge: Das Lernziel im alten Thema gehört ihr weiter (Ticket 169).
      await tx.insert(lernziel).values({ ...z, id, themaId, nr: nummer(z), challengeLernzielId: null });
      await aufKopieUmstellen(tx, s.id, z.id, id);
    }
    await konzepteUmziehen(tx, s, { themaId });
    await themaWechseln(tx, dokumente.map((d) => d.id), themaId);
    // Ticket 577: Mit dem Thema verlässt sie auch dessen Ordner.
    await tx.update(session).set({ themaId, ordnerId: null }).where(eq(session.id, s.id));
  });
  return true;
}

/**
 * Ticket 268, ADR 0011: Zieht eine Session aus ihrem Thema auf die oberste Ebene. Ihre Lernziele gehören danach ihr,
 * samt Stand, Karten und Kurznummer, nach denselben Regeln wie beim Umzug in ein anderes Thema. Ein Lernziel, das eine
 * andere Session nutzt, bleibt im Thema, und die Session bekommt eine Kopie. Pfeile zwischen Lernzielen, die mitgehen,
 * auch als Kopie, gehören danach der Session (Ticket 750). Im Plan des Themas fallen die wandernden Lernziele weg. Die Person hat vorher bestätigt, was `umzugLesen` nennt. Der Aufrufer hält die
 * Session gesperrt.
 */
export async function sessionHerausziehen(tx: AppDb, personId: string, s: SessionMitThema): Promise<void> {
  await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, s.themaId)).for("update");
  await mitPapierkorb(tx, async () => {
    const ziele = await zieleDerSession(tx, s);
    const andere = await andereSessions(tx, s.id, ziele.map((z) => z.id));
    const dokumente = await mitSessionWandernd(tx, s);
    const neueId = new Map(ziele.map((z) => [z.id, andere.has(z.id) ? crypto.randomUUID() : z.id]));
    const lernzielPfeile = (await pfeileLesen(tx, { themaId: s.themaId })).flatMap((p) => {
      const [von, nach] = [neueId.get(p.von), neueId.get(p.nach)];
      return von !== undefined && nach !== undefined ? [{ von, nach }] : [];
    });
    await lernzieleEntfernen(tx, personId, s.themaId, new Set(ziele.filter((z) => !andere.has(z.id)).map((z) => z.id)));
    for (const z of ziele) {
      const id = neueId.get(z.id) ?? z.id;
      if (id === z.id) {
        await tx.update(lernziel).set(besitzerSpalten({ sessionId: s.id })).where(eq(lernziel.id, z.id));
        continue;
      }
      await tx.insert(lernziel).values({ ...z, id, ...besitzerSpalten({ sessionId: s.id }), challengeLernzielId: null });
      await aufKopieUmstellen(tx, s.id, z.id, id);
    }
    await konzepteUmziehen(tx, s, { sessionId: s.id });
    if (dokumente.length > 0) {
      await tx
        .update(dokument)
        .set(dokumentBesitzerSpalten({ art: "session", sessionId: s.id }))
        .where(inArray(dokument.id, dokumente.map((d) => d.id)));
    }
    await tx.update(session).set({ themaId: null, ordnerId: null, lernzielPfeile }).where(eq(session.id, s.id));
  });
}

/**
 * Ticket 268, ADR 0011: Eine Session ohne Thema kommt in ein Thema. Ihre Lernziele gehen ins Thema, mit der bisherigen
 * Kurznummer, wenn sie dort frei ist, und in seinen Plan, mit ihren Pfeilen (Ticket 737). Ihre Konzepte gehen mit; gibt es den Namen im Thema
 * schon, gilt der Stand von dort, wie beim Umzug zwischen Themen. Der Aufrufer hält Session und Thema gesperrt.
 */
export async function sessionInsThema(tx: AppDb, personId: string, sessionId: string, themaId: string): Promise<void> {
  const ziele = await tx.select().from(lernziel).where(eq(lernziel.sessionId, sessionId)).orderBy(asc(lernziel.nr));
  if (ziele.length > 0) {
    const pfeile = await pfeileLesen(tx, { sessionId });
    const nummern = await nummernVergeben(tx, ziele, themaId);
    for (const z of ziele) {
      await tx.update(lernziel).set({ ...besitzerSpalten({ themaId }), nr: nummern.get(z.id) ?? z.nr }).where(eq(lernziel.id, z.id));
    }
    await turnyPlantEin(tx, personId, themaId, ziele.map((z) => z.id), pfeile);
    // Sonst kämen sie zurück, wenn die Session das Thema wieder verlässt.
    await tx.update(session).set({ lernzielPfeile: [] }).where(eq(session.id, sessionId));
  }
  const eigene = await tx.select().from(konzept).where(gehoert(konzept, { sessionId }));
  for (const k of eigene) {
    const [dort] = await tx.select().from(konzept).where(and(gehoert(konzept, { themaId }), eq(konzept.name, k.name)));
    if (!dort) {
      await tx.update(konzept).set(besitzerSpalten({ themaId })).where(eq(konzept.id, k.id));
      continue;
    }
    if (k.fehlvorstellungWortlaut !== null && dort.fehlvorstellungWortlaut === null) {
      await tx
        .update(konzept)
        .set({
          fehlvorstellungWortlaut: k.fehlvorstellungWortlaut,
          fehlvorstellungUrsache: k.fehlvorstellungUrsache,
          fehlvorstellungSicherheit: k.fehlvorstellungSicherheit,
          fehlvorstellungVersuchId: k.fehlvorstellungVersuchId,
        })
        .where(eq(konzept.id, dort.id));
    }
    await tx.update(bewertungspunkt).set({ konzeptId: dort.id }).where(eq(bewertungspunkt.konzeptId, k.id));
    await tx.delete(konzept).where(eq(konzept.id, k.id));
  }
}
