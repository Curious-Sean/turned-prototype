import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { konzept, mitschrift, notiz, person, session, sessionMitschrift, sessionNotiz, tokenverbrauch, versuch, type KompaktierterEintrag } from "./db/schema";
import { type Auftrag, type VerlaufsEintrag } from "./gateway";
import type { Lage } from "./plan";
import { sessionDokumentSetzen, type EinordnungAbgelehnt } from "./dokumente/besitz";
import { mitschriftLesen } from "./mitschrift";
import { mitPapierkorb } from "./papierkorb";
import { dokumenteLesen } from "./session-dokumente";
import { nurDokumente } from "./session-material";
import { ZUSAMMENFASSEN_AB_MAX, type Kontext, type KontextAendern } from "../shared/schemas";

// Ticket 34: das Gespräch einer Session für Turny, mit gespeicherter Kompaktierung. Siehe 01-architektur.md,
// "Kompaktierung". Das Gateway kompaktiert; hier steht, was es dafür von der Session braucht und wo das Ergebnis bleibt.

/** Eine Nachricht der Session mit ihrer Nummer, in der Reihenfolge des Gesprächs. */
export interface Gespraechseintrag {
  id: string;
  nr: number;
  eintrag: VerlaufsEintrag;
}

/**
 * Der Auftrag an Turny im Gespräch der Session, Ticket 34. Statt der Nachrichten bis `kompaktiertBis` steht das
 * gespeicherte Ergebnis der letzten Kompaktierung vorn. Falsche und teilweise richtige Antworten und Antworten mit einer
 * Fehlvorstellung tragen `wortlaut`. `zusatz` hängt Einträge an, die nicht gespeichert sind, etwa eine Nebenfrage.
 * Ausgeschaltete Dokumente lässt erst das Gateway beim Senden weg (`auswahl`), so kompaktiert es immer den vollen Verlauf.
 * Mitschrift und eigene Notizen stehen hinter dem Verlauf, ausserhalb des Cache (01-architektur.md, Caching-Tabelle).
 */
export async function turnyImKontext(
  db: Datenbank,
  tx: AppDb,
  lage: Lage,
  eintraege: Gespraechseintrag[],
  auftrag: Omit<Auftrag, "verlauf" | "kompaktierung"> & { sessionId: string },
  zusatz: VerlaufsEintrag[] = [],
): Promise<Auftrag> {
  const { personId, sessionId } = auftrag;
  const [stand] = await tx
    .select({ bis: session.kompaktiertBis, durch: session.kompaktiertDurch, mitschriftAn: session.mitschriftAn })
    .from(session)
    .where(eq(session.id, sessionId));
  const bis = stand?.bis ?? null;
  const durch: KompaktierterEintrag[] = bis === null ? [] : (stand?.durch ?? []);
  const rest = bis === null ? eintraege : eintraege.filter((e) => e.nr > bis);
  const wortlaut = await wortlautIds(tx, sessionId);
  const verlauf: VerlaufsEintrag[] = [
    ...durch,
    ...rest.map(({ id, eintrag }) => (wortlaut.has(id) ? { ...eintrag, wortlaut: true } : eintrag)),
    ...zusatz,
  ];
  const dokumente = await dokumenteLesen(tx, sessionId);
  const eigene = stand?.mitschriftAn ? await mitschriftLesen(tx, sessionId, lage.sprache) : "";
  const andere = [];
  for (const m of await andereMitschriften(tx, sessionId)) {
    const text = m.an ? await mitschriftLesen(tx, m.sessionId, lage.sprache) : "";
    if (text !== "") andere.push(`Mitschrift der Session: ${m.titel}\n\n${text}`);
  }
  const mitschriften = [eigene, ...andere].filter((text) => text !== "").join("\n\n");
  const notizen = await notizenLesen(tx, sessionId);
  return {
    ...auftrag,
    wechselnd: { ...auftrag.wechselnd, mitschriften, notizen },
    ...(dokumente.every((d) => d.an) ? {} : { auswahl: nurDokumente(new Set(dokumente.filter((d) => d.an).map((d) => d.kurz))) }),
    verlauf,
    kompaktierung: {
      ab: await zusammenfassenAb(tx),
      zuletztGemeldet: await zuletztGemeldet(tx, sessionId),
      // `ersetzt` zählt im übergebenen Verlauf: erst die gespeicherten Einträge, dann die Nachrichten danach.
      speichern: async (ersetzt, neu) => {
        const gespeichert: KompaktierterEintrag[] = neu.map(({ rolle, text, wortlaut: w }) =>
          w === undefined ? { rolle, text } : { rolle, text, wortlaut: w },
        );
        const ueber = Math.min(ersetzt - durch.length, rest.length);
        const werte =
          ueber <= 0
            ? { kompaktiertBis: bis, kompaktiertDurch: [...gespeichert, ...durch.slice(ersetzt)] }
            : { kompaktiertBis: rest[ueber - 1]?.nr ?? bis, kompaktiertDurch: gespeichert };
        await alsPerson(db, personId, (t) => t.update(session).set(werte).where(eq(session.id, sessionId)));
      },
    },
  };
}

