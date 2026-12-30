import type { Ergebnis, HinweisKategorie, Urteil } from "../shared/schemas";

// Hinweise und Free-Recall-Schleife, Ticket 17. Siehe 03-lernablauf.md, "Ablauf pro Schritt", Nr. 4, und "Hinweise".
// Was fehlte oder falsch war, fragt eine Schleife mit Hinweisen ab, bis alle Bewertungspunkte sitzen oder der zweite
// Ausgang greift. Pro Turn gibt Turny einen Hinweis, wählt seine Kategorie und nennt sie (Ticket 88). Der Code zählt ihn,
// verlangt bei einer falschen Aussage einen Widerspruch und ersetzt eine fehlende Kategorie aus einer festen Reihenfolge.

/** Ein Glied der Kette aus Lernzielfrage und Schleifen: eine bewertete Antwort. */
export interface Glied {
  ergebnis: Ergebnis;
  /** Die Punkte der Frage mit ihrem Urteil. Derselbe Wortlaut ist in der ganzen Kette derselbe Punkt. */
  punkte: { wortlaut: string; urteil: Urteil | null }[];
  /** Die Kategorien der Hinweise, die die Person zu dieser Frage vor ihrer Antwort bekam. */
  hinweise: HinweisKategorie[];
  /** Die Frage fragte nach einem ihrer Punkte nicht (Ticket 89, "Frage zu eng"). */
  zuEng?: boolean;
  /**
   * Ein gespeichertes Urteil von Jev aus der Zeit vor Ticket 693, ob diese Schleifenantwort Fortschritt brachte. Sonst
   * leitet der Code den Fortschritt aus den Urteilen pro Punkt ab.
   */
  fortschritt?: boolean;
  /**
   * false: Die Antwort war kein eigener Versuch, etwa "weiss nicht" oder die Bitte um die Lösung (Ticket 121). Sie zählt
   * nicht als Turn ohne Fortschritt und setzt die Zählung auch nicht zurück. Fehlt es, gilt die Antwort als Versuch.
   */
  eigenerVersuch?: boolean;
}

export type Weiter =
  | { art: "fertig" }
  /** `widerspruch`: Die Antwort enthielt eine falsche Aussage, der Hinweis ist ein Widerspruch. `ersatz`: die Kategorie
   * aus der festen Reihenfolge für einen Hinweis, dessen Kategorie Turny nicht nennt. */
  | { art: "schleife"; widerspruch: boolean; ersatz: HinweisKategorie }
  /** Zwei Turns mit Hinweisen hintereinander brachten keinen Fortschritt. */
  | { art: "zweiter_ausgang" }
  /** Die Frage war zu eng: Turny sagt es und stellt sie neu, ohne Hinweis. Der Punkt ist keine Lücke. */
  | { art: "zu_eng" };

/** So viele Turns mit Hinweisen hintereinander ohne Fortschritt führen zum zweiten Ausgang. */
const TURNS_OHNE_FORTSCHRITT = 2;

/** Die feste Reihenfolge für eine Lücke. Spiegeln nur, wenn schon etwas richtig war. */
const BEI_LUECKE: readonly HinweisKategorie[] = ["spiegeln", "eingrenzen", "anker", "vergleich"];

/**
 * Fortschritt heisst: Ein Bewertungspunkt, der vorher fehlte oder falsch war, ist jetzt vorhanden. Vor der ersten
 * Antwort war jeder Punkt offen. Ein gespeichertes Urteil von Jev gilt weiter.
 */
function fortschritt(vorher: Map<string, Urteil | null>, g: Glied): boolean {
  if (g.fortschritt !== undefined) return g.fortschritt;
  return g.punkte.some((p) => p.urteil === "vorhanden" && vorher.get(p.wortlaut) !== "vorhanden");
}

/** Was nach der letzten bewerteten Antwort der Kette kommt. */
export function weiterNachBewertung(kette: Glied[]): Weiter {
  const letzte = kette.at(-1);
  if (letzte?.zuEng) return { art: "zu_eng" };
  if (!letzte || letzte.ergebnis === "richtig") return { art: "fertig" };
  const stand = new Map<string, Urteil | null>();
  let ohneFortschritt = 0;
  for (const g of kette) {
    if (fortschritt(stand, g)) ohneFortschritt = 0;
    else if (g.hinweise.length > 0 && g.eigenerVersuch !== false) ohneFortschritt += 1;
    for (const p of g.punkte) stand.set(p.wortlaut, p.urteil);
  }
  if (ohneFortschritt >= TURNS_OHNE_FORTSCHRITT) return { art: "zweiter_ausgang" };
  const widerspruch = letzte.punkte.some((p) => p.urteil === "falsch");
  const spiegelbar = kette.some((g) => g.punkte.some((p) => p.urteil === "vorhanden"));
  const gegeben = new Set(kette.flatMap((g) => g.hinweise));
  const luecke = BEI_LUECKE.filter((k) => k !== "spiegeln" || spiegelbar);
  const reihe = [...luecke.filter((k) => !gegeben.has(k)), ...luecke.filter((k) => gegeben.has(k))];
  const ersatz = widerspruch ? "widerspruch" : (reihe[0] ?? "eingrenzen");
  return { art: "schleife", widerspruch, ersatz };
}

/** Ein Schritt des Plans, wie Turny ihn schreibt. `voraussetzungen` zählt ab 1 und nennt nur frühere Schritte. */
export interface Planschritt {
  lernziele: string[];
  voraussetzungen: number[];
}

/**
 * Ordnet den Plan so, dass Schritte mit einem Lernziel aus `markiert` zuerst kommen, untereinander in Turnys
 * Reihenfolge (03-lernablauf.md, "Ablauf einer Session", Nr. 1). Jeder bringt seine Voraussetzungen mit, auch die
 * mittelbaren, direkt vor sich. Der Rest folgt in Turnys Reihenfolge. Die Voraussetzungen zählen danach neu.
 */
export function fehlvorstellungZuerst<S extends Planschritt>(plan: S[], markiert: ReadonlySet<string>): S[] {
  const reihe: number[] = [];
  const setzen = (i: number) => {
    if (reihe.includes(i)) return;
    for (const v of plan[i]?.voraussetzungen ?? []) setzen(v - 1);
    reihe.push(i);
  };
  plan.forEach((s, i) => {
    if (s.lernziele.some((l) => markiert.has(l))) setzen(i);
  });
  plan.forEach((_, i) => {
    setzen(i);
  });
  return reihe.map((alt) => {
    const s = plan[alt] as S;
    const voraussetzungen = s.voraussetzungen.map((v) => reihe.indexOf(v - 1) + 1).sort((a, b) => a - b);
    return { ...s, voraussetzungen };
  });
}
