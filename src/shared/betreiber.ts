import { z } from "zod";

/**
 * Wer diese Instanz von Turned betreibt (Ticket 542), aus BETREIBER_NAME und BETREIBER_KONTAKT. `kontakt` ist eine
 * E-Mail-Adresse oder eine Webadresse.
 */
export const betreiberSchema = z.object({ name: z.string(), kontakt: z.string().nullable() });
export type Betreiber = z.infer<typeof betreiberSchema>;

/** Antwort von GET /api/betreiber. null: In dieser Instanz ist niemand eingetragen. */
export const betreiberAntwortSchema = z.object({ betreiber: betreiberSchema.nullable() });
export type BetreiberAntwort = z.infer<typeof betreiberAntwortSchema>;

/** Der Urheber von Turned. Betreibt er die Instanz selbst, zeigt das Impressum auch sein Foto und LinkedIn. */
export const URHEBER = { name: "Sean Oppliger", kontakt: "info@turned.ch" } as const satisfies Betreiber;
