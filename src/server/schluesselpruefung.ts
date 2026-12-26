import type { Dienst } from "../shared/schemas";
import { coherePruefen } from "./bedeutung";
import { deepgramPruefen } from "./deepgram";
import { mistralPruefen } from "./dokumente/mistral-ocr";
import { jevPruefen } from "./jev";
import { suchdienstPruefen } from "./websuche";

const PRUEFUNG: Record<Dienst, (schluessel: string, holen?: typeof fetch) => Promise<void>> = {
  typesafe: jevPruefen,
  deepgram: deepgramPruefen,
  tavily: (schluessel, holen) => suchdienstPruefen("tavily", schluessel, holen),
  mistral: mistralPruefen,
  cohere: coherePruefen,
};

/**
 * Prüft einen Schlüssel beim Speichern mit einem kleinen Aufruf an den Dienst, ohne Daten über Personen. Wirft, wenn der
 * Dienst ihn ablehnt. Gilt für die Schlüssel von turned und die der Personen. `holen` ersetzt in Tests das Netz.
 */
export function schluesselPruefen(dienst: Dienst, schluessel: string, holen?: typeof fetch): Promise<void> {
  return PRUEFUNG[dienst](schluessel, holen);
}
