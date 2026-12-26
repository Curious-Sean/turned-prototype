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
 * Die Dokumente der Session, auch ausgeschaltete und entfernte: Frühere Belege nennen ihr Kürzel. Das Kürzel D1, D2 trägt
 * die gespeicherte Nummer des Dokuments in der Session (Ticket 275). So behält jedes Dokument Kürzel, Belege und Farbe,
 * auch wenn ein anderes im Papierkorb liegt (Ticket 255) oder endgültig gelöscht ist. Ein Dokument im Papierkorb fehlt im
 * Ergebnis.
 */
export async function dokumenteLesen(tx: AppDb, sessionId: string): Promise<SessionDokument[]> {
  const zeilen = await tx
    .select({
      nr: sessionDokument.nr,
      id: dokument.id,
      dateiname: dokument.dateiname,
      art: dokument.art,
      webadresse: dokument.webadresse,
      status: dokument.status,
      zustand: sessionDokument.zustand,
      hinzugefuegt: sessionDokument.hinzugefuegt,
    })
    .from(sessionDokument)
    .innerJoin(dokument, eq(dokument.id, sessionDokument.dokumentId))
    .where(eq(sessionDokument.sessionId, sessionId))
    .orderBy(asc(sessionDokument.nr));
  return zeilen.map((d) => ({
    kurz: `D${String(d.nr)}`,
    id: d.id,
    dateiname: d.dateiname,
    art: d.art,
    webadresse: d.webadresse,
    bereit: d.status === "bereit",
    an: d.zustand === "an",
    hinzugefuegt: d.hinzugefuegt,
    entfernt: d.zustand === "entfernt",
  }));
}
