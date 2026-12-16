import { createHash } from "node:crypto";
import { Hono } from "hono";
import { and, asc, desc, eq, gte, isNull, lte } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { meldung, nachricht, tokenverbrauch, versuch } from "./db/schema";
import type { Angemeldet } from "./http";
import { istAdministrator } from "./administrator";
import { bewertungskarten } from "./bewertung";
import { REGELN_FUER_ALLE } from "./turny";
import { versucheIn } from "./versuch";
import { KONTEXT_HAEKCHEN_FASSUNG } from "../shared/zustimmungen";
import {
  MELDEKATEGORIEN,
  meldungEingabeSchema,
  type ZweckDesAufrufs,
  type Fehler,
  type Meldekontext,
  type Meldung,
} from "../shared/schemas";

// Ticket 72: Meldungen aus dem Feedback-Fenster, anonym an den Gründer. Siehe 02-datenmodell.md, Tabelle meldung, und
// 05-transparenz-datenschutz.md, Zeile "Jede Meldung im Feedback-Fenster".

/**
 * Fassung des Prompts im Kontext: die ersten 12 Zeichen der SHA-256-Prüfsumme der Regeln für alle. Der Code kennt keine
 * eigenen Prompt-Fassungen. Die Prompts der einzelnen Schritte ändern diese Prüfsumme nicht (KI-Entscheid, Ticket 72).
 */
export const PROMPT_FASSUNG = createHash("sha256").update(REGELN_FUER_ALLE).digest("hex").slice(0, 12);

type Modellsuche = { zweck?: ZweckDesAufrufs; sessionId?: string | null; bis?: Date; ab?: Date };

/**
 * Anbieter und Modell eines Aufrufs der Person aus `tokenverbrauch`, als Kopie "anbieter/modell". `bis`: der letzte
 * Aufruf bis dahin, `ab`: der erste danach, ohne beides der letzte überhaupt. Kein Aufruf: undefined.
 */
async function modellDesAufrufs(tx: AppDb, s: Modellsuche): Promise<string | undefined> {
  const bedingungen = [
    s.zweck && eq(tokenverbrauch.zweck, s.zweck),
    s.sessionId === undefined ? undefined : s.sessionId === null ? isNull(tokenverbrauch.sessionId) : eq(tokenverbrauch.sessionId, s.sessionId),
    s.bis && lte(tokenverbrauch.zeitpunkt, s.bis),
    s.ab && gte(tokenverbrauch.zeitpunkt, s.ab),
  ];
  const [z] = await tx
    .select({ anbieter: tokenverbrauch.anbieter, modell: tokenverbrauch.modell })
    .from(tokenverbrauch)
    .where(and(...bedingungen))
    .orderBy(s.ab ? asc(tokenverbrauch.zeitpunkt) : desc(tokenverbrauch.zeitpunkt))
    .limit(1);
  return z && `${z.anbieter}/${z.modell}`;
}

/** Kontext einer Nachricht von Turny: Wortlaut, Art der Frage, Modell des Gesprächsaufrufs davor, Fassung des Prompts. */
async function kontextDerNachricht(tx: AppDb, nachrichtId: string): Promise<Meldekontext | null> {
  const [n] = await tx.select().from(nachricht).where(and(eq(nachricht.id, nachrichtId), eq(nachricht.rolle, "turny")));
  if (!n) return null;
  const modell = await modellDesAufrufs(tx, { zweck: "gespraech", sessionId: n.sessionId, bis: n.zeitpunkt });
  return { wortlaut: n.text, ...(n.art ? { schrittArt: n.art } : {}), ...(modell ? { modell } : {}), promptFassung: PROMPT_FASSUNG };
}

/**
 * Kontext zu "Lösung scheint falsch": die Lernzielfrage und ihre Bewertungspunkte mit Urteil, wie die Ergebniskarte sie
 * zeigt, dazu das Modell der Bewertung nach der letzten Antwort. Antwort der Person und Dokumentnamen gehen nicht mit.
 */