/** Die eigenen Notizen, die Turny in der Session liest, in der aktuellen Fassung. Leer: keine. */
async function notizenLesen(tx: AppDb, sessionId: string): Promise<string> {
  const zeilen = await tx
    .select({ titel: notiz.titel, markdown: notiz.markdown })
    .from(sessionNotiz)
    .innerJoin(notiz, eq(notiz.id, sessionNotiz.notizId))
    .where(and(eq(sessionNotiz.sessionId, sessionId), eq(sessionNotiz.an, true)))
    .orderBy(asc(sessionNotiz.aufgenommenAm), asc(notiz.id));
  return zeilen.map((n) => `Notiz: ${n.titel || "(ohne Titel)"}\n\n${n.markdown}`).join("\n\n");
}

/**
 * Ticket 200: die Mitschriften anderer Sessions, die die Person zur Session geholt hat, in der Reihenfolge des Holens. Eine
 * Mitschrift im Papierkorb fehlt, die Row-Level Security verbirgt sie. Der Titel ist der Name ihrer Session, auch wenn
 * diese im Papierkorb liegt und die Person die Mitschrift behielt (Ticket 198).
 */
async function andereMitschriften(tx: AppDb, sessionId: string): Promise<{ id: string; sessionId: string; titel: string; an: boolean }[]> {
  const zeilen = await tx
    .select({ id: mitschrift.id, sessionId: mitschrift.sessionId, an: sessionMitschrift.an })
    .from(sessionMitschrift)
    .innerJoin(mitschrift, eq(mitschrift.id, sessionMitschrift.mitschriftId))
    .where(eq(sessionMitschrift.sessionId, sessionId))
    .orderBy(asc(sessionMitschrift.aufgenommenAm), asc(mitschrift.id));
  if (zeilen.length === 0) return [];
  const ids = zeilen.map((z) => z.sessionId);
  const namen = await mitPapierkorb(tx, () => tx.select({ id: session.id, name: session.name }).from(session).where(inArray(session.id, ids)));
  return zeilen.map((z) => ({ ...z, titel: namen.find((n) => n.id === z.sessionId)?.name ?? "" }));
}

/** Die Einstellung "Gespräch zusammenfassen ab" der Person (Ticket 634). Die Row-Level Security zeigt nur ihre Zeile. */
async function zusammenfassenAb(tx: AppDb): Promise<number> {
  const [zeile] = await tx.select({ ab: person.zusammenfassenAb }).from(person).where(sql`${person.id} = aktuelle_person()`);
  return zeile?.ab ?? ZUSAMMENFASSEN_AB_MAX;
}

/** Eingabe-Tokens des letzten Turns im Gespräch der Session, wie der Anbieter sie meldete. null: noch keiner. */
async function zuletztGemeldet(tx: AppDb, sessionId: string): Promise<number | null> {
  const [gemeldet] = await tx
    .select({ tokens: tokenverbrauch.eingabeTokens })
    .from(tokenverbrauch)
    .where(and(eq(tokenverbrauch.sessionId, sessionId), eq(tokenverbrauch.zweck, "gespraech")))
    .orderBy(desc(tokenverbrauch.zeitpunkt))
    .limit(1);
  return gemeldet?.tokens ?? null;
}

/** Was Turny in der Session liest, mit den Schaltern (Ticket 174). null: keine Session dieser Person. */
export async function kontextLesen(tx: AppDb, sessionId: string): Promise<Kontext | null> {
  const [zeile] = await tx
    .select({ mitschriftAn: session.mitschriftAn, planAn: session.planAn })
    .from(session)
    .where(eq(session.id, sessionId));
  if (!zeile) return null;
  const dokumente = await dokumenteLesen(tx, sessionId);
  return {
    tokens: await zuletztGemeldet(tx, sessionId),
    grenze: await zusammenfassenAb(tx),
    mitschriftAn: zeile.mitschriftAn,
    planAn: zeile.planAn,
    dokumente: dokumente
      .filter((d) => !d.entfernt)
      .map(({ kurz, id, dateiname, art, webadresse, an, hinzugefuegt }) => ({ kurz, id, dateiname, art, webadresse, an, hinzugefuegt })),
    notizen: await tx
      .select({ id: notiz.id, titel: notiz.titel, an: sessionNotiz.an })
      .from(sessionNotiz)
      .innerJoin(notiz, eq(notiz.id, sessionNotiz.notizId))
      .where(eq(sessionNotiz.sessionId, sessionId))
      .orderBy(asc(sessionNotiz.aufgenommenAm), asc(notiz.id)),
    mitschriften: (await andereMitschriften(tx, sessionId)).map(({ id, titel, an }) => ({ id, titel, an })),
  };
}

