import { asc, eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { dokument, sessionDokument } from "./db/schema";
import type { BelegDokument } from "../shared/schemas";

/** Ein Dokument der Session mit Kürzel und Seiten für das Material. */
export interface SessionDokument extends BelegDokument {
  bereit: boolean;
  /** Turny liest es: der Schalter im Reiter "Dokumente" (Ticket 174). */
  an: boolean;
  hinzugefuegt: boolean;
  entfernt: boolean;
}

/**
 * Die Dokumente der Session, auch ausgeschaltete und entfernte: Frühere Belege nennen ihr Kürzel. Die Kürzel D1, D2
 * folgen der Reihenfolge, in der die Dokumente zur Session kamen, beim Start der des Hochladens. So ändern sie sich nicht.
 */
export async function dokumenteLesen(tx: AppDb, sessionId: string): Promise<SessionDokument[]> {
  const zeilen = await tx
    .select({ id: dokument.id, dateiname: dokument.dateiname, art: dokument.art, status: dokument.status, zustand: sessionDokument.zustand, hinzugefuegt: sessionDokument.hinzugefuegt })
    .from(sessionDokument)
    .innerJoin(dokument, eq(dokument.id, sessionDokument.dokumentId))
    .where(eq(sessionDokument.sessionId, sessionId))
    .orderBy(asc(sessionDokument.aufgenommenAm), asc(dokument.hochgeladenAm), asc(dokument.id));
  return zeilen.map((d, i) => ({
    kurz: `D${String(i + 1)}`,
    id: d.id,
    dateiname: d.dateiname,
    art: d.art,
    bereit: d.status === "bereit",
    an: d.zustand === "an",
    hinzugefuegt: d.hinzugefuegt,
    entfernt: d.zustand === "entfernt",
  }));
}
