import type { TurnyEreignis } from "../shared/schemas";

/** Die Arten einer Antwort: halb richtig oder "Weiss nicht". */
export type Antwortart = "h" | "w";

/** Die Sicherheit bei der Aufnahme. "Weiss nicht" hat wie in der App keine. */
export const SICHERHEIT: Record<Antwortart, 50 | null> = { h: 50, w: null };

/**
 * Ticket 527: welche Antworten nach dem bisherigen Weg möglich sind. Turny erklärt und berichtigt schon nach der zweiten
 * Antwort, wenn die erste "Weiss nicht" war. Nach Vorkenntnissen stellt der Ablauf zuerst zwei Probefragen.
 */
export const WEGE: Record<string, readonly Antwortart[]> = { "": ["w"], w: ["h", "w"] };

/** Die vorbereitete, halb richtige Antwort nach bisherigem Weg. */
export type Antworten = Record<string, string>;

/** Antworten des Servers auf lesende Anfragen, nach Adresse. */
export type Stand = Record<string, unknown>;

export interface Aufnahme {
  /** Wann aufgenommen. Das Schaufenster verschiebt alle Zeiten von hier auf heute. */
  zeit: string;
  /**
   * "leer", "thema", "s" (Session gestartet), "sw", "swh" und "sww". Der Abschluss hängt je Schritt ein "!" an: letzte
   * Frage, übersprungen, Nacherzählung übersprungen, Reibungsfrage übersprungen.
   */
  staende: Record<string, Stand>;
  /** Antworten auf schreibende Anfragen, als JSON oder als Turnys Stream. */
  schritte: Record<string, { json: unknown } | { ereignisse: TurnyEreignis[] }>;
}

/** Die Aufnahme, wie sie im Repo liegt: Jede Antwort steht einmal in `werte`, die Stände nennen ihre Stelle. */
export interface GepackteAufnahme {
  zeit: string;
  werte: unknown[];
  staende: Record<string, Record<string, number>>;
  schritte: Aufnahme["schritte"];
}

export function packen(aufnahme: Aufnahme): GepackteAufnahme {
  const stellen = new Map<string, number>();
  const werte: unknown[] = [];
  const stelle = (wert: unknown): number => {
    const text = JSON.stringify(wert);
    let n = stellen.get(text);
    if (n === undefined) {
      n = werte.push(wert) - 1;
      stellen.set(text, n);
    }
    return n;
  };
  const staende = Object.fromEntries(
    Object.entries(aufnahme.staende).map(([name, stand]) => [name, Object.fromEntries(Object.entries(stand).map(([pfad, wert]) => [pfad, stelle(wert)]))]),
  );
  return { zeit: aufnahme.zeit, werte, staende, schritte: aufnahme.schritte };
}

export function auspacken(gepackt: GepackteAufnahme): Aufnahme {
  const staende = Object.fromEntries(
    Object.entries(gepackt.staende).map(([name, stand]) => [name, Object.fromEntries(Object.entries(stand).map(([pfad, n]) => [pfad, gepackt.werte[n]]))]),
  );
  return { zeit: gepackt.zeit, staende, schritte: gepackt.schritte };
}
