import {
  anbieterSchema,
  type Anbieter,
  type Anbieterschluessel,
  type Modellseite,
  type ModelleSpeichern,
} from "../shared/schemas";
import { eq, sql } from "drizzle-orm";
import { EMBEDDING_MODELL, EMBEDDING_PREIS, RERANK_MODELL, RERANK_PREIS } from "./bedeutung";
import { alsPerson, type Datenbank } from "./db/client";
import { anbieterschluessel, modellwahl as modellwahlTabelle } from "./db/schema";
import { entschluesseln, schluesselAbleiten, Unlesbar, verschluesseln } from "./verschluesselung";
import { KeinSchluessel, SCHLUESSEL_VARIABLE } from "./gateway/anbieter";
import type { Modellart, Modellkatalog } from "./gateway/katalog";
import { guenstigZugang, turnyZugang, type TurnyZugang } from "./konfiguration";

// Die Wahl des Administrators für den Modus "Modell von turned" (ADR 0007, Ticket 50). Sie liegt in der Tabelle
// `modellwahl`. Ohne gespeicherte Wahl gelten `TURNY_*` aus `.env` als Startwerte (Ticket 48).
// Dazu die Schlüssel von turned je Anbieter, die der Administrator auf derselben Seite einträgt (Ticket 70). Sie liegen
// verschlüsselt in `anbieterschluessel`. Ein Schlüssel aus der Umgebung oder `.env` geht vor.

/** Die Wahl lässt sich nicht speichern. `message` sagt dem Administrator, warum. */
export class UngueltigeWahl extends Error {}

export interface Modellwahl {
  /**
   * Anbieter, Modell und Schlüssel, die jetzt für `art` gelten. Das Gateway fragt bei jedem Aufruf, so gilt eine neue
   * Wahl ohne Neustart. Wirft `KeinSchluessel`, wenn der Schlüssel des Anbieters fehlt (Ticket 70), und einen anderen
   * Fehler, wenn die geltende Wahl die Prüfung sonst nicht mehr besteht, etwa ohne Preis im Katalog.
   */
  zugang: (art: Modellart) => Promise<TurnyZugang>;
  /**
   * Beide geltenden Zugänge zugleich, für die Zeile beim Start. Ohne gespeicherte Wahl und ohne günstiges Modell in
   * `.env` ist `guenstig` dasselbe Objekt wie `gut`, wie bei `guenstigZugang`.
   */
  geltend: () => Promise<Record<Modellart, TurnyZugang>>;
  /** Die geltende Wahl und die Auswahllisten für die Seite "Modelle". */
  seite: () => Promise<Omit<Modellseite, "dienste" | "einbetten">>;
  /**
   * Prüft die Wahl wie beim Start und speichert sie im Namen von `administratorId`. Wirft `UngueltigeWahl`, ohne etwas zu
   * speichern. Die Datenbank nimmt die Wahl nur an, wenn die Person die Rolle Administrator hat (Migration 0038).
   */
  speichern: (administratorId: string, wahl: ModelleSpeichern) => Promise<void>;
  /**
   * Speichert den Schlüssel von turned für `anbieter`, verschlüsselt, oder ersetzt den gespeicherten. Er gilt ab dem
   * nächsten Aufruf, ausser die Umgebung nennt einen für denselben Anbieter. Die Datenbank nimmt ihn nur vom Administrator.
   */
  schluesselSpeichern: (administratorId: string, anbieter: Anbieter, schluessel: string) => Promise<void>;
  /**
   * Ticket 344: der geltende Schlüssel von turned für `anbieter`, aus der Umgebung, sonst der gespeicherte, sonst null.
   * Mistral OCR nutzt den Schlüssel des Anbieters Mistral.
   */
  anbieterSchluessel: (anbieter: Anbieter) => Promise<string | null>;
  /** Löscht den gespeicherten Schlüssel für `anbieter`. Einer aus der Umgebung bleibt. */
  schluesselLoeschen: (administratorId: string, anbieter: Anbieter) => Promise<void>;
}

