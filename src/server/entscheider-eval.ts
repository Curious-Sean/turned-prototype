// Eval des Entscheiders, Ticket 20. Siehe 06-offene-punkte.md, "Einstellen des Entscheiders", und 01-architektur.md,
// "Entscheider", Einstellen: Die Sammlung echter Eingaben mit vermerkter Klasse läuft nach jeder Änderung einer
// Beschreibung oder Schwelle erneut. Diese Datei zählt nur, das Skript `scripts/eval-entscheider.ts` ruft die Modelle.

/** Eine Entscheidung an einem Fall: die vermerkte Klasse, Jevs Wahl und die des Lehrmodells. null: Aufruf gescheitert. */
export interface Messpunkt {
  erwartet: string;
  jev: { wahl: string; wahrscheinlichkeit: number } | null;
  lehrmodell: string | null;
}

export interface Auswertung {
  faelle: number;
  jevRichtig: number;
  lehrmodellRichtig: number;
  /**
   * Je Schwelle: wie oft Jev über ihr liegt und entscheidet, wie oft er dann richtig liegt, und wie oft der Entscheider
   * als Ganzes richtig liegt, also Jev über der Schwelle und sonst das Lehrmodell.
   */
  schwellen: { schwelle: number; jevEntscheidet: number; jevRichtigDarueber: number; zusammenRichtig: number }[];
}

export function auswerten(punkte: Messpunkt[], schwellen: number[]): Auswertung {
  const jevRichtig = (p: Messpunkt) => p.jev?.wahl === p.erwartet;
  const lehrmodellRichtig = (p: Messpunkt) => p.lehrmodell === p.erwartet;
  const anzahl = (bedingung: (p: Messpunkt) => boolean) => punkte.filter(bedingung).length;
  return {
    faelle: punkte.length,
    jevRichtig: anzahl(jevRichtig),
    lehrmodellRichtig: anzahl(lehrmodellRichtig),
    schwellen: schwellen.map((schwelle) => {
      const darueber = (p: Messpunkt) => p.jev !== null && p.jev.wahrscheinlichkeit >= schwelle;
      return {
        schwelle,
        jevEntscheidet: anzahl(darueber),
        jevRichtigDarueber: anzahl((p) => darueber(p) && jevRichtig(p)),
        zusammenRichtig: anzahl((p) => (darueber(p) ? jevRichtig(p) : lehrmodellRichtig(p))),
      };
    }),
  };
}

/** Wie streng ein Urteil pro Punkt ist. "Nicht gefragt" ist wie "fehlt" kein Treffer und kein Fehler. */
const STRENGE: Record<string, number> = { vorhanden: 0, fehlt: 1, nicht_gefragt: 1, falsch: 2 };

/**
 * Vergleich der Urteile pro Bewertungspunkt, Ticket 91: wie oft das Lehrmodell milder urteilt als Jev und umgekehrt,
 * über alle Wahrscheinlichkeiten, und wie oft Jev über `schwelle` "falsch" sagt. Dann braucht die Bewertung den kurzen
 * Aufruf des Lehrmodells für Aussage und Ursache, denn Jev schreibt keinen Text. Fälle mit einem Ausfall zählen nicht.
 */
export function urteileVergleichen(punkte: Messpunkt[], schwelle: number): { lehrmodellMilder: number; jevMilder: number; kurzeAufrufe: number } {
  let lehrmodellMilder = 0;
  let jevMilder = 0;
  let kurzeAufrufe = 0;
  for (const p of punkte) {
    if (!p.jev || p.lehrmodell === null) continue;
    const jev = STRENGE[p.jev.wahl] ?? 0;
    const lehrmodell = STRENGE[p.lehrmodell] ?? 0;
    if (lehrmodell < jev) lehrmodellMilder += 1;
    if (jev < lehrmodell) jevMilder += 1;
    if (p.jev.wahl === "falsch" && p.jev.wahrscheinlichkeit >= schwelle) kurzeAufrufe += 1;
  }
  return { lehrmodellMilder, jevMilder, kurzeAufrufe };
}

/**
 * Wie viele Antworten bei "Jev zuerst" den Aufruf "Bewertung" an das Lehrmodell bräuchten (ADR 0002, Ergänzung vom
 * 15.12.2026): jede, bei der Jev einen Punkt oder die Begründung unter `schwelle` lässt oder ausfällt. Pro Antwort
 * Jevs Wahrscheinlichkeiten für alle Punkte und die Begründung, null bei Ausfall.
 */
export function bewertungsaufrufe(antworten: (number | null)[][], schwelle: number): number {
  return antworten.filter((a) => a.some((w) => w === null || w < schwelle)).length;
}
