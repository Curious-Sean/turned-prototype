import { streamText } from "ai";
import pg from "pg";
import { eq, sql } from "drizzle-orm";
import {
  anbieterSchema,
  type Anbieter,
  type Modellzugang,
  type ModellzugangSpeichern,
  type ModellzugangStand,
  type Modus,
} from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { eigenerSchluessel as tabelle } from "./db/schema";
import { sprachmodell, type ModellZugang } from "./gateway/anbieter";
import { entschluesseln as entschluesselnMit, schluesselAbleiten, Unlesbar, verschluesseln } from "./verschluesselung";
import type { Modellart, Modellkatalog } from "./gateway/katalog";

// Eigener API-Schlüssel pro Person, ADR 0007, Ticket 51. Solange eine Person einen Schlüssel gespeichert hat, gilt für sie
// der Modus "Eigener Schlüssel": Turny läuft über ihren Schlüssel und die Modelle, die sie gewählt hat, ohne Kostenlimit.
// Löscht sie ihn, gilt wieder "Modell von turned". Ein ungenutzter Schlüssel bleibt so nie gespeichert.

/** Die Wahl lässt sich nicht speichern. `message` sagt der Person, warum. Der alte Zustand bleibt. */
export class SchluesselAbgelehnt extends Error {}

/** Auf dem Server fehlt SCHLUESSEL_GEHEIMNIS. Ein eigener Schlüssel lässt sich weder speichern noch nutzen. */
export class OhneGeheimnis extends Error {}

/** Anbieter, Modell und Schlüssel der Person für einen Aufruf. */
export type EigenerZugang = Omit<ModellZugang, "fetch">;

/**
 * Der kleine Aufruf beim Speichern: Er wirft, wenn der Anbieter Schlüssel oder Modell ablehnt. Er schickt keine Daten
 * über Personen, nur eine feste Bitte um ein Wort.
 */
export type Pruefaufruf = (zugang: EigenerZugang) => Promise<void>;

/** Der Modellzugang ohne die Wahl der Verwaltung, die ergänzt `modellzugangRouten` (Ticket 332). */
export type ZugangOhneStandard = Omit<Modellzugang, "standard" | "claudeCode" | "chatgpt" | "lokal">;

export interface EigenerSchluessel {
  /** Ob SCHLUESSEL_GEHEIMNIS gesetzt ist. Sonst bietet die Oberfläche den eigenen Schlüssel nicht an. */
  verfuegbar: boolean;
  /** Stand und Auswahllisten für die Einstellungen der Person. */
  lesen: (personId: string) => Promise<ZugangOhneStandard>;
  /**
   * Prüft die Wahl, ruft den Anbieter einmal kurz mit Schlüssel und Modell auf und speichert erst dann, verschlüsselt.
   * Wirft `SchluesselAbgelehnt`, ohne etwas zu ändern.
   */
  speichern: (personId: string, wahl: ModellzugangSpeichern) => Promise<ZugangOhneStandard>;
  /** Löscht den Schlüssel. Danach gilt "Modell von turned". Geht auch ohne Geheimnis. */
  loeschen: (personId: string) => Promise<ZugangOhneStandard>;
  /**
   * Der Zugang der Person für `art`, oder `null` im Modus "Modell von turned". Ohne günstiges Modell gilt das gute.
   * Wirft `OhneGeheimnis`, wenn ein Schlüssel gespeichert ist, aber das Geheimnis fehlt oder nicht passt: Turny wechselt
   * dann nicht still auf den Schlüssel von turned, denn Inhalte gingen sonst an einen anderen Anbieter.
   */
  zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null>;
}

export interface EigenerSchluesselEinstellungen {
  db: Datenbank;
  /** SCHLUESSEL_GEHEIMNIS aus `.env`, mindestens 32 Zeichen. Ohne Angabe ist der eigene Schlüssel nicht verfügbar. */
  geheimnis: string | undefined;
  katalog: Pick<Modellkatalog, "waehlbar">;
  /** Ohne Angabe ein echter Aufruf an den Anbieter. Tests geben `fetch` mit Aufnahmen. */
  pruefaufruf?: Pruefaufruf;
}

