import type { Context } from "hono";
import { z } from "zod";

/** Variablen einer angemeldeten Anfrage: `personId` setzt die Prüfung der Sitzung in `appErstellen`. */
export interface Angemeldet {
  Variables: { personId: string };
}

/** Die ID im Pfad, falls sie eine UUID ist. Sonst gibt es das Gesuchte nicht. */
export function idAusPfad(c: Context): string | null {
  const id = z.uuid().safeParse(c.req.param("id"));
  return id.success ? id.data : null;
}

/**
 * Postgres meldet einen verletzten Fremdschlüssel mit Code 23503, etwa wenn ein Ordner oder Thema fehlt oder einer
 * anderen Person gehört. Drizzle verpackt den Fehler von pg in `cause`.
 */
export function istFremdschluesselFehler(fehler: unknown): boolean {
  const code = z.object({ code: z.literal("23503") });
  return z.union([code, z.object({ cause: code })]).safeParse(fehler).success;
}
