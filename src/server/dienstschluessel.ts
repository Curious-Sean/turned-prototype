import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { dienstSchema, dienstschluesselSpeichernSchema, type Dienst, type DienstschluesselStand, type Fehler } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { dienstschluessel as tabelle } from "./db/schema";
import { OhneGeheimnis, SchluesselAbgelehnt } from "./eigener-schluessel";
import type { EigenerEntscheider } from "./jev";
import type { Angemeldet } from "./http";
import { entschluesseln, schluesselAbleiten, Unlesbar, verschluesseln } from "./verschluesselung";

// Eigene Schlüssel einer Person für Dienste neben den Sprachmodellen: Jev von TypeSafe (Ticket 202), Deepgram für die
// Umschrift des Mikrofons (Ticket 203), Tavily für die Websuche (Ticket 291), Mistral OCR zum Einlesen (Ticket 344) und
// Cohere für die Suche im Material (Ticket 332, entschieden am 21.12.2026 vom Gründer). Nur der Schlüssel, keine Adresse und kein Modell (entschieden am 15.12.2026 vom
// Gründer). Der Schlüssel gilt unabhängig vom Modus für die Sprachmodelle, Aufrufe darüber zählen nicht zum Kostenlimit
// (entschieden am 16.12.2026 vom Gründer).
// Speicherung, Prüfaufruf, Anzeige, Löschen und Herausgabe wie beim eigenen Schlüssel (Ticket 51).

/** Der kleine Aufruf beim Speichern. Er wirft, wenn der Dienst den Schlüssel ablehnt, und schickt keine Daten über Personen. */
export type DienstPruefaufruf = (dienst: Dienst, schluessel: string, modell: string | null) => Promise<void>;

export interface Dienstschluessel {
  lesen: (personId: string) => Promise<DienstschluesselStand>;
  /** Prüft den Schlüssel mit einem Aufruf und speichert ihn erst dann, verschlüsselt. Wirft `SchluesselAbgelehnt`, ohne etwas zu ändern. */
  speichern: (personId: string, dienst: Dienst, neu: { schluessel?: string | undefined; modell: string | null }) => Promise<DienstschluesselStand>;
  /** Löscht den Schlüssel. Geht auch ohne Geheimnis. */
  loeschen: (personId: string, dienst: Dienst) => Promise<DienstschluesselStand>;
  /**
   * Der Schlüssel der Person für `dienst`, oder null ohne gespeicherten. Wirft `OhneGeheimnis`, wenn einer gespeichert
   * ist, aber das Geheimnis fehlt oder nicht passt: Der Aufruf läuft dann nicht still über turned.
   */
  schluessel: (personId: string, dienst: Dienst) => Promise<string | null>;
  /** Ticket 683: Schlüssel und Modell des eigenen Entscheiders. Wirft wie `schluessel`. */
  entscheider: (personId: string) => Promise<EigenerEntscheider | null>;
  /** Ob die Person einen Schlüssel für `dienst` gespeichert hat, auch einen unlesbaren. Wirft nicht. */
  hat: (personId: string, dienst: Dienst) => Promise<boolean>;
}

/** Name des Dienstes und seines Anbieters in Meldungen. */
const DIENSTNAME: Record<Dienst, string> = { typesafe: "Jev", deepgram: "Deepgram", tavily: "die Websuche", mistral: "Mistral OCR", cohere: "die Suche im Material" };
const ANBIETERNAME: Record<Dienst, string> = { typesafe: "TypeSafe", deepgram: "Deepgram", tavily: "Tavily", mistral: "Mistral", cohere: "Cohere" };

/** Zweck der Schlüsselableitung aus SCHLUESSEL_GEHEIMNIS. Ändern macht gespeicherte Schlüssel unlesbar. */
const ZWECK = "turned dienstschluessel v1";

