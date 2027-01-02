import { arbeitsschrittAnhaengen, type Arbeitsschritt, type SessionNachricht, type TurnyEreignis } from "../shared/schemas";

// Ticket 740: was das Gespräch zeigt, solange Turny antwortet, und was ein Ereignis aus seinem Stream daran ändert. Ohne
// React, damit die Regeln ohne Browser prüfbar sind.

export interface LaufendeAntwort {
  /** Die eigene Antwort, die sofort im Gespräch steht. null, wenn Turny von sich aus schreibt, etwa bei Stille. */
  eigene: SessionNachricht | null;
  /** Turnys Text bis hierher. */
  turny: string;
  /** Ticket 766: Die Antwort gilt und steht im Gespräch. Vorher steht Turnys Text nur eingeklappt unter "Turny schreibt …". */
  fertig?: boolean;
  /** Ticket 77: Turnys Arbeitsschritte bis hierher. */
  schritte: Arbeitsschritt[];
  /** Ticket 554: Turny antwortet im Block im Verlauf, zum Plan oder nach einer Abweichung. */
  neben: boolean;
  /** Ticket 602: Turny zeichnet ein Diagramm. */
  zeichnet?: boolean;
}

/** Turny hat noch nichts geschrieben. */
export function antwortBeginnt(angaben: Partial<Pick<LaufendeAntwort, "eigene" | "neben" | "zeichnet">> = {}): LaufendeAntwort {
  return { eigene: null, turny: "", schritte: [], neben: false, ...angaben };
}

/** Die laufende Antwort nach einem Ereignis. Ereignisse, die sie nicht betreffen, geben sie unverändert zurück. */
export function antwortNach(bisher: LaufendeAntwort | null, ereignis: TurnyEreignis): LaufendeAntwort | null {
  // Ticket 557: Turnys Reaktion auf die Antwort ist gespeichert, jetzt schreibt er zum Plan. Der Wunsch steht schon im
  // geladenen Block.
  if (ereignis.art === "planwunsch_danach") return antwortBeginnt({ neben: true });
  if (!bisher) return null;
  switch (ereignis.art) {
    case "stueck":
      return { ...bisher, turny: bisher.turny + ereignis.text };
    case "arbeitsschritt":
      return { ...bisher, schritte: arbeitsschrittAnhaengen(bisher.schritte, ereignis.schritt) };
    case "neu":
      // Der Server hat den bisherigen Anlauf verworfen, etwa weil die Frage die Prüfung nicht bestand.
      return { ...bisher, turny: "" };
    case "fertig":
      return { ...bisher, fertig: true };
    case "planwunsch":
      // Ticket 554: Wunsch und Antwort stehen als Block im Verlauf. Die Sicherheit galt der Lernfrage.
      return { ...bisher, neben: true, eigene: bisher.eigene && { ...bisher.eigene, sicherheit: null, neben: "plan" } };
    default:
      return bisher;
  }
}