/** Ein echter kleiner Aufruf über das AI SDK. `fetch` ersetzt die API des Anbieters, Tests spielen damit Aufnahmen ab. */
export function pruefaufrufUeberApi(fetch?: ModellZugang["fetch"]): Pruefaufruf {
  return async (zugang) => {
    const ergebnis = streamText({
      model: sprachmodell({ ...zugang, ...(fetch ? { fetch } : {}) }),
      prompt: "Antworte nur mit OK.",
      maxOutputTokens: 16,
      maxRetries: 0,
    });
    for await (const teil of ergebnis.stream) {
      if (teil.type === "error") throw teil.error instanceof Error ? teil.error : new Error(String(teil.error));
    }
  };
}

/** Zweck der Schlüsselableitung aus SCHLUESSEL_GEHEIMNIS. Ändern macht gespeicherte Schlüssel unlesbar. */
const ZWECK = "turned eigener schluessel v1";

/** Entschlüsselt den Schlüssel der Person. Passt das Geheimnis nicht, wirft es `OhneGeheimnis`. */
function entschluesseln(schluessel: Buffer, personId: string, gespeichert: string): string {
  try {
    return entschluesselnMit(schluessel, personId, gespeichert);
  } catch (fehler) {
    if (fehler instanceof Unlesbar) throw new OhneGeheimnis(`${fehler.message} (SCHLUESSEL_GEHEIMNIS)`);
    throw fehler;
  }
}

const NAME: Record<Modellart, string> = { gut: "Gutes Modell", guenstig: "Günstiges Modell" };

export function eigenerSchluesselErstellen({
  db,
  geheimnis,
  katalog,
  pruefaufruf = pruefaufrufUeberApi(),
}: EigenerSchluesselEinstellungen): EigenerSchluessel {
  const schluessel = geheimnis ? schluesselAbleiten(geheimnis, ZWECK) : null;

  /** Alle fünf Anbieter, auch ohne Schlüssel von turned, und auch Modelle ohne Preis (Ticket 51). */
  const auswahl = (art: Modellart) =>
    anbieterSchema.options.map((anbieter: Anbieter) => ({
      anbieter,
      modelle: katalog.waehlbar(anbieter, art, "eigenerSchluessel").map((m) => ({
        id: m.id,
        name: m.name,
        eingabe: m.preis?.eingabe ?? null,
        ausgabe: m.preis?.ausgabe ?? null,
        bilder: m.bilder,
      })),
    }));

  async function zeile(personId: string) {
    const [z] = await alsPerson(db, personId, (tx) => tx.select().from(tabelle).where(eq(tabelle.personId, personId)));
    return z;
  }

  function klartext(personId: string, gespeichert: string): string {
    if (!schluessel) throw new OhneGeheimnis("SCHLUESSEL_GEHEIMNIS fehlt in .env, der eigene Schlüssel der Person ist nicht lesbar");
    return entschluesseln(schluessel, personId, gespeichert);
  }

  async function lesen(personId: string): Promise<ZugangOhneStandard> {
    const z = await zeile(personId);
    let stand: ModellzugangStand = { modus: "turned" };
    if (z) {
      // Ohne lesbaren Schlüssel zeigt die Oberfläche keine Endung, die Person kann ihn aber löschen.
      let endung = "";
      try {
        endung = klartext(personId, z.schluessel).slice(-4);
      } catch (fehler) {
        if (!(fehler instanceof OhneGeheimnis)) throw fehler;
      }
      stand = { modus: "eigenerSchluessel", anbieter: z.anbieter, gut: z.modellGut, guenstig: z.modellGuenstig, endung };
    }
    return { verfuegbar: schluessel !== null, stand, auswahl: { gut: auswahl("gut"), guenstig: auswahl("guenstig") } };
  }

  function modellPruefen(art: Modellart, anbieter: Anbieter, modell: string): void {
    if (!katalog.waehlbar(anbieter, art, "eigenerSchluessel").some((m) => m.id === modell)) {
      throw new SchluesselAbgelehnt(`${NAME[art]}: ${modell} von ${anbieter} steht nicht in der Auswahl.`);
    }
  }

  return {
    verfuegbar: schluessel !== null,
    lesen,

    speichern: async (personId, wahl) => {
      if (!schluessel) throw new SchluesselAbgelehnt("Auf diesem Server lässt sich kein eigener Schlüssel speichern.");
      modellPruefen("gut", wahl.anbieter, wahl.gut);
      if (wahl.guenstig !== null) modellPruefen("guenstig", wahl.anbieter, wahl.guenstig);
      const alt = await zeile(personId);
      const neu =
        wahl.schluessel ?? (alt && alt.anbieter === wahl.anbieter ? klartext(personId, alt.schluessel) : undefined);
      if (neu === undefined) throw new SchluesselAbgelehnt("Bitte den Schlüssel für diesen Anbieter eintragen.");
      for (const modell of new Set([wahl.gut, wahl.guenstig ?? wahl.gut])) {
        try {
          await pruefaufruf({ anbieter: wahl.anbieter, modell, schluessel: neu });
        } catch (fehler) {
          const grund = fehler instanceof Error ? fehler.message : String(fehler);
          throw new SchluesselAbgelehnt(`${wahl.anbieter} lehnt Schlüssel oder Modell ${modell} ab: ${grund}`);
        }
      }
      const werte = {
        anbieter: wahl.anbieter,
        modellGut: wahl.gut,
        modellGuenstig: wahl.guenstig,
        schluessel: verschluesseln(schluessel, personId, neu),
      };
      await alsPerson(db, personId, (tx) =>
        tx
          .insert(tabelle)
          .values({ personId, ...werte })
          .onConflictDoUpdate({ target: tabelle.personId, set: { ...werte, geaendertAm: sql`now()` } }),
      );
      return lesen(personId);
    },

    loeschen: async (personId) => {
      await alsPerson(db, personId, (tx) => tx.delete(tabelle).where(eq(tabelle.personId, personId)));
      return lesen(personId);
    },

    zugang: async (personId, art) => {
      const z = await zeile(personId);
      if (!z) return null;
      const modell = art === "guenstig" ? (z.modellGuenstig ?? z.modellGut) : z.modellGut;
      return { anbieter: z.anbieter, modell, schluessel: klartext(personId, z.schluessel) };
    },
  };
}