export interface ModellwahlEinstellungen {
  db: Datenbank;
  /**
   * Umgebung mit den Schlüsseln, den Startwerten `TURNY_*` und BETTER_AUTH_SECRET, beim Server `process.env`. Aus dem
   * Geheimnis leitet turned den Schlüssel ab, mit dem die Schlüssel in der Datenbank verschlüsselt sind. Ohne Geheimnis
   * lassen sich keine speichern.
   */
  umgebung: Partial<Record<string, string>>;
  katalog: Pick<Modellkatalog, "preis" | "waehlbar">;
}

const ARTEN = ["gut", "guenstig"] as const satisfies Modellart[];
const NAME: Record<Modellart, string> = { gut: "Gutes Modell", guenstig: "Günstiges Modell" };

/** Zweck der Schlüsselableitung aus BETTER_AUTH_SECRET. Ändern macht gespeicherte Schlüssel unlesbar. */
const ZWECK = "turned anbieterschluessel v1";

/** Die letzten vier Zeichen, nur bei Schlüsseln ab 12 Zeichen. Bei kürzeren verrieten vier Zeichen zu viel. */
function endung(schluessel: string): string {
  return schluessel.length >= 12 ? schluessel.slice(-4) : "";
}

function gesetzt(wert: string | undefined): wert is string {
  return wert !== undefined && wert.trim() !== "";
}

