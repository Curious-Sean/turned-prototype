import { createHash } from "node:crypto";
import { z } from "zod";
import {
  abfrageAbstandSchema,
  denkstufeSchema,
  dokumentartSchema,
  fokusSchema,
  prioritaetSchema,
  tiefeSchema,
  zeitstempelformatSchema,
  zeitstempelPositionSchema,
  zweckSchema,
  type ELearningInhaltArt,
} from "../shared/schemas";

/**
 * Ticket 155: woran eine Kopie denselben Inhalt in der nächsten Fassung erkennt: die Id von Karte, Notiz oder Dokument,
 * `frage:<Id>` bei einer Frage von Turny und `mitschrift:<Id der Session>`. Fehlt in Fassungen von vor Ticket 155.
 */
const schluesselFeld = z.string().optional();

/**
 * Ticket 42: die eingefrorene Fassung eines E-Learnings (03-lernablauf.md, "E-Learning erstellen", entschieden vom
 * Nutzer am 14.12.2026). Sie entsteht beim Erstellen aus den gewählten Inhalten und ändert sich danach nicht. Wer das
 * E-Learning öffnet, bekommt eine Kopie davon als eigenes Thema. Dateien liegen als Kopie in der Ablage, unter der
 * Person, die das E-Learning erstellt hat, und `datei` als Schlüssel. So bleibt die Fassung, auch wenn sie das Original
 * löscht. Lernziele heissen hier mit `schluessel`, Karten und Pfeile verweisen darauf.
 */
export const eLearningFassungSchema = z.object({
  zweck: zweckSchema,
  lernziele: z.array(
    z.object({
      schluessel: z.string(),
      wortlaut: z.string(),
      denkstufe: denkstufeSchema,
      erkennbarAn: z.string(),
      prioritaet: prioritaetSchema,
      aufgabe: z.boolean(),
    }),
  ),
  /** Von der Grundlage zum Lernziel, das darauf aufbaut, nur zwischen gewählten Lernzielen. */
  pfeile: z.array(z.object({ von: z.string(), nach: z.string() })),
  /** Karten ohne Lernstand. Auch Turnys Fragen stehen hier, Frage vorn, Bewertungspunkte hinten. */
  karten: z.array(z.object({ schluessel: schluesselFeld, lernziel: z.string(), frage: z.string(), antwort: z.string(), gesperrt: z.boolean() })),
  /** Eigene Notizen und die gewählten Abschnitte der Mitschriften, beide als Markdown wie im Export "Als MD und PNG". */
  notizen: z.array(
    z.object({
      schluessel: schluesselFeld,
      titel: z.string(),
      markdown: z.string(),
      /** Bilder und Skizzen der Notiz. `name` steht im Markdown als `![[name]]`. */
      bilder: z.array(z.object({ name: z.string(), datei: z.uuid(), art: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]), groesse: z.number().int(), pruefsumme: z.string().optional() })),
    }),
  ),
  dokumente: z.array(
    z.object({
      schluessel: schluesselFeld,
      datei: z.uuid(),
      dateiname: z.string(),
      art: dokumentartSchema,
      zeitstempelformat: zeitstempelformatSchema.nullable(),
      zeitstempelBeispiel: z.string().nullable(),
      zeitstempelPosition: zeitstempelPositionSchema.nullable(),
      seitenzahl: z.number().int(),
      ersteSeite: z.number().int(),
      originalseiten: z.array(z.number().int()).nullish(),
      bildseiten: z.array(z.number().int()).nullable(),
      woerter: z.number().int().nullable(),
      nichtVertraulichAm: z.string(),
      nichtVertraulichFassung: z.string(),
    }),
  ),
  start: z.object({
    fokus: fokusSchema,
    tiefe: tiefeSchema,
    abfrageAbstand: abfrageAbstandSchema,
    weglassen: z.string(),
    tiefenfilter: z.string(),
  }),
});
export type ELearningFassung = z.infer<typeof eLearningFassungSchema>;

/** Alle Dateien der Fassung, für das Löschen. */
export function dateienIn(f: ELearningFassung): string[] {
  return [...f.dokumente.map((d) => d.datei), ...f.notizen.flatMap((n) => n.bilder.map((b) => b.datei))];
}

/** Kurzer Fingerabdruck von Texten. Gleiche Texte, gleicher Abdruck. */
export function abdruck(...teile: string[]): string {
  return createHash("sha256").update(JSON.stringify(teile)).digest("hex");
}

/** Ticket 155: ein Inhalt der Fassung. `stand` ändert sich, wenn der Ersteller den Inhalt ändert. */
export interface FassungInhalt {
  art: ELearningInhaltArt;
  schluessel: string;
  name: string;
  stand: string;
}

/** Alle Inhalte der Fassung mit Schlüssel. Priorität und Aufgabe eines Lernziels stellt die lernende Person selbst ein, seine Denkstufe ändert sich nie. */
export function inhalteDer(f: ELearningFassung): FassungInhalt[] {
  const mit = (art: ELearningInhaltArt, schluessel: string | undefined, name: string, ...stand: string[]): FassungInhalt[] =>
    schluessel === undefined ? [] : [{ art, schluessel, name, stand: abdruck(...stand) }];
  return [
    ...f.lernziele.flatMap((l) => mit("lernziel", l.schluessel, l.wortlaut, l.wortlaut, l.erkennbarAn)),
    ...f.karten.flatMap((k) => mit("karte", k.schluessel, k.frage, k.frage, k.antwort)),
    ...f.notizen.flatMap((n) => mit("notiz", n.schluessel, n.titel, n.titel, n.markdown, ...n.bilder.map((b) => b.pruefsumme ?? ""))),
    // Eine Datei ändert sich nicht. Ein neuer Upload ist ein neues Dokument.
    ...f.dokumente.flatMap((d) => mit("dokument", d.schluessel, d.dateiname)),
  ];
}

/**
 * Ticket 155: ein Inhalt in der Kopie einer lernenden Person. `stand`: der Stand aus der Fassung, die sie zuletzt übernahm.
 * `eigen`: der Abdruck der Zeile gleich nach dem Kopieren. Weicht die Zeile davon ab, hat die Person sie selbst geändert.
 * `entfernt`: Der Ersteller nahm den Inhalt heraus, und die Person hat das zur Kenntnis genommen.
 */
export interface KopieInhalt {
  art: ELearningInhaltArt;
  schluessel: string;
  id: string;
  name: string;
  stand: string;
  eigen: string;
  entfernt?: boolean;
}
