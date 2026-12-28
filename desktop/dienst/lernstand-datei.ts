// Ticket 611: die Datei, in der der Dienst den Stand des Lernzeitziels hinterlegt. Die Erinnerung liest sie, ohne Server
// und Datenbank zu starten. Sie nennt weder die Person noch Lerninhalte.

export const LERNSTAND_DATEI = "lernstand.json";

export interface Lernstand {
  /** Bis und mit diesem Tag ist nichts mehr offen, "JJJJ-MM-TT". Null: Das Lernzeitziel ist offen. */
  zielErreichtBis: string | null;
  /** Sprache der Person in Turned, null ohne Konto. */
  sprache: "de" | "en" | null;
}

/** Der Tag nach der Uhr dieses Computers, "JJJJ-MM-TT". */
export function alsTag(zeit: Date): string {
  return [zeit.getFullYear(), zeit.getMonth() + 1, zeit.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}