export function dienstschluesselErstellen({
  db,
  geheimnis,
  angeboten,
  vorgabe,
  pruefaufruf,
}: {
  db: Datenbank;
  /** SCHLUESSEL_GEHEIMNIS aus `.env`. Ohne Angabe lässt sich kein Schlüssel speichern. */
  geheimnis: string | undefined;
  /**
   * Pro Dienst, ob turned ihn anbietet. Der Entscheider immer: Mit eigenem Schlüssel entscheidet er auch ohne den von turned (Ticket 683).
   * Deepgram immer: Das Mikrofon geht stets an Deepgram, mit eigenem Schlüssel auch ohne DEEPGRAM_API_KEY.
   */
  angeboten: Record<Dienst, boolean | (() => Promise<boolean>)>;
  /** Ticket 284: ob turned für den Dienst einen Schlüssel hat, die Vorgabe des Administrators. Bei jedem Lesen neu gefragt. */
  vorgabe: (dienst: Dienst) => Promise<boolean>;
  pruefaufruf: DienstPruefaufruf;
}): Dienstschluessel {
  const geheim = geheimnis ? schluesselAbleiten(geheimnis, ZWECK) : null;
  /** Ticket 261: Ob turned Jev nutzt, kann sich ohne Neustart ändern, darum bei jedem Lesen neu. */
  async function verfuegbar(): Promise<Record<Dienst, boolean>> {
    const an = async (d: Dienst) => {
      const a = angeboten[d];
      return geheim !== null && (typeof a === "function" ? await a() : a);
    };
    return { typesafe: await an("typesafe"), deepgram: await an("deepgram"), tavily: await an("tavily"), mistral: await an("mistral"), cohere: await an("cohere") };
  }
  // Person und Dienst sind als zusätzliche Prüfangabe eingebunden: Ein Schlüsseltext taugt nur für seine Zeile.
  const bindung = (personId: string, dienst: Dienst) => `${personId}/${dienst}`;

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
    const zeilen = await alsPerson(db, personId, (tx) => tx.select().from(tabelle).where(eq(tabelle.personId, personId)));
    const stand: DienstschluesselStand = {
      verfuegbar: await verfuegbar(),
      vorgabe: {
        typesafe: await vorgabe("typesafe"),
        deepgram: await vorgabe("deepgram"),
        tavily: await vorgabe("tavily"),
        mistral: await vorgabe("mistral"),
        cohere: await vorgabe("cohere"),
      },
      typesafe: null,
      deepgram: null,
      tavily: null,
      mistral: null,
      cohere: null,
    };
    for (const z of zeilen) {
      // Ohne lesbaren Schlüssel zeigt die Oberfläche keine Endung, die Person kann ihn aber löschen.
      let endung = "";
      try {
        endung = klartext(personId, z.dienst, z.schluessel).slice(-4);
      } catch (fehler) {
        if (!(fehler instanceof OhneGeheimnis)) throw fehler;
      }
      if (z.dienst === "typesafe") stand.typesafe = { endung, modell: z.modell };
      else stand[z.dienst] = { endung };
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

    speichern: async (personId, dienst, { schluessel, modell }) => {
      if (!geheim || !(await verfuegbar())[dienst]) throw new SchluesselAbgelehnt(`Auf diesem Server lässt sich kein Schlüssel für ${DIENSTNAME[dienst]} speichern.`);
      const alt = schluessel === undefined ? await zeile(personId, dienst) : null;
      // Ein Schlüssel von TypeSafe geht nie an OpenRouter.
      const neu = schluessel ?? (alt !== null && alt.modell !== null ? klartext(personId, dienst, alt.schluessel) : null);
      if (neu === null) throw new SchluesselAbgelehnt("Für OpenRouter ist noch kein Schlüssel gespeichert.");
      try {
        await pruefaufruf(dienst, neu, modell);
      } catch (fehler) {
        const grund = fehler instanceof Error ? fehler.message : String(fehler);
        throw new SchluesselAbgelehnt(modell === null ? `${ANBIETERNAME[dienst]} lehnt den Schlüssel ab: ${grund}` : `Das Modell ${modell} lässt sich nicht nutzen. ${grund}`);
      }
      const verschluesselt = verschluesseln(geheim, bindung(personId, dienst), neu);
      await alsPerson(db, personId, (tx) =>
        tx
          .insert(tabelle)
          .values({ personId, dienst, schluessel: verschluesselt, modell })
          .onConflictDoUpdate({ target: [tabelle.personId, tabelle.dienst], set: { schluessel: verschluesselt, modell, geaendertAm: sql`now()` } }),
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

    entscheider: async (personId) => {
      const z = await zeile(personId, "typesafe");
      return z ? { schluessel: klartext(personId, "typesafe", z.schluessel), modell: z.modell } : null;
    },

    hat: async (personId, dienst) => (await zeile(personId, dienst)) !== null,
  };
}

/** GET /api/dienstschluessel, PUT und DELETE /api/dienstschluessel/<dienst> (Tickets 202 und 203). */
export function dienstschluesselRouten(dienste: Dienstschluessel) {
  const routen = new Hono<Angemeldet>();

  routen.get("/dienstschluessel", async (c) => c.json<DienstschluesselStand>(await dienste.lesen(c.var.personId)));

  routen.put("/dienstschluessel/:dienst", async (c) => {
    const dienst = dienstSchema.safeParse(c.req.param("dienst"));
    const eingabe = dienstschluesselSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!dienst.success || !eingabe.success || (dienst.data !== "typesafe" && eingabe.data.modell !== null)) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    try {
      return c.json<DienstschluesselStand>(await dienste.speichern(c.var.personId, dienst.data, eingabe.data));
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
