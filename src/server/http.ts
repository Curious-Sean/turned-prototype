import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Fehler } from "../shared/schemas";

/** Variablen einer angemeldeten Anfrage: `personId` setzt die Prüfung der Sitzung in `appErstellen`. */
export interface Angemeldet {
  /** Ticket 681: `abbruch` nur auf den langen Wegen aus vorgaenge.ts. Es endet, wenn die Person den Vorgang abbricht. */
  Variables: { personId: string; abbruch?: AbortSignal };
}

/** Die ID im Pfad, falls sie eine UUID ist. Sonst gibt es das Gesuchte nicht. */
export function idAusPfad(c: Context): string | null {
  const id = z.uuid().safeParse(c.req.param("id"));
  return id.success ? id.data : null;
}

/**
 * Beendet die Anfrage mit einem Fehlercode. Hono und `unerwarteterFehler` (fehlergrund.ts) geben die Antwort einer
 * `HTTPException` unverändert weiter. Nur vor der ersten Transaktion rufen: Der Abbruch rollt eine laufende zurück.
 */
export function abbrechen(code: Fehler["code"], status: 400 | 403 | 404 | 409): never {
  throw new HTTPException(status, { res: Response.json({ code } satisfies Fehler, { status }) });
}

/** Die ID im Pfad. Ist sie keine UUID, endet die Anfrage mit `nicht_gefunden` (404). */
export function idPflicht(c: Context): string {
  return idAusPfad(c) ?? abbrechen("nicht_gefunden", 404);
}

/** Der Rumpf der Anfrage in der Form des Schemas. Passt er nicht, endet die Anfrage mit `ungueltige_eingabe` (400). */
export async function eingabeLesen<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  const eingabe = schema.safeParse(await c.req.json().catch(() => null));
  return eingabe.success ? eingabe.data : abbrechen("ungueltige_eingabe", 400);
}

/**
 * Postgres meldet einen verletzten Fremdschlüssel mit Code 23503, etwa wenn ein Ordner oder Thema fehlt oder einer
 * anderen Person gehört. Drizzle verpackt den Fehler von pg in `cause`.
 */
export function istFremdschluesselFehler(fehler: unknown): boolean {
  const code = z.object({ code: z.literal("23503") });
  return z.union([code, z.object({ cause: code })]).safeParse(fehler).success;
}