/**
 * Der Zugang für das Gateway: Claude Code, wenn die Person es eingeschaltet hat (Ticket 466), ChatGPT, solange sie dort angemeldet ist (Ticket 584), ihre eigene Adresse (Ticket 634), mit eigenem Schlüssel der der Person, sonst `turned`, die Wahl des Administrators
 * (ADR 0007). Das Gateway fragt vor jedem Aufruf.
 */
export function zugangNachModus(
  eigener: Pick<EigenerSchluessel, "zugang">,
  art: Modellart,
  turned: () => Promise<EigenerZugang>,
  claudeCode?: { zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null> },
  chatgpt?: { zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null> },
  lokal?: { zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null> },
): (personId: string) => Promise<EigenerZugang & { modus: Modus }> {
  return async (personId) => {
    const cli = await claudeCode?.zugang(personId, art);
    if (cli) return { ...cli, modus: "claudeCode" };
    const abo = await chatgpt?.zugang(personId, art);
    if (abo) return { ...abo, modus: "chatgpt" };
    const server = await lokal?.zugang(personId, art);
    if (server) return { ...server, modus: "lokal" };
    const eigen = await eigener.zugang(personId, art);
    return eigen ? { ...eigen, modus: "eigenerSchluessel" } : { ...(await turned()), modus: "turned" };
  };
}

/**
 * Wie viele Personen einen Schlüssel gespeichert haben, für die Warnung beim Start ohne SCHLUESSEL_GEHEIMNIS. Liest als
 * Superuser über `verwaltungUrl`, denn unter Row-Level Security sieht ohne Person niemand eine Zeile. Liest nur die Zahl.
 */
export async function schluesselZaehlen(verwaltungUrl: string): Promise<number> {
  const client = new pg.Client({ connectionString: verwaltungUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ n: string }>("SELECT count(*) AS n FROM eigener_schluessel");
    return Number(rows[0]?.n ?? 0);
  } finally {
    await client.end();
  }
}