async function kontextDesVersuchs(tx: AppDb, versuchId: string): Promise<Meldekontext | null> {
  const [v] = await tx.select({ sessionId: versuch.sessionId }).from(versuch).where(eq(versuch.id, versuchId));
  // Ticket 156: Ein Versuch ohne Session kommt aus dem Wiederholen, dort gibt es "Lösung scheint falsch" nicht.
  if (!v || v.sessionId === null) return null;
  const versuche = await versucheIn(tx, v.sessionId);
  const frage = versuche.find((x) => x.id === versuchId);
  const karte = bewertungskarten(versuche, () => undefined).find((k) => k.versuchId === versuchId);
  if (!frage || !karte) return null;
  const [antwort] = await tx.select({ zeitpunkt: nachricht.zeitpunkt }).from(nachricht).where(eq(nachricht.id, karte.nachrichtId));
  const modell = await modellDesAufrufs(tx, { zweck: "bewertung", sessionId: v.sessionId, ...(antwort ? { ab: antwort.zeitpunkt } : {}) });
  const punkte = karte.punkte.map((p) => `- ${p.wortlaut}${p.urteil ? ` (${p.urteil})` : ""}`);
  return {
    wortlaut: [frage.frage, ...punkte].join("\n"),
    schrittArt: frage.art,
    ...(modell ? { modell } : {}),
    promptFassung: PROMPT_FASSUNG,
  };
}

/** POST /api/meldungen für jede angemeldete Person, GET /api/admin/meldungen nur für den Administrator. */
export function meldungenRouten({ db }: { db: Datenbank }) {
  const routen = new Hono<Angemeldet>();

  routen.post("/meldungen", async (c) => {
    const geprueft = meldungEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!geprueft.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const e = geprueft.data;
    const erlaubt: readonly string[] = MELDEKATEGORIEN[e.ort];
    const freitext = e.freitext.trim();
    if (e.kategorien.some((k) => !erlaubt.includes(k))) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (e.kategorien.length === 0 && freitext === "") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    const gespeichert = await alsPerson(db, c.var.personId, async (tx) => {
      let kontext: Meldekontext | null = null;
      if (e.kontextMitschicken) {
        if (e.ort === "turny") {
          if (!e.nachrichtId) return false;
          kontext = await kontextDerNachricht(tx, e.nachrichtId);
          if (!kontext) return false;
        } else if (e.ort === "loesung") {
          if (!e.versuchId) return false;
          kontext = await kontextDesVersuchs(tx, e.versuchId);
          if (!kontext) return false;
        } else if (e.ort === "feedback") {
          kontext = e.ansicht ? { ansicht: e.ansicht } : {};
        } else {
          const modell = await modellDesAufrufs(tx, {});
          kontext = {
            ...(e.fehlertext ? { fehlertext: e.fehlertext } : {}),
            ...(e.fehlercode ? { fehlercode: e.fehlercode } : {}),
            ...(e.ansicht ? { ansicht: e.ansicht } : {}),
            ...(modell ? { modell } : {}),
          };
        }
      }
      // Ohne RETURNING: Die Person darf ihre eigene Meldung nicht lesen, die Regel der Row-Level Security liesse es nicht zu.
      await tx.insert(meldung).values({
        ort: e.ort,
        kategorien: [...new Set(e.kategorien)],
        freitext,
        kontext,
        haekchenFassung: KONTEXT_HAEKCHEN_FASSUNG,
      });
      return true;
    });
    if (!gespeichert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  routen.get("/admin/meldungen", async (c) => {
    if (!(await istAdministrator(db, c.var.personId))) return c.json<Fehler>({ code: "kein_administrator" }, 403);
    const zeilen = await alsPerson(db, c.var.personId, (tx) =>
      tx.select().from(meldung).orderBy(desc(meldung.tag), desc(meldung.id)),
    );
    return c.json<Meldung[]>(zeilen);
  });

  return routen;
}