/**
 * Legt einen Schalter um, holt ein Dokument oder eine Notiz dazu oder nimmt sie heraus. Gibt den neuen Stand zurück oder
 * warum es nicht geht, mit den Gründen von "Nicht zugeordnet" (besitz.ts).
 */
export async function kontextAendern(
  tx: AppDb,
  personId: string,
  sessionId: string,
  aenderung: KontextAendern,
): Promise<Kontext | EinordnungAbgelehnt> {
  const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)).for("update");
  if (!s) return "nicht_gefunden";
  if (aenderung.art === "mitschrift") {
    await tx.update(session).set({ mitschriftAn: aenderung.zustand === "an" }).where(eq(session.id, sessionId));
  } else if (aenderung.art === "plan") {
    // Ticket 180: Plan und Lernziele der Session an oder aus.
    await tx.update(session).set({ planAn: aenderung.zustand === "an" }).where(eq(session.id, sessionId));
  } else if (aenderung.art === "dokument") {
    const stand = await sessionDokumentSetzen(tx, personId, sessionId, aenderung.id, aenderung.zustand);
    if (stand !== "ok") return stand;
  } else if (aenderung.art === "andere_mitschrift") {
    // Die eigene Mitschrift der Session hat ihren Schalter im Reiter "Mitschrift", sie kommt nicht ein zweites Mal dazu.
    const [m] = await tx.select({ id: mitschrift.id, sessionId: mitschrift.sessionId }).from(mitschrift).where(eq(mitschrift.id, aenderung.id));
    if (!m) return "nicht_gefunden";
    if (m.sessionId === sessionId) return "ungueltige_eingabe";
    const diese = and(eq(sessionMitschrift.sessionId, sessionId), eq(sessionMitschrift.mitschriftId, m.id));
    if (aenderung.zustand === "entfernt") await tx.delete(sessionMitschrift).where(diese);
    else if (aenderung.zustand === "aus") await tx.update(sessionMitschrift).set({ an: false }).where(diese);
    else {
      await tx
        .insert(sessionMitschrift)
        .values({ personId, sessionId, mitschriftId: m.id })
        .onConflictDoUpdate({ target: [sessionMitschrift.sessionId, sessionMitschrift.mitschriftId], set: { an: true } });
    }
  } else {
    const diese = and(eq(sessionNotiz.sessionId, sessionId), eq(sessionNotiz.notizId, aenderung.id));
    const [n] = await tx.select({ id: notiz.id }).from(notiz).where(eq(notiz.id, aenderung.id));
    if (!n) return "nicht_gefunden";
    if (aenderung.zustand === "entfernt") await tx.delete(sessionNotiz).where(diese);
    else if (aenderung.zustand === "aus") await tx.update(sessionNotiz).set({ an: false }).where(diese);
    else {
      await tx
        .insert(sessionNotiz)
        .values({ personId, sessionId, notizId: n.id })
        .onConflictDoUpdate({ target: [sessionNotiz.sessionId, sessionNotiz.notizId], set: { an: true } });
    }
  }
  return (await kontextLesen(tx, sessionId)) ?? "nicht_gefunden";
}

/** Nachrichten der Person, die bei einer Kompaktierung im Wortlaut bleiben: falsche Antworten und Fehlvorstellungen. */
async function wortlautIds(tx: AppDb, sessionId: string): Promise<Set<string>> {
  const falsch = await tx
    .select({ id: versuch.antwortNachrichtId })
    .from(versuch)
    .where(and(eq(versuch.sessionId, sessionId), inArray(versuch.ergebnis, ["falsch", "teilweise"]), isNotNull(versuch.antwortNachrichtId)));
  const fehlvorstellung = await tx
    .select({ id: versuch.antwortNachrichtId })
    .from(konzept)
    .innerJoin(versuch, eq(versuch.id, konzept.fehlvorstellungVersuchId))
    .where(and(eq(versuch.sessionId, sessionId), isNotNull(versuch.antwortNachrichtId)));
  return new Set([...falsch, ...fehlvorstellung].flatMap((z) => (z.id === null ? [] : [z.id])));
}
