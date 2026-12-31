import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dienstSchema, dienstschluesselSpeichernSchema, type Dienst, type DienstschluesselStand, type Fehler } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { dienstschluessel as tabelle } from "./db/schema";
import { OhneGeheimnis, SchluesselAbgelehnt } from "./eigener-schluessel";
import type { Angemeldet } from "./http";
import { entschluesseln, schluesselAbleiten, Unlesbar, verschluesseln } from "./verschluesselung";

// Eigene Schlüssel einer Person für Dienste neben den Sprachmodellen: Deepgram für die
// Umschrift des Mikrofons (Ticket 203), Tavily für die Websuche (Ticket 291), Mistral OCR zum Einlesen (Ticket 344) und
// Cohere für die Suche im Material (Ticket 332, entschieden am 21.12.2026 vom Gründer) und Jina Reader für Seiten (Ticket 724). Nur der Schlüssel, keine Adresse und kein Modell (entschieden am 15.12.2026 vom
// Gründer). Der Schlüssel gilt unabhängig vom Modus für die Sprachmodelle.
// Speicherung, Prüfaufruf, Anzeige, Löschen und Herausgabe wie beim eigenen Schlüssel (Ticket 51).

/** Der kleine Aufruf beim Speichern. Er wirft, wenn der Dienst den Schlüssel ablehnt, und schickt keine Daten über Personen. */
export type DienstPruefaufruf = (dienst: Dienst, schluessel: string) => Promise<void>;

export interface Dienstschluessel {
  lesen: (personId: string) => Promise<DienstschluesselStand>;
  /** Prüft den Schlüssel mit einem Aufruf und speichert ihn erst dann, verschlüsselt. Wirft `SchluesselAbgelehnt`, ohne etwas zu ändern. */
  speichern: (personId: string, dienst: Dienst, schluessel: string) => Promise<DienstschluesselStand>;
  /** Löscht den Schlüssel. Geht auch ohne Geheimnis. */
  loeschen: (personId: string, dienst: Dienst) => Promise<DienstschluesselStand>;
  /**
   * Der Schlüssel der Person für `dienst`, oder null ohne gespeicherten. Wirft `OhneGeheimnis`, wenn einer gespeichert
   * ist, aber das Geheimnis fehlt oder nicht passt.
   */
  schluessel: (personId: string, dienst: Dienst) => Promise<string | null>;
  /** Ob die Person einen Schlüssel für `dienst` gespeichert hat, auch einen unlesbaren. Wirft nicht. */
  hat: (personId: string, dienst: Dienst) => Promise<boolean>;
}

/** Name des Dienstes und seines Anbieters in Meldungen. */
const DIENSTNAME: Record<Dienst, string> = { deepgram: "Deepgram", tavily: "die Websuche", mistral: "Mistral OCR", cohere: "die Suche im Material", jina: "Jina Reader" };
const ANBIETERNAME: Record<Dienst, string> = { deepgram: "Deepgram", tavily: "Tavily", mistral: "Mistral", cohere: "Cohere", jina: "Jina" };

/** Zweck der Schlüsselableitung aus SCHLUESSEL_GEHEIMNIS. Ändern macht gespeicherte Schlüssel unlesbar. */
export const DIENST_ZWECK = "turned dienstschluessel v1";

/** Person und Dienst sind als zusätzliche Prüfangabe eingebunden: Ein Schlüsseltext taugt nur für seine Zeile. */
export const bindung = (personId: string, dienst: Dienst) => `${personId}/${dienst}`;

