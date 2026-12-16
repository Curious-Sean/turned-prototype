import { eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { diagramm, nachricht, notiz, skizze, thema } from "./db/schema";

/**
 * Ticket 157: An welchen Nachrichten der Session "Speichern" an ist (04-oberflaeche.md, "Speichern ist ein Umschalter").
 * Bei Turny: Die Antwort liegt als Notiz vor, dann mit dem Namen ihres Themas oder null, oder ihre Diagramme liegen unter
 * Diagramme. Bei der Person: Die Kopie ihrer Skizze liegt unter Skizzen. Liest als die Person in `tx`.
 */
export async function gespeichertIn(tx: AppDb, sessionId: string): Promise<Map<string, { thema: string | null }>> {
  const notizen = await tx
    .select({ nachrichtId: nachricht.id, thema: thema.name })
    .from(notiz)
    .innerJoin(nachricht, eq(nachricht.id, notiz.herkunftNachrichtId))
    .leftJoin(thema, eq(thema.id, notiz.themaId))
    .where(eq(nachricht.sessionId, sessionId));
  const diagramme = await tx
    .select({ nachrichtId: nachricht.id })
    .from(diagramm)
    .innerJoin(nachricht, eq(nachricht.id, diagramm.herkunftNachrichtId))
    .where(eq(nachricht.sessionId, sessionId));
  const skizzen = await tx
    .select({ nachrichtId: nachricht.id })
    .from(skizze)
    .innerJoin(nachricht, eq(nachricht.skizzeId, skizze.kopieVon))
    .where(eq(nachricht.sessionId, sessionId));
  return new Map([
    ...[...diagramme, ...skizzen].map((z) => [z.nachrichtId, { thema: null }] as const),
    ...notizen.map((z) => [z.nachrichtId, { thema: z.thema }] as const),
  ]);
}
