import type { Dienst } from "../shared/schemas";
import { coherePruefen } from "./bedeutung";
import { deepgramPruefen } from "./deepgram";
import { jinaPruefen } from "./jina";
import { mistralPruefen } from "./dokumente/mistral-ocr";
import { suchdienstPruefen } from "./websuche";

const PRUEFUNG: Record<Dienst, (schluessel: string, holen?: typeof fetch) => Promise<void>> = {
  deepgram: deepgramPruefen,
  tavily: (schluessel, holen) => suchdienstPruefen("tavily", schluessel, holen),
  mistral: mistralPruefen,
  cohere: coherePruefen,
  jina: jinaPruefen,
};

/**
 * Prüft einen Schlüssel beim Speichern mit einem kleinen Aufruf an den Dienst, ohne Daten über Personen. Wirft, wenn der
 * Dienst ihn ablehnt. `holen` ersetzt in Tests das Netz.
 */
export function schluesselPruefen(dienst: Dienst, schluessel: string, holen?: typeof fetch): Promise<void> {
  return PRUEFUNG[dienst](schluessel, holen);
}
