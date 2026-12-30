import { KostenlimitErreicht, type Verbrauch, type Verbrauchsprotokoll } from "./gateway";
import type { Kostenlimit } from "./gateway/kostenlimit";

// Abrechnung der Dienste ausserhalb des Gateways: Deepgram, Websuche, Cohere und Mistral-OCR (Ticket 426).
// Hier steht die Regel aus 01-architektur.md, "Eigener Schlüssel", einmal: Jeder Aufruf läuft über den Schlüssel der Person,
// zählt zu ihrem Wochenlimit, wenn sie eines gesetzt hat, und steht mit Modus "eigenerSchluessel" in `tokenverbrauch`.
// Das Gateway rechnet die Sprachmodelle selbst ab.

/**
 * Was ein Dienst von einem beantworteten Aufruf meldet. Modus und Zeitpunkt setzt die Abrechnung. Tokens, die der
 * Dienst nicht nennt, bleiben leer.
 */
export type Posten = Pick<Verbrauch, "anbieter" | "modell" | "zweck" | "sessionId" | "kostenDollar"> &
  Partial<Pick<Verbrauch, "eingabeTokens" | "cacheGelesenTokens" | "cacheGeschriebenTokens" | "ausgabeTokens" | "tonSekunden">>;

export interface Abrechnung {
  /**
   * Prüft das Limit, ruft den Dienst und hält fest, was er meldet. Wirft `KostenlimitErreicht`, ohne `aufruf` zu
   * rufen, wenn die Person ihr Limit erreicht hat. Wirft `aufruf`, steht nichts im Verbrauch.
   * `posten` liest aus der Antwort, was abgerechnet wurde, mehrere Posten etwa für mehrere Seiten.
   */
  aufrufen<T>(personId: string, aufruf: () => Promise<T>, posten: (antwort: T) => Posten | Posten[]): Promise<T>;
  /** Nur die Prüfung, für einen Dienst, der danach mehrmals ruft. Wirft `KostenlimitErreicht`. */
  pruefen(personId: string): Promise<void>;
  /** Nur das Festhalten eines beantworteten Aufrufs, nach `pruefen`. */
  festhalten(personId: string, posten: Posten | Posten[]): Promise<void>;
}

/**
 * Ohne `kostenlimit` prüft sie nichts, ohne `protokoll` hält sie nichts fest und ruft `posten` nicht. `jetzt` bestimmt
 * die Woche des Limits und den Zeitpunkt im Verbrauch.
 */
export function abrechnungErstellen({
  protokoll,
  kostenlimit,
  jetzt = () => new Date(),
}: {
  protokoll?: Verbrauchsprotokoll | undefined;
  kostenlimit?: Kostenlimit | null | undefined;
  jetzt?: (() => Date) | undefined;
}): Abrechnung {
  async function pruefen(personId: string): Promise<void> {
    if (!kostenlimit) return;
    const stand = await kostenlimit.pruefen(personId, jetzt());
    if (stand.erreicht) throw new KostenlimitErreicht(stand.bis);
  }
  async function schreiben(schreibe: Verbrauchsprotokoll, personId: string, posten: Posten | Posten[]): Promise<void> {
    for (const p of Array.isArray(posten) ? posten : [posten]) {
      await schreibe(
        personId,
        {
          eingabeTokens: null,
          cacheGelesenTokens: null,
          cacheGeschriebenTokens: null,
          ausgabeTokens: null,
          ...p,
          modus: "eigenerSchluessel",
          zeitpunkt: jetzt(),
        },
        null,
      );
    }
  }
  return {
    pruefen,
    festhalten: async (personId, posten) => {
      if (protokoll) await schreiben(protokoll, personId, posten);
    },
    aufrufen: async (personId, aufruf, posten) => {
      await pruefen(personId);
      const antwort = await aufruf();
      if (protokoll) await schreiben(protokoll, personId, posten(antwort));
      return antwort;
    },
  };
}
