// Ticket 660: Die verschlüsselte Sicherung der Desktop-App. Gemeinsam für die Oberfläche und die Desktop-App. Ohne Pakete,
// wie erinnerung.ts.

/** Wer die Datei hat, kann beliebig viele Passwörter probieren. Darum länger als beim Anmelden. */
export const SICHERUNG_PASSWORT_MIN = 12;
/** Entschieden am 29.12.2026 vom Gründer: einmal im Monat. */
export const SICHERUNG_ERINNERN_TAGE = 30;

export interface Sicherungsstand {
  /** Name des gewählten Ordners, ohne Pfad. null: noch keiner gewählt. */
  ordner: string | null;
  /** Zeitpunkt der letzten gelungenen Sicherung, ISO 8601. */
  letzte: string | null;
  erinnern: boolean;
  /** Seit 30 Tagen weder gesichert noch erinnert. */
  faellig: boolean;
}

/** `ordner`: nicht erreichbar, etwa weil der USB-Stick fehlt. */
export type SicherungAblehnung = "ordner" | "passwort" | "fehler";

/**
 * Was die Desktop-App der Oberfläche als `window.turnedSicherung` gibt. Im Browser fehlt es. Vor jedem Aufruf fragt das
 * Fensterprogramm den Server, ob das angemeldete Konto Administrator ist. Sonst antwortet es mit null und tut nichts.
 */
export interface SicherungZugang {
  lesen: () => Promise<Sicherungsstand | null>;
  /** Öffnet den Dialog des Systems. */
  ordnerWaehlen: () => Promise<Sicherungsstand | null>;
  erinnern: (an: boolean) => Promise<Sicherungsstand | null>;
  /** Der Hinweis ist weggeklickt und kommt frühestens in 30 Tagen wieder. */
  spaeter: () => Promise<Sicherungsstand | null>;
  /** Beendet Server und Datenbank, sichert und öffnet Turned neu. Bei "laeuft" schliesst sich das Fenster gleich. */
  sichern: (passwort: string) => Promise<SicherungAblehnung | "laeuft" | null>;
}
