import { eq, type SQL } from "drizzle-orm";
import type { konzept, lernziel } from "./db/schema";

// Ticket 664: Wem Lernziele und Konzepte gehören, einem Thema oder einer Session ohne Thema (ADR 0011). Die Datenbank
// erzwingt mit `lernziel_thema_oder_session` und `konzept_thema_oder_session`, dass genau eines gesetzt ist. Für
// Dokumente steht die Regel in `dokumente/besitz.ts`, dort gibt es zusätzlich "Nicht zugeordnet".

export type Besitzer = { themaId: string } | { sessionId: string };

/** Wem die Lernziele und Konzepte einer Session gehören: ihrem Thema, ohne Thema ihr selbst. */
export function besitzerInSession(sessionId: string, themaId: string | null): Besitzer {
  return themaId === null ? { sessionId } : { themaId };
}

/** Bedingung auf `lernziel` oder `konzept`: alles, was diesem Besitzer gehört. */
export function gehoert(tabelle: typeof lernziel | typeof konzept, b: Besitzer): SQL {
  return "themaId" in b ? eq(tabelle.themaId, b.themaId) : eq(tabelle.sessionId, b.sessionId);
}

/** Beide Spalten des Besitzers, zum Anlegen und beim Wechsel des Besitzers. */
export function besitzerSpalten(b: Besitzer): { themaId: string | null; sessionId: string | null } {
  return "themaId" in b ? { themaId: b.themaId, sessionId: null } : { themaId: null, sessionId: b.sessionId };
}
