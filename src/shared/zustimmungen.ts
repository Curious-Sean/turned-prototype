import { loginZustimmungSchema, spracheSchema, type LoginZustimmung, type Sprache, type Zustimmungsart } from "./schemas";
import { uebersetzen } from "./woerterbuch";

/**
 * Aktuelle Fassung jedes Zustimmungstexts. Ändert sich ein Text im Wörterbuch,
 * bekommt er ein neues Datum. Dann fragt turned beim nächsten Start erneut.
 * `nicht_vertraulich` fragt turned ohnehin vor jedem Upload.
 */
export const ZUSTIMMUNGSFASSUNG: Record<Zustimmungsart, string> = {
  // Ticket 644: Seither lassen sich beide Dokumente vor dem Zustimmen öffnen, der Wortlaut der Bedingungen ist neu.
  nutzungsbedingungen: "2026-12-29",
  // Ticket 769: Die Seite nennt die Bildsuche und ihre Empfänger.
  // "b": Ticket 776 trennt, was immer gilt, von dem, was ein verbundener Dienst auslöst.
  // "c": Ticket 783 führt die Downloads bei den Diensten.
  // "d": Ticket 792 nennt bei der Bildsuche Wikipedia statt Openverse.
  // "e": Ticket 786 nennt, was die Suche auf Übersicht und Themenseite ans Sprachmodell schickt.
  datenschutz: "2027-01-01e",
  // "b": Am 22.12.2026 gab es zwei Wortlaute, der zweite ohne den Satz zu Jev und Mistral (Ticket 370).
  nicht_vertraulich: "2026-12-22b",
  // Ticket 42: Häkchen beim Erstellen eines E-Learnings mit Dokumenten.
  material_weitergeben: "2026-12-25",
};

export const LOGIN_ZUSTIMMUNGEN: readonly LoginZustimmung[] = loginZustimmungSchema.options;

/** Kennung der Textfassung, wie sie in `einwilligung.textfassung` steht, etwa "datenschutz/2026-12-09/de". */
export function textfassung(art: Zustimmungsart, sprache: Sprache): string {
  return `${art}/${ZUSTIMMUNGSFASSUNG[art]}/${sprache}`;
}

/**
 * Welche Zustimmungen zum Start noch fehlen, gegeben die Textfassungen, denen die Person zugestimmt und die sie nicht
 * widerrufen hat. Eine Zustimmung gilt, wenn die aktuelle Fassung in einer der Sprachen vorliegt.
 */
export function offeneZustimmungen(gegebeneFassungen: Iterable<string>): LoginZustimmung[] {
  const gegeben = new Set(gegebeneFassungen);
  return LOGIN_ZUSTIMMUNGEN.filter((art) => !spracheSchema.options.some((sprache) => gegeben.has(textfassung(art, sprache))));
}

export function zustimmungstext(art: Zustimmungsart, sprache: Sprache): string {
  return uebersetzen(sprache, `zustimmung.${art}.text`);
}
