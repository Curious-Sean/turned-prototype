import type { Square } from "chess.js";
import { z } from "zod";

// Die Formen der Schachpartie (03-lernablauf.md, "Schach"). Ohne chess.js, damit es nur lädt, wer Schach spielt. Die Regeln
// stehen in schach.ts.

export type Farbe = "w" | "b";
const FELD = /^[a-h][1-8]$/;
const feldSchema = z.custom<Square>((f) => typeof f === "string" && FELD.test(f));

export const UMWANDLUNGEN = ["q", "r", "b", "n"] as const;
export const schachzugSchema = z.object({ von: feldSchema, nach: feldSchema, umwandlung: z.enum(UMWANDLUNGEN).optional() });
export type Schachzug = z.infer<typeof schachzugSchema>;

export const BOTSTAERKEN = ["leicht", "mittel", "schwer"] as const;
export type Botstaerke = (typeof BOTSTAERKEN)[number];
export const UHRZEITEN = [3, 10, 15, 30] as const;
export const ZUEGE_PRO_KARTE_MAX = 5;
export const FALSCHE_MAX = 6;

/** Was die Person vor der Partie einstellt. */
export const partiewahlSchema = z.object({
  staerke: z.enum(BOTSTAERKEN),
  /** null: Karten aus allen Themen. */
  themaId: z.uuid().nullable(),
  zuegeProKarte: z.number().int().min(1).max(ZUEGE_PRO_KARTE_MAX),
  /** Nach so vielen falschen Karten ist die andere Seite am Zug. */
  falscheBisWechsel: z.number().int().min(1).max(FALSCHE_MAX),
  /** Bedenkzeit pro Seite. null: ohne Schachuhr. Bis Ticket 641 gab es 9 statt 10 Minuten, solche Partien sind noch gespeichert. */
  uhrMinuten: z.preprocess((m) => (m === 9 ? 10 : m), z.literal(UHRZEITEN).nullable()),
});
export type Partiewahl = z.infer<typeof partiewahlSchema>;
export const PARTIEWAHL_STANDARD: Partiewahl = { staerke: "mittel", themaId: null, zuegeProKarte: 1, falscheBisWechsel: 4, uhrMinuten: null };

export const partieEndeSchema = z.object({
  art: z.enum(["matt", "patt", "remis", "zeit", "aufgabe"]),
  sieger: z.enum(["w", "b"]).nullable(),
});

const seiteSchema = z.object({
  restMs: z.number().nullable(),
  /** Jede gestellte Karte in ihrer Reihenfolge, auch mehrfach. */
  gestellt: z.array(z.string()),
  /** Züge, die eine Karte schon freigeschaltet hat. */
  frei: z.number().int(),
});

export const partieSchema = z.object({
  wahl: partiewahlSchema,
  fen: z.string(),
  letzterZug: z.object({ von: feldSchema, nach: feldSchema }).nullable(),
  /** Alle Stellungen seit Beginn, für die dreifache Wiederholung. */
  stellungen: z.array(z.string()),
  /** Der gewählte Zug, der auf eine Karte wartet. */
  vorgemerkt: schachzugSchema.nullable(),
  /** Die offene Karte. `wiederholt`: Sie kam in dieser Partie schon und zählt darum nicht für das Lernen. */
  karte: z.object({ id: z.string(), wiederholt: z.boolean() }).nullable(),
  /** Falsche Karten seit der Wahl des Zugs. */
  falsche: z.number().int(),
  /** Diese Seite verlor eben ihren Zug, weil zu viele Karten falsch waren. */
  ausgesetzt: z.enum(["w", "b"]).nullable(),
  seiten: z.object({ w: seiteSchema, b: seiteSchema }),
  /** Beginn des Nachdenkens oder der offenen Karte. Solange der Bot zu überlegen scheint, liegt er in der Zukunft (Ticket 651). */
  phaseSeit: z.number(),
  ende: partieEndeSchema.nullable(),
});
export type Partie = z.infer<typeof partieSchema>;
