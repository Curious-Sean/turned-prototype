import { KostenlimitErreicht, type Verbrauch, type Verbrauchsprotokoll } from "./gateway";
import type { Kostenlimit } from "./gateway/kostenlimit";

// Abrechnung der Dienste ausserhalb des Gateways: Deepgram, Websuche, Cohere, Mistral-OCR und Jev (Ticket 426).
// Hier steht die Regel aus 01-architektur.md, "Eigener Schlüssel", einmal: Über den Schlüssel von turned zählt ein
// Aufruf zum Kostenlimit der Person und steht mit Modus "turned" in `tokenverbrauch`. Über den eigenen Schlüssel der
// Person zahlt sie selbst: kein Limit, Modus "eigenerSchluessel". Das Gateway rechnet die Sprachmodelle selbst ab.

/**
 * Was ein Dienst von einem beantworteten Aufruf meldet. Modus und Zeitpunkt setzt die Abrechnung. Tokens, die der
 * Dienst nicht nennt, bleiben leer.
 */
export type Posten = Pick<Verbrauch, "anbieter" | "modell" | "zweck" | "sessionId" | "kostenDollar"> &
  Partial<Pick<Verbrauch, "eingabeTokens" | "cacheGelesenTokens" | "cacheGeschriebenTokens" | "ausgabeTokens" | "tonSekunden">>;

/** Wer zahlt: `eigen` heisst, der Aufruf läuft über den eigenen Schlüssel der Person. */
export interface Zahler {
  personId: string;
  eigen: boolean;
}

export interface Abrechnung {
  /**
   * Prüft das Limit, ruft den Dienst und hält fest, was er meldet. Wirft `KostenlimitErreicht`, ohne `aufruf` zu
   * rufen, wenn turned zahlt und die Person ihr Limit erreicht hat. Wirft `aufruf`, steht nichts im Verbrauch.
   * `posten` liest aus der Antwort, was abgerechnet wurde, mehrere Posten etwa für mehrere Seiten.
   */
  aufrufen<T>(wer: Zahler, aufruf: () => Promise<T>, posten: (antwort: T) => Posten | Posten[]): Promise<T>;
  /** Nur die Prüfung, für einen Dienst, der danach mehrmals ruft. Wirft `KostenlimitErreicht`. */
  pruefen(wer: Zahler): Promise<void>;
  /** Nur das Festhalten eines beantworteten Aufrufs, nach `pruefen`. */
  festhalten(wer: Zahler, posten: Posten | Posten[]): Promise<void>;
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
  async function pruefen(wer: Zahler): Promise<void> {
    if (wer.eigen || !kostenlimit) return;
    const stand = await kostenlimit.pruefen(wer.personId, jetzt());
    if (stand.erreicht) throw new KostenlimitErreicht(stand.bis);
  }
  async function schreiben(schreibe: Verbrauchsprotokoll, wer: Zahler, posten: Posten | Posten[]): Promise<void> {
    for (const p of Array.isArray(posten) ? posten : [posten]) {
      await schreibe(
        wer.personId,
        {
          eingabeTokens: null,
          cacheGelesenTokens: null,
          cacheGeschriebenTokens: null,
          ausgabeTokens: null,
          ...p,
          modus: wer.eigen ? "eigenerSchluessel" : "turned",
          zeitpunkt: jetzt(),
        },
        null,
      );
    }
  }
  return {
    pruefen,
    festhalten: async (wer, posten) => {
      if (protokoll) await schreiben(protokoll, wer, posten);
    },
    aufrufen: async (wer, aufruf, posten) => {
      await pruefen(wer);
      const antwort = await aufruf();
      if (protokoll) await schreiben(protokoll, wer, posten(antwort));
      return antwort;
    },
  };
}
