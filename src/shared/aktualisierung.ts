// Ticket 633: Turned aus der Desktop-App heraus aktualisieren. Gemeinsam für die Oberfläche und die Desktop-App. Ohne
// Pakete, wie erinnerung.ts.

/** `unterschrift`: Die neuste Version ist nicht richtig unterschrieben (Ticket 659). `geladen` gibt es nur unter Windows, `neu` nur auf dem Mac: Dort holt die Person die Datei selbst. */
export type Aktualisierungsstand =
  | { art: "ruhe" | "sucht" | "aktuell" | "fehler" | "unterschrift" }
  | { art: "laedt" | "geladen" | "neu"; version: string };

export interface Aktualisierung {
  /** Ob Turned beim Start und einmal am Tag von selbst sucht. */
  an: boolean;
  stand: Aktualisierungsstand;
}

/** Was die Desktop-App der Oberfläche als `window.turnedAktualisierung` gibt. Im Browser fehlt es. */
export interface AktualisierungZugang {
  /** null: Dieses Turned lässt sich nicht so aktualisieren, etwa ohne Installationshelfer. */
  lesen: () => Promise<Aktualisierung | null>;
  setzen: (an: boolean) => Promise<void>;
  suchen: () => Promise<void>;
  /** Windows: beendet Turned, installiert und öffnet es neu. Mac: öffnet den Download im Browser. false: Das ging nicht. */
  ausfuehren: () => Promise<boolean>;
  /** Meldet jede Änderung. Gibt zurück, womit das Melden endet. */
  beobachten: (melden: (neu: Aktualisierung) => void) => () => void;
}