export function dienstschluesselErstellen({
  db,
  geheimnis,
  pruefaufruf,
}: {
  db: Datenbank;
  /** SCHLUESSEL_GEHEIMNIS aus `.env`. Ohne Angabe lässt sich kein Schlüssel speichern. */
  geheimnis: string | undefined;
  pruefaufruf: DienstPruefaufruf;
}): Dienstschluessel {
  const geheim = geheimnis ? schluesselAbleiten(geheimnis, DIENST_ZWECK) : null;
  function klartext(personId: string, dienst: Dienst, gespeichert: string): string {
    if (!geheim) throw new OhneGeheimnis("SCHLUESSEL_GEHEIMNIS fehlt in .env, der Schlüssel der Person ist nicht lesbar");
    try {
      return entschluesseln(geheim, bindung(personId, dienst), gespeichert);
    } catch (fehler) {
      if (fehler instanceof Unlesbar) throw new OhneGeheimnis(`${fehler.message} (SCHLUESSEL_GEHEIMNIS)`);
      throw fehler;
    }
  }

  async function lesen(personId: string): Promise<DienstschluesselStand> {
    const zeilen = await alsPerson(db, personId, (tx) => tx.select().from(tabelle).where(and(eq(tabelle.personId, personId), inArray(tabelle.dienst, dienstSchema.options))));
    const stand: DienstschluesselStand = {
      verfuegbar: { deepgram: geheim !== null, tavily: geheim !== null, mistral: geheim !== null, cohere: geheim !== null, jina: geheim !== null },
      deepgram: null,
      tavily: null,
      mistral: null,
      cohere: null,
      jina: null,
    };
    for (const z of zeilen) {
      // Ohne lesbaren Schlüssel zeigt die Oberfläche keine Endung, die Person kann ihn aber löschen.
      let endung = "";
      try {
        endung = klartext(personId, z.dienst, z.schluessel).slice(-4);
      } catch (fehler) {
        if (!(fehler instanceof OhneGeheimnis)) throw fehler;
      }
      stand[z.dienst] = { endung };
    }
    return stand;
  }

  async function zeile(personId: string, dienst: Dienst) {
    const [z] = await alsPerson(db, personId, (tx) =>
      tx.select().from(tabelle).where(and(eq(tabelle.personId, personId), eq(tabelle.dienst, dienst))),
    );
    return z ?? null;
  }

  return {
    lesen,

    speichern: async (personId, dienst, schluessel) => {
      if (!geheim) throw new SchluesselAbgelehnt(`Auf diesem Server lässt sich kein Schlüssel für ${DIENSTNAME[dienst]} speichern.`);
      try {
        await pruefaufruf(dienst, schluessel);
      } catch (fehler) {
        const grund = fehler instanceof Error ? fehler.message : String(fehler);
        throw new SchluesselAbgelehnt(`${ANBIETERNAME[dienst]} lehnt den Schlüssel ab: ${grund}`);
      }
      const verschluesselt = verschluesseln(geheim, bindung(personId, dienst), schluessel);
      await alsPerson(db, personId, (tx) =>
        tx
          .insert(tabelle)
          .values({ personId, dienst, schluessel: verschluesselt })
          .onConflictDoUpdate({ target: [tabelle.personId, tabelle.dienst], set: { schluessel: verschluesselt, geaendertAm: sql`now()` } }),
      );
      return lesen(personId);
    },

    loeschen: async (personId, dienst) => {
      await alsPerson(db, personId, (tx) =>
        tx.delete(tabelle).where(and(eq(tabelle.personId, personId), eq(tabelle.dienst, dienst))),
      );
      return lesen(personId);
    },

    schluessel: async (personId, dienst) => {
      const z = await zeile(personId, dienst);
      return z ? klartext(personId, dienst, z.schluessel) : null;
    },

    hat: async (personId, dienst) => (await zeile(personId, dienst)) !== null,
  };
}

/** GET /api/dienstschluessel, PUT und DELETE /api/dienstschluessel/<dienst> (Ticket 203). */
export function dienstschluesselRouten(dienste: Dienstschluessel) {
  const routen = new Hono<Angemeldet>();

  routen.get("/dienstschluessel", async (c) => c.json<DienstschluesselStand>(await dienste.lesen(c.var.personId)));

  routen.put("/dienstschluessel/:dienst", async (c) => {
    const dienst = dienstSchema.safeParse(c.req.param("dienst"));
    const eingabe = dienstschluesselSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!dienst.success || !eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    try {
      return c.json<DienstschluesselStand>(await dienste.speichern(c.var.personId, dienst.data, eingabe.data.schluessel));
    } catch (fehler) {
      if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
      throw fehler;
    }
  });

  routen.delete("/dienstschluessel/:dienst", async (c) => {
    const dienst = dienstSchema.safeParse(c.req.param("dienst"));
    if (!dienst.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return c.json<DienstschluesselStand>(await dienste.loeschen(c.var.personId, dienst.data));
  });

  return routen;
}
