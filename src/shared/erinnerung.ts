// Ticket 611: Mitteilungen, die ans Lernen erinnern. Gemeinsam für die Oberfläche und die Desktop-App. Ohne Pakete, weil
// das Fensterprogramm der Desktop-App keine mitbringt.

export interface Erinnerung {
  an: boolean;
  /** Ortszeit, "HH:MM". */
  uhrzeit: string;
}

export const UHRZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Was die Desktop-App der Oberfläche als `window.turnedErinnerung` gibt. Im Browser fehlt es. */
export interface ErinnerungZugang {
  lesen: () => Promise<Erinnerung>;
  /** Gibt zurück, was danach gilt, oder null, wenn das Betriebssystem die Änderung nicht annahm. */
  setzen: (an: boolean, uhrzeit: string) => Promise<Erinnerung | null>;
}
