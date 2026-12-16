import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway } from "./gateway";
import { arbeitsschrittAnhaengen, type Arbeitsschritt, type Nachricht, type TurnyEreignis } from "../shared/schemas";

// Turnys Antwort als SSE-Stream (01-architektur.md, "Ein Turn durch die Zwischenschicht"). Jede Route, die Turny im
// Gespräch antworten lässt, geht hier durch. Die Route liefert, was nur sie weiss: den Auftrag, die Gründe für einen
// weiteren Anlauf und was mit der fertigen Antwort zu speichern ist.

/** Turny antwortet auf einen Auftrag. Die Person sieht den sichtbaren Teil, Stück für Stück. */
export interface Anlaeufe {
  /** Der erste Anlauf. Gibt Turnys ganzen Text zurück, mit den Tags, die die Person nicht sieht. */
  anlauf: (auftrag: Auftrag) => Promise<string>;
  /** Ein weiterer Anlauf: Das Ereignis "neu" verwirft im Browser, was bisher kam, dann antwortet Turny von vorn. */
  neuerAnlauf: (auftrag: Auftrag) => Promise<string>;
  /**
   * Turnys Arbeitsschritte aller Anläufe bis jetzt (Ticket 77). Die Route speichert sie mit Turnys Nachricht in der
   * Spalte `arbeitsschritte`, nie im Text: So gehen sie nicht an das Modell.
   */
  arbeitsschritte: () => Arbeitsschritt[];
}

/**
 * Antwortet mit einem Stream. `arbeit` lässt Turny antworten, speichert und gibt die Nachricht zurück, wie die Person
 * sie sieht. Sie geht als "fertig" hinaus, mit Turnys Arbeitsschritten. Jeder Arbeitsschritt geht zudem sofort als
 * "arbeitsschritt" hinaus (Ticket 77). Wirft `arbeit`, endet der Stream mit einem Ereignis statt mit einem Fehler:
 * "pausiert" am Kostenlimit (S11 Nr. 5), "fehler" mit "kein_schluessel" ohne API-Schlüssel (Ticket 70), sonst "fehler",
 * und der Grund steht mit `fehlerText` im Server-Log.
 */
export function turnyAntwort(
  c: Context,
  gateway: Gateway,
  wahl: {
    arbeit: (anlaeufe: Anlaeufe) => Promise<Nachricht>;
    /** Wofür Turny antworten sollte, als Anfang der Zeile im Server-Log. */
    fehlerText: string;
    /** Was die Person vom bisherigen Text sieht. Ohne Angabe alles. */
    sichtbar?: (roh: string) => string;
    /** Läuft nach einem Fehler von `arbeit`, bevor das Ereignis hinausgeht. */
    beiFehler?: () => Promise<unknown>;
    /** Ereignisse, die vor Turnys Antwort hinausgehen, etwa "planmodus" (Ticket 121). */
    vorab?: TurnyEreignis[];
  },
): Response {
  const sichtbar = wahl.sichtbar ?? ((roh: string) => roh);
  return streamSSE(c, async (stream) => {
    const senden = async (ereignis: TurnyEreignis) => {
      if (!stream.aborted) await stream.writeSSE({ event: ereignis.art, data: JSON.stringify(ereignis) });
    };
    for (const ereignis of wahl.vorab ?? []) await senden(ereignis);
    let arbeitsschritte: Arbeitsschritt[] = [];
    const anlauf = (auftrag: Auftrag) => {
      let roh = "";
      let gezeigt = 0;
      return gateway.antworten(
        auftrag,
        async (stueck) => {
          roh += stueck;
          const jetzt = sichtbar(roh);
          if (jetzt.length > gezeigt) await senden({ art: "stueck", text: jetzt.slice(gezeigt) });
          gezeigt = Math.max(gezeigt, jetzt.length);
        },
        async (schritt) => {
          arbeitsschritte = arbeitsschrittAnhaengen(arbeitsschritte, schritt);
          await senden({ art: "arbeitsschritt", schritt });
        },
      );
    };
    try {
      const nachricht = await wahl.arbeit({
        anlauf,
        neuerAnlauf: async (auftrag) => {
          await senden({ art: "neu" });
          return anlauf(auftrag);
        },
        arbeitsschritte: () => arbeitsschritte,
      });
      const mitSchritten = nachricht.rolle === "turny" && arbeitsschritte.length > 0;
      await senden({ art: "fertig", nachricht: mitSchritten ? { ...nachricht, arbeitsschritte } : nachricht });
    } catch (fehler) {
      await wahl.beiFehler?.();
      if (fehler instanceof KostenlimitErreicht) {
        await senden({ art: "pausiert", bis: fehler.bis.toISOString() });
        return;
      }
      if (fehler instanceof KeinSchluessel) {
        console.error(`${wahl.fehlerText}: ${fehler.message}`);
        await senden({ art: "fehler", code: "kein_schluessel" });
        return;
      }
      console.error(`${wahl.fehlerText}:`, fehler);
      await senden({ art: "fehler", code: "turny_fehler" });
    }
  });
}

/** Antwortet mit einem Stream aus einem einzigen Ereignis: Der Code antwortet selbst, ohne Turny. */
export function einEreignis(c: Context, ereignis: TurnyEreignis): Response {
  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: ereignis.art, data: JSON.stringify(ereignis) });
  });
}

/** Der Stream mit "pausiert", falls `fehler` das Kostenlimit meldet. Sonst null. */
export function pausiertAntwort(c: Context, fehler: unknown): Response | null {
  return fehler instanceof KostenlimitErreicht ? einEreignis(c, { art: "pausiert", bis: fehler.bis.toISOString() }) : null;
}