export function modellwahlErstellen({ db, umgebung: start, katalog }: ModellwahlEinstellungen): Modellwahl {
  const geheimnis = start.BETTER_AUTH_SECRET;
  const verschluesselung = gesetzt(geheimnis) ? schluesselAbleiten(geheimnis, ZWECK) : null;

  /** Die gespeicherten Schlüssel je Anbieter, entschlüsselt. `null`: gespeichert, aber mit diesem Geheimnis unlesbar. */
  async function gespeicherteSchluessel(): Promise<Partial<Record<Anbieter, string | null>>> {
    // Ticket 261: Die Tabelle hält auch die Schlüssel der Dienste, sie gehören nicht hierher.
    const { rows } = await db.pool.query<{ anbieter: Anbieter; schluessel: string }>(
      "SELECT anbieter, schluessel FROM anbieterschluessel WHERE anbieter = ANY($1)",
      [anbieterSchema.options],
    );
    return Object.fromEntries(
      rows.map((z) => {
        if (!verschluesselung) return [z.anbieter, null];
        try {
          return [z.anbieter, entschluesseln(verschluesselung, z.anbieter, z.schluessel)];
        } catch (fehler) {
          if (fehler instanceof Unlesbar) return [z.anbieter, null];
          throw fehler;
        }
      }),
    );
  }

  /**
   * Die Umgebung, wie sie für Aufrufe gilt: Fehlt dort der Schlüssel eines Anbieters, tritt der gespeicherte ein. So
   * gelten alle Prüfungen von Ticket 50 für Schlüssel aus Umgebung und Datenbank gleich.
   */
  async function umgebungJetzt(): Promise<Partial<Record<string, string>>> {
    const gespeichert = await gespeicherteSchluessel();
    const ergaenzt: Partial<Record<string, string>> = { ...start };
    for (const anbieter of anbieterSchema.options) {
      const variable = SCHLUESSEL_VARIABLE[anbieter];
      const wert = gespeichert[anbieter];
      if (!gesetzt(start[variable]) && gesetzt(wert ?? undefined)) ergaenzt[variable] = wert ?? undefined;
    }
    return ergaenzt;
  }

  async function schluesselStand(): Promise<Anbieterschluessel[]> {
    const gespeichert = await gespeicherteSchluessel();
    return anbieterSchema.options.map((anbieter) => {
      const ausUmgebung = start[SCHLUESSEL_VARIABLE[anbieter]];
      const inDatenbank = gespeichert[anbieter];
      const umgebungEintrag = gesetzt(ausUmgebung) ? { endung: endung(ausUmgebung.trim()) } : null;
      const gespeichertEintrag =
        inDatenbank === undefined ? null : { endung: inDatenbank === null ? "" : endung(inDatenbank), lesbar: inDatenbank !== null };
      const gilt = umgebungEintrag ? "umgebung" : gespeichertEintrag?.lesbar ? "gespeichert" : null;
      return { anbieter, gilt, umgebung: umgebungEintrag, gespeichert: gespeichertEintrag };
    });
  }

  /**
   * Dieselben Prüfungen wie beim Start in `turnyZugang`: bekannter Anbieter, Schlüssel vorhanden, Preis im Katalog.
   * Dazu muss das Modell in der Auswahlliste stehen, also die nötigen Fähigkeiten haben, denn Freitext gibt es nicht.
   */
  function pruefen(umgebung: Partial<Record<string, string>>, art: Modellart, anbieter: string, modell: string): TurnyZugang {
    const bekannt = anbieterSchema.safeParse(anbieter);
    if (!bekannt.success) {
      throw new UngueltigeWahl(`${NAME[art]}: Anbieter ${anbieter} ist unbekannt. Möglich sind: ${anbieterSchema.options.join(", ")}.`);
    }
    if (katalog.preis(bekannt.data, modell) === undefined) {
      throw new UngueltigeWahl(
        `${NAME[art]}: Für ${modell} von ${anbieter} nennt der Modellkatalog keinen Preis. Ohne Preis prüft das Gateway das Kostenlimit nicht.`,
      );
    }
    if (!katalog.waehlbar(bekannt.data, art, "turned").some((m) => m.id === modell)) {
      throw new UngueltigeWahl(`${NAME[art]}: ${modell} von ${anbieter} hat nicht die Fähigkeiten, die turned dafür braucht.`);
    }
    const variable = SCHLUESSEL_VARIABLE[bekannt.data];
    const schluessel = umgebung[variable];
    if (schluessel === undefined || schluessel.trim() === "") throw new KeinSchluessel(bekannt.data, modell, variable);
    return { anbieter: bekannt.data, modell, schluessel };
  }

  async function gespeichert(): Promise<Partial<Record<Modellart, { anbieter: string; modell: string }>>> {
    const { rows } = await db.pool.query<{ art: Modellart; anbieter: string; modell: string }>(
      "SELECT art, anbieter, modell FROM modellwahl",
    );
    return Object.fromEntries(rows.map((z) => [z.art, { anbieter: z.anbieter, modell: z.modell }]));
  }

  /**
   * Die geltende Wahl beider Arten: gespeichert, sonst aus `.env` wie beim Start. Fehlt ein Schlüssel, wirft sie
   * `KeinSchluessel`. Mit `ohneSchluessel` gibt sie die Wahl trotzdem zurück, mit leerem Schlüssel: nur für die Anzeige.
   */
  async function geltend(ohneSchluessel = false): Promise<Record<Modellart, TurnyZugang>> {
    const [wahl, umgebung] = await Promise.all([gespeichert(), umgebungJetzt()]);
    const nehmen = (zugang: () => TurnyZugang): TurnyZugang => {
      try {
        return zugang();
      } catch (fehler) {
        if (ohneSchluessel && fehler instanceof KeinSchluessel) return { anbieter: fehler.anbieter, modell: fehler.modell, schluessel: "" };
        throw fehler;
      }
    };
    const gut = nehmen(() => (wahl.gut ? pruefen(umgebung, "gut", wahl.gut.anbieter, wahl.gut.modell) : turnyZugang(umgebung, katalog)));
    const guenstig = nehmen(() =>
      wahl.guenstig ? pruefen(umgebung, "guenstig", wahl.guenstig.anbieter, wahl.guenstig.modell) : guenstigZugang(umgebung, gut, katalog),
    );
    return { gut, guenstig };
  }

  return {
    zugang: async (art) => (await geltend())[art],
    geltend: () => geltend(),

    seite: async () => {
      const [{ gut, guenstig }, schluessel] = await Promise.all([geltend(true), schluesselStand()]);
      /** Anbieter mit Schlüssel aus Umgebung oder Datenbank. Nur sie erscheinen in der Auswahl (Tickets 50 und 70). */
      const mitSchluessel = schluessel.filter((s) => s.gilt !== null).map((s) => s.anbieter);
      const modelle = (anbieter: Anbieter, art: Modellart) =>
        katalog.waehlbar(anbieter, art, "turned").flatMap((m) =>
          m.preis ? [{ id: m.id, name: m.name, eingabe: m.preis.eingabe, ausgabe: m.preis.ausgabe, bilder: m.bilder }] : [],
        );
      const auswahl = (art: Modellart) => mitSchluessel.map((anbieter: Anbieter) => ({ anbieter, modelle: modelle(anbieter, art) }));
      return {
        wahl: {
          gut: { anbieter: gut.anbieter, modell: gut.modell },
          guenstig: { anbieter: guenstig.anbieter, modell: guenstig.modell },
        },
        auswahl: { gut: auswahl("gut"), guenstig: auswahl("guenstig") },
        modelle: anbieterSchema.options.map((anbieter) => ({ anbieter, gut: modelle(anbieter, "gut"), guenstig: modelle(anbieter, "guenstig") })),
        schluessel,
        festpreise: [
          { aufgabe: "embeddings", anbieter: "cohere", modell: EMBEDDING_MODELL, eingabe: EMBEDDING_PREIS.eingabe },
          { aufgabe: "reranker", anbieter: "cohere", modell: RERANK_MODELL, eingabe: RERANK_PREIS.eingabe },
        ],
      };
    },

    speichern: async (administratorId, wahl) => {
      const umgebung = await umgebungJetzt();
      const zeilen = ARTEN.map((art) => {
        try {
          const { anbieter, modell } = pruefen(umgebung, art, wahl[art].anbieter, wahl[art].modell);
          return { art, anbieter, modell };
        } catch (fehler) {
          if (fehler instanceof KeinSchluessel) throw new UngueltigeWahl(`${NAME[art]}: ${fehler.message}`);
          throw fehler;
        }
      });
      await alsPerson(db, administratorId, async (tx) => {
        await tx
          .insert(modellwahlTabelle)
          .values(zeilen)
          .onConflictDoUpdate({
            target: modellwahlTabelle.art,
            set: { anbieter: sql`excluded.anbieter`, modell: sql`excluded.modell`, geaendertAm: sql`now()` },
          });
      });
    },

    anbieterSchluessel: async (anbieter) => {
      const wert = (await umgebungJetzt())[SCHLUESSEL_VARIABLE[anbieter]];
      return gesetzt(wert) ? wert.trim() : null;
    },

    schluesselSpeichern: async (administratorId, anbieter, schluessel) => {
      if (!verschluesselung) throw new Error("BETTER_AUTH_SECRET fehlt, ein Schlüssel lässt sich nicht verschlüsselt speichern");
      const wert = verschluesseln(verschluesselung, anbieter, schluessel.trim());
      await alsPerson(db, administratorId, (tx) =>
        tx
          .insert(anbieterschluessel)
          .values({ anbieter, schluessel: wert })
          .onConflictDoUpdate({ target: anbieterschluessel.anbieter, set: { schluessel: wert, geaendertAm: sql`now()` } }),
      );
    },

    schluesselLoeschen: async (administratorId, anbieter) => {
      await alsPerson(db, administratorId, (tx) => tx.delete(anbieterschluessel).where(eq(anbieterschluessel.anbieter, anbieter)));
    },
  };
}
