import { Hono } from "hono";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Fehler, Lernsuche, Lerntreffer } from "../shared/schemas";
import { anfrageZerlegen, genauMuster, passung } from "../shared/freitext";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { karteikarte, lernziel, session, sessionDokument, sessionLernziel, thema } from "./db/schema";
import type { Bedeutung } from "./bedeutung";
import type { Angemeldet } from "./http";
import { suchen, type NachSinn } from "./suche";

// Ticket 258: Die Person schreibt auf der Übersicht, was sie als Nächstes lernen will. Die Stichwortsuche
// findet ihre Sessions und Kartendecks nach Name, Thema und Lernzielen. Ticket 697: Mit Cohere kommen Sessions dazu, deren
// Dokumente nach Bedeutung passen, über dieselbe Suche wie überall (`suchen`). An Cohere geht dabei von der Übersicht nur
// die Eingabe, nicht Name, Thema oder Lernziele.

/** So viele Treffer zeigt die Übersicht höchstens (entschieden am 20.12.2026 vom Gründer). */
const LERNSUCHE_HOECHSTENS = 5;

/** Eine Session der Person mit dem, worin die Stichwortsuche sucht: Name, Thema und Wortlaut der Lernziele. */
interface Kandidat {
  id: string;
  name: string;
  thema: string | null;
  lernziele: string[];
  status: Lerntreffer["status"];
  karten: number;
}

/** Name, Thema und Lernziele einer Session als ein Text, worin die Stichwortsuche sucht. */
function kandidatText(k: Kandidat): string {
  return [k.name, k.thema ?? "", ...k.lernziele].join("\n");
}

/**
 * Stichwortsuche nach Ticket 323 wie die Suche der Seitenleiste (`passung`): 0, wenn die Session nicht passt, sonst 1
 * plus die Zahl der Wörter der Eingabe ohne Füllwörter, die in Name, Thema oder Lernzielen stehen.
 */
function stichwortTreffer(eingabe: string, k: Kandidat): number {
  const wert = passung(kandidatText(k), anfrageZerlegen(eingabe));
  return wert === null ? 0 : wert + 1;
}

/** Was nach Stichwort passt, das Passendste zuerst, bei Gleichstand die neuere Session (`kandidaten` kommen neueste zuerst). */
function nachStichwort(kandidaten: Kandidat[], eingabe: string): Kandidat[] {
  return kandidaten
    .map((k) => ({ k, w: stichwortTreffer(eingabe, k) }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.w - a.w)
    .map((x) => x.k);
}

/** Ticket 697: die Sessions, deren Dokumente nach Bedeutung passen, in der Reihenfolge der Dokumentsuche. */
async function nachDokumenten(tx: AppDb, kandidaten: Kandidat[], eingabe: string, sinn: NachSinn): Promise<Kandidat[]> {
  const zeilen = await tx
    .select({ sessionId: sessionDokument.sessionId, dokumentId: sessionDokument.dokumentId })
    .from(sessionDokument)
    .where(and(inArray(sessionDokument.sessionId, kandidaten.map((k) => k.id)), ne(sessionDokument.zustand, "entfernt")));
  const treffer = await suchen(tx, eingabe, { dokumentIds: [...new Set(zeilen.map((z) => z.dokumentId))] }, sinn);
  return treffer.flatMap((t) => kandidaten.filter((k) => zeilen.some((z) => z.sessionId === k.id && z.dokumentId === t.dokumentId)));
}

/**
 * Die Liste der Übersicht aus den passenden Sessions, die passendste zuerst. Eine Session mit Karten steht zweimal da, als Session und als Kartendeck: zuerst die Session, solange
 * sie offen ist, sonst zuerst das Deck. Höchstens `LERNSUCHE_HOECHSTENS`.
 */
function trefferListe(passend: Kandidat[]): Lerntreffer[] {
  const treffer: Lerntreffer[] = [];
  for (const k of passend) {
    const alsSession: Lerntreffer = { art: "session", id: k.id, name: k.name, thema: k.thema, status: k.status, karten: k.karten };
    const alsDeck: Lerntreffer = { ...alsSession, art: "deck" };
    if (k.karten === 0) treffer.push(alsSession);
    else if (k.status === "abgeschlossen") treffer.push(alsDeck, alsSession);
    else treffer.push(alsSession, alsDeck);
  }
  return treffer.slice(0, LERNSUCHE_HOECHSTENS);
}

/** Alle Sessions der Person oder eines ihrer Themen, neueste zuerst. Row-Level Security lässt nur eigene Zeilen durch. */
async function kandidatenLesen(tx: AppDb, themaId: string | undefined): Promise<Kandidat[]> {
  const sessions = await tx
    .select({ id: session.id, name: session.name, status: session.status, thema: thema.name })
    .from(session)
    .leftJoin(thema, eq(thema.id, session.themaId))
    .where(themaId === undefined ? undefined : eq(session.themaId, themaId))
    .orderBy(desc(session.angelegtAm), desc(session.id));
  const ziele = await tx
    .select({ sessionId: sessionLernziel.sessionId, wortlaut: lernziel.wortlaut })
    .from(sessionLernziel)
    .innerJoin(lernziel, eq(lernziel.id, sessionLernziel.lernzielId));
  // Nur Karten, die die Ansicht "Breit" abfragt (`FILTER` in wiederholen.ts). Sonst öffnete ein Treffer ein leeres Deck.
  const karten = await tx
    .select({ sessionId: karteikarte.sessionId, n: sql<number>`count(*)::int` })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .where(ne(lernziel.stand, "open"))
    .groupBy(karteikarte.sessionId);
  return sessions.map((s) => ({
    ...s,
    lernziele: ziele.filter((z) => z.sessionId === s.id).map((z) => z.wortlaut),
    karten: karten.find((x) => x.sessionId === s.id)?.n ?? 0,
  }));
}

const anfrageSchema = z.object({ q: z.string().trim().min(1).max(500), thema: z.uuid().optional() });

/**
 * GET /api/lernsuche?q=…: die Sessions und Kartendecks der Person, die zur Eingabe passen, mit `thema` nur die dieses Themas
 * (Ticket 570).
 */
export function lernsucheRouten(db: Datenbank, bedeutung: Bedeutung | null = null) {
  const routen = new Hono<Angemeldet>();
  routen.get("/lernsuche", async (c) => {
    const anfrage = anfrageSchema.safeParse(c.req.query());
    if (!anfrage.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { q, thema: themaId } = anfrage.data;
    // Ticket 323: Wortfolgen in Anführungszeichen müssen genau so in Name, Thema oder Lernzielen stehen.
    const { frei, genau } = anfrageZerlegen(q);
    const { personId } = c.var;
    const { stichwort, sinn } = await alsPerson(db, personId, async (tx) => {
      const kandidaten = (await kandidatenLesen(tx, themaId)).filter((k) => genau.every((p) => genauMuster(p).test(kandidatText(k))));
      const stichwort = nachStichwort(kandidaten, q);
      // Ticket 697: Anführungszeichen oder kein Cohere heisst reine Stichwortsuche.
      if (genau.length > 0 || frei === "" || bedeutung === null || !(await bedeutung.eingerichtet(personId))) return { stichwort, sinn: [] };
      const sinn = await nachDokumenten(tx, kandidaten, frei, { bedeutung, wer: { personId, sessionId: null } });
      return { stichwort, sinn };
    });
    return c.json<Lernsuche>({ treffer: trefferListe([...new Set([...stichwort, ...sinn])]), ...(stichwort.length === 0 && sinn.length > 0 ? { nurBedeutung: true } : {}) });
  });
  return routen;
}
