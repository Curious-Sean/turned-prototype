import { loginZustimmungSchema, spracheSchema, type LoginZustimmung, type Sprache, type Zustimmungsart } from "./schemas";
import { uebersetzen } from "./woerterbuch";

/**
 * Aktuelle Fassung jedes Zustimmungstexts. Ändert sich ein Text im Wörterbuch,
 * bekommt er ein neues Datum. Dann fragt turned beim nächsten Login erneut.
 * `nicht_vertraulich` fragt turned ohnehin vor jedem Upload.
 */
export const ZUSTIMMUNGSFASSUNG: Record<Zustimmungsart, string> = {
  nutzungsbedingungen: "2026-12-09",
  datenschutz: "2026-12-09",
  nicht_vertraulich: "2026-12-10",
};

/**
 * Ticket 72: Fassung des Wortlauts beim Häkchen "Kontext mitschicken" im Feedback-Fenster. Steht in jeder Meldung, nicht
 * in `einwilligung`, weil dort die Person verknüpft ist. Ändert sich der Wortlaut im Wörterbuch, bekommt er ein neues Datum.
 */
export const KONTEXT_HAEKCHEN_FASSUNG = "kontext/2026-12-15";

export const LOGIN_ZUSTIMMUNGEN: readonly LoginZustimmung[] = loginZustimmungSchema.options;

/** Kennung der Textfassung, wie sie in `einwilligung.textfassung` steht, etwa "datenschutz/2026-12-09/de". */
export function textfassung(art: Zustimmungsart, sprache: Sprache): string {
  return `${art}/${ZUSTIMMUNGSFASSUNG[art]}/${sprache}`;
}

/**
 * Welche Zustimmungen des Logins noch fehlen, gegeben die Textfassungen, denen die Person zugestimmt und die sie nicht
 * widerrufen hat. Eine Zustimmung gilt, wenn die aktuelle Fassung in einer der Sprachen vorliegt.
 */
export function offeneZustimmungen(gegebeneFassungen: Iterable<string>): LoginZustimmung[] {
  const gegeben = new Set(gegebeneFassungen);
  return LOGIN_ZUSTIMMUNGEN.filter((art) => !spracheSchema.options.some((sprache) => gegeben.has(textfassung(art, sprache))));
}

export function zustimmungstext(art: Zustimmungsart, sprache: Sprache): string {
  return uebersetzen(sprache, `zustimmung.${art}.text`);
}
