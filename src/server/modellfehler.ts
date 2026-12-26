import { fehlerMelden, grundAus } from "./fehlergrund";
import { KeinSchluessel, KostenlimitErreicht } from "./gateway";
import type { Fehler, Fehlergrund } from "../shared/schemas";

/** Fehler eines Modellaufrufs als Antwort der API. */
export function modellFehler(fehler: unknown, was = "Turny konnte nicht antworten"): { code: Fehler["code"]; status: 429 | 502 | 503; grund: Fehlergrund } {
  // Ticket 333: der Grund mit Herkunft, Wortlaut und ID. Ins Protokoll kommen nur Störungen.
  if (fehler instanceof KostenlimitErreicht) return { code: "kostenlimit_erreicht", status: 429, grund: grundAus(fehler) };
  if (fehler instanceof KeinSchluessel) return { code: "kein_schluessel", status: 503, grund: grundAus(fehler) };
  return { code: "turny_fehler", status: 502, grund: fehlerMelden(was, fehler) };
}
