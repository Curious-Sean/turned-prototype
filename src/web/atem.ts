// Ticket 474: die Zeit der Atemübung. Eine Runde hat vier Stücke: einatmen, halten, ausatmen, halten.

export const STUECKE = ["ein", "voll", "aus", "leer"] as const;
export type Stueck = (typeof STUECKE)[number];
/** Sekunden je Stück. 0 lässt ein Halten weg. */
export type Atemwerte = Record<Stueck, number>;

export const ATEM_START: Atemwerte = { ein: 4, voll: 2, aus: 8, leer: 2 };
export const ATEM_GRENZEN: Record<Stueck, { min: number; max: number }> = {
  ein: { min: 2, max: 10 },
  voll: { min: 0, max: 10 },
  aus: { min: 2, max: 20 },
  leer: { min: 0, max: 10 },
};

export interface Atemlage {
  stueck: Stueck;
  /** Wie weit das Stück ist, 0 bis 1. */
  anteil: number;
  /** Wie voll die Lunge ist, 0 bis 1. So hoch steht der Pegel. */
  pegel: number;
  /** Volle Sekunden bis zum nächsten Stück, für die Anzeige aufgerundet. */
  rest: number;
}

/** Sanfter Anfang und sanftes Ende, wie ein Atemzug. */
export const weich = (a: number): number => (1 - Math.cos(Math.PI * a)) / 2;

/** Wo die Übung nach `sekunden` steht. Nach dem letzten Stück beginnt die Runde von vorn. */
export function atemlage(sekunden: number, werte: Atemwerte): Atemlage {
  let t = sekunden % STUECKE.reduce((summe, s) => summe + werte[s], 0);
  for (const stueck of STUECKE) {
    const dauer = werte[stueck];
    if (t < dauer) {
      const anteil = t / dauer;
      const pegel = { ein: weich(anteil), voll: 1, aus: 1 - weich(anteil), leer: 0 }[stueck];
      return { stueck, anteil, pegel, rest: Math.ceil(dauer - t) };
    }
    t -= dauer;
  }
  return { stueck: "ein", anteil: 0, pegel: 0, rest: werte.ein };
}

/** Ein Schritt am Zähler. Das Ausatmen bleibt doppelt so lang wie das Einatmen, bis die Person es selbst verstellt. */
export function atemStellen(werte: Atemwerte, stueck: Stueck, schritt: number, ausSelbst: boolean): Atemwerte {
  const { min, max } = ATEM_GRENZEN[stueck];
  const neu = { ...werte, [stueck]: Math.min(max, Math.max(min, werte[stueck] + schritt)) };
  return stueck === "ein" && !ausSelbst ? { ...neu, aus: neu.ein * 2 } : neu;
}
