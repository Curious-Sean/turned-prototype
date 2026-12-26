import { eq, sql } from "drizzle-orm";
import type { DienstVonTurned, Dienststand } from "../shared/schemas";
import { dienstVonTurnedSchema } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { anbieterschluessel } from "./db/schema";
import { SchluesselAbgelehnt } from "./eigener-schluessel";
import { entschluesseln, schluesselAbleiten, Unlesbar, verschluesseln } from "./verschluesselung";

// Ticket 261: Die Schlüssel von turned für die Dienste neben den Sprachmodellen, Cohere, Jev von TypeSafe und Deepgram.
// Der Administrator trägt sie auf der Seite "Modelle" ein, wie die Schlüssel der Modellanbieter (Ticket 70): gleiche
// Tabelle `anbieterschluessel`, gleiche Verschlüsselung, nur die Endung sichtbar, ein Schlüssel aus der Umgebung geht vor.
// Anders als dort prüft ein kleiner Aufruf ohne Daten über Personen den Schlüssel, bevor er gespeichert wird.
// Jeder Aufruf eines Dienstes fragt hier nach dem Schlüssel, so gilt ein neuer ohne Neustart.

/** Der Aufruf beim Speichern. Er wirft, wenn der Dienst den Schlüssel ablehnt, und schickt keine Daten über Personen. */
export type DienstPruefung = (dienst: DienstVonTurned, schluessel: string) => Promise<void>;

export interface DiensteVonTurned {
  /** Der geltende Schlüssel: aus der Umgebung, sonst der gespeicherte, sonst null. Ein unlesbarer gilt als keiner. */
  schluessel: (dienst: DienstVonTurned) => Promise<string | null>;
  /** Je Dienst, welcher Schlüssel gilt, mit Endungen, in der Reihenfolge von `dienstVonTurnedSchema`. */
  stand: () => Promise<Dienststand[]>;
  /** Prüft den Schlüssel und speichert ihn erst dann. Wirft `SchluesselAbgelehnt`, ohne etwas zu ändern. */
  speichern: (administratorId: string, dienst: DienstVonTurned, schluessel: string) => Promise<void>;
  loeschen: (administratorId: string, dienst: DienstVonTurned) => Promise<void>;
}

/** Variable in `.env` oder in der Umgebung je Dienst. */
export const DIENST_VARIABLE: Record<DienstVonTurned, string> = {
  cohere: "COHERE_API_KEY",
  typesafe: "TYPESAFE_API_KEY",
  deepgram: "DEEPGRAM_API_KEY",
  tavily: "TAVILY_API_KEY",
};

const NAME: Record<DienstVonTurned, string> = { cohere: "Cohere", typesafe: "TypeSafe", deepgram: "Deepgram", tavily: "Tavily" };

/** Wie in `modellwahl.ts`: Zweck der Ableitung aus BETTER_AUTH_SECRET, der Dienst als zusätzliche Prüfangabe. */
const ZWECK = "turned anbieterschluessel v1";

function gesetzt(wert: string | undefined): string | null {
  const w = wert?.trim();
  return w ? w : null;
}

/** Die letzten vier Zeichen, nur bei Schlüsseln ab 12 Zeichen, wie bei den Modellanbietern. */
function endung(schluessel: string): string {
  return schluessel.length >= 12 ? schluessel.slice(-4) : "";
}

export function diensteVonTurnedErstellen({
  db,
  umgebung,
  pruefen,
}: {
  db: Datenbank;
  /** Umgebung mit BETTER_AUTH_SECRET und den Variablen aus `DIENST_VARIABLE`, beim Server `process.env`. */
  umgebung: Partial<Record<string, string>>;
  pruefen: DienstPruefung;
}): DiensteVonTurned {
  const geheimnis = gesetzt(umgebung.BETTER_AUTH_SECRET);
  const verschluesselung = geheimnis ? schluesselAbleiten(geheimnis, ZWECK) : null;

  /** Gespeicherte Schlüssel je Dienst, entschlüsselt. null: gespeichert, aber mit diesem Geheimnis unlesbar. */
  async function gespeichert(): Promise<Partial<Record<DienstVonTurned, string | null>>> {
    const { rows } = await db.pool.query<{ anbieter: string; schluessel: string }>(
      "SELECT anbieter, schluessel FROM anbieterschluessel WHERE anbieter = ANY($1)",
      [dienstVonTurnedSchema.options],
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

  return {
    schluessel: async (dienst) => gesetzt(umgebung[DIENST_VARIABLE[dienst]]) ?? (await gespeichert())[dienst] ?? null,

    stand: async () => {
      const db = await gespeichert();
      return dienstVonTurnedSchema.options.map((dienst) => {
        const aus = gesetzt(umgebung[DIENST_VARIABLE[dienst]]);
        const wert = db[dienst];
        const umgebungEintrag = aus ? { endung: endung(aus) } : null;
        const gespeichertEintrag = wert === undefined ? null : { endung: wert === null ? "" : endung(wert), lesbar: wert !== null };
        const gilt = umgebungEintrag ? "umgebung" : gespeichertEintrag?.lesbar ? "gespeichert" : null;
        return { dienst, gilt, umgebung: umgebungEintrag, gespeichert: gespeichertEintrag };
      });
    },

    speichern: async (administratorId, dienst, roh) => {
      const neu = roh.trim();
      if (!verschluesselung) throw new SchluesselAbgelehnt("BETTER_AUTH_SECRET fehlt, ein Schlüssel lässt sich nicht verschlüsselt speichern.");
      try {
        await pruefen(dienst, neu);
      } catch (fehler) {
        // Ohne den Schlüssel: Die Aufrufe schwärzen ihn in der Fehlermeldung, siehe `schluesselSchwaerzen`.
        const grund = fehler instanceof Error ? fehler.message : String(fehler);
        throw new SchluesselAbgelehnt(`${NAME[dienst]} lehnt den Schlüssel ab: ${grund}`);
      }
      const wert = verschluesseln(verschluesselung, dienst, neu);
      await alsPerson(db, administratorId, (tx) =>
        tx
          .insert(anbieterschluessel)
          .values({ anbieter: dienst, schluessel: wert })
          .onConflictDoUpdate({ target: anbieterschluessel.anbieter, set: { schluessel: wert, geaendertAm: sql`now()` } }),
      );
    },

    loeschen: async (administratorId, dienst) => {
      await alsPerson(db, administratorId, (tx) => tx.delete(anbieterschluessel).where(eq(anbieterschluessel.anbieter, dienst)));
    },
  };
}
