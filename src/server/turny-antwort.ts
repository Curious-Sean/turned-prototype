import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { Abgebrochen, BilderAbgelehnt, KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway } from "./gateway";
import { fehlerMelden } from "./fehlergrund";
import { arbeitsschrittAnhaengen, type Arbeitsschritt, type Nachricht, type TurnyEreignis } from "../shared/schemas";

// Turnys Antwort als SSE-Stream (01-architektur.md, "Ein Turn durch die Zwischenschicht"). Jede Route, die Turny im
// Gespräch antworten lässt, geht hier durch. Die Route liefert, was nur sie weiss: den Auftrag, die Gründe für einen
// weiteren Anlauf und was mit der fertigen Antwort zu speichern ist.

/** Was eine Route an Turnys Antwort geprüft hat. */
export interface Befund {
  /** Die Zeilen, mit denen Turny neu antworten soll, je Grund eine. Leer: Die Antwort gilt. */
  neu: string[];
}

/** Ticket 602: Turny lieferte auch im zweiten Anlauf kein lesbares Diagramm. Gespeichert wird nichts. */
export class DiagrammUnbrauchbar extends Error {
  constructor() {
    super("Kein lesbares SVG nach zwei Anläufen");
  }
}

/** Turny antwortet auf einen Auftrag. Die Person sieht den sichtbaren Teil, Stück für Stück. */
export interface Anlaeufe {
  /** Der erste Anlauf. Gibt Turnys ganzen Text zurück, mit den Tags, die die Person nicht sieht. */
  anlauf: (auftrag: Auftrag) => Promise<string>;
  /**
   * Turny antwortet, und `pruefen` liest die Antwort. Nennt der Befund Gründe, antwortet Turny genau einmal neu, mit den
   * Gründen am Ende von <sitzung>: Das Ereignis "neu" verwirft im Browser, was bisher kam. Die zweite Antwort gilt auch
   * mit Mängeln. Der Befund gehört zu der Antwort, die gilt. `bisher` prüft eine Antwort, die Turny schon gab.
   */
  gepruefterAnlauf: <B extends Befund>(
    auftrag: Auftrag,
    pruefen: (antwort: string) => B | Promise<B>,
    bisher?: string,
  ) => Promise<{ antwort: string; befund: B; anlaeufe: number }>;
  /**
   * Turnys Arbeitsschritte aller Anläufe bis jetzt (Ticket 77). Die Route speichert sie mit Turnys Nachricht in der
   * Spalte `arbeitsschritte`, nie im Text: So gehen sie nicht an das Modell.
   */
  arbeitsschritte: () => Arbeitsschritt[];
  /**
   * Ticket 379: Das Signal der Person, die abbricht. Wer neben `anlauf` selbst das Modell ruft, etwa für eine Bewertung,
   * gibt es dem Auftrag mit. `abgebrochen()` prüft es, bevor eine Route etwas festhält, was der Abbruch verhindern soll.
   */
  abbruch: AbortSignal;
}

/** Ticket 557: ein Ereignis des Codes oder eine weitere Antwort von Turny im selben Stream. */
export type Folge = { ereignis: TurnyEreignis } | { antwort: Turnyteil };

/** Eine Antwort von Turny mit dem, was vor ihr hinausgeht und was bei einem Abbruch bleibt. */
export type Turnyteil = Pick<Parameters<typeof turnyAntwort>[2], "arbeit" | "fehlerText" | "sichtbar" | "beiAbbruch" | "vorab" | "beiFehler" | "bilderLoesen">;

/**
 * Antwortet mit einem Stream. `arbeit` lässt Turny antworten, speichert und gibt die Nachricht zurück, wie die Person
 * sie sieht. Sie geht als "fertig" hinaus, mit Turnys Arbeitsschritten. Jeder Arbeitsschritt geht zudem sofort als
 * "arbeitsschritt" hinaus (Ticket 77). Wirft `arbeit`, endet der Stream mit einem Ereignis statt mit einem Fehler:
 * "pausiert" am Kostenlimit (S11 Nr. 5), "fehler" mit "kein_schluessel" ohne API-Schlüssel (Ticket 70), "fehler" mit
 * "bilder_abgelehnt", wenn der Anbieter die Bilder ablehnt (Ticket 278), mit "diagramm_unbrauchbar" ohne lesbares Diagramm (Ticket 602), sonst "fehler",
 * und der Grund steht mit `fehlerText` im Server-Log.
 */
export function turnyAntwort(
  c: Context,
  gateway: Gateway,
  wahl: {
    /** Ticket 557: Was im selben Stream auf diese Antwort folgt, der Reihe nach. null: nichts. Endet ein Teil mit einem Fehler, folgt nichts mehr. */
    danach?: (() => Promise<Folge | null>)[];
    arbeit: (anlaeufe: Anlaeufe) => Promise<Nachricht>;
    /** Wofür Turny antworten sollte, als Anfang der Zeile im Server-Log. */
    fehlerText: string;
    /** Was die Person vom bisherigen Text sieht. Ohne Angabe alles. */
    sichtbar?: (roh: string) => string;
    /** Läuft nach einem Fehler von `arbeit`, bevor das Ereignis hinausgeht. */
    beiFehler?: () => Promise<unknown>;
    /**
     * Ticket 278: Läuft, wenn der Anbieter die Bilder ablehnt. Löst die Bilder von der Nachricht, mit der sie kamen:
     * Sonst gingen sie mit jedem weiteren Turn wieder mit, und Turny könnte nie mehr antworten.
     */
    bilderLoesen?: () => Promise<unknown>;
    /** Ereignisse, die vor Turnys Antwort hinausgehen, etwa "planwunsch" (Ticket 554). */
    vorab?: TurnyEreignis[];
    /**
     * Ticket 379: Läuft, wenn die Person abbricht und Turny schon Text geschrieben hat, mit diesem Text, wie ihn die
     * Person sieht, und ungekürzt mit den Tags (`roh`). Die Route hält fest, was stehen bleiben soll. Ohne Angabe bleibt nichts.
     */
    beiAbbruch?: (teil: { sichtbar: string; roh: string }) => Promise<unknown>;
  },
): Response {
  let teil: Turnyteil = wahl;
  const sichtbar = (roh: string) => teil.sichtbar?.(roh) ?? roh;
  return streamSSE(c, async (stream) => {
    // Ticket 379: Die Person bricht ab, wenn sie die Verbindung schliesst. Das Signal erreicht den Aufruf beim Anbieter.
    const abbruch = new AbortController();
    stream.onAbort(() => {
      abbruch.abort();
    });
    const senden = async (ereignis: TurnyEreignis) => {
      if (!stream.aborted) await stream.writeSSE({ event: ereignis.art, data: JSON.stringify(ereignis) });
    };
    let arbeitsschritte: Arbeitsschritt[] = [];
    const anlauf = async (auftrag: Auftrag) => {
      let roh = "";
      let gezeigt = 0;
      const text = await gateway.antworten(
        { ...auftrag, abbruch: abbruch.signal },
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
      if (abbruch.signal.aborted) throw new Abgebrochen(roh.length > text.length ? roh : text);
      return text;
    };
    const antworten = async () => {
      for (const ereignis of teil.vorab ?? []) await senden(ereignis);
      arbeitsschritte = [];
      const nachricht = await teil.arbeit({
        anlauf,
        gepruefterAnlauf: async (auftrag, pruefen, bisher) => {
          const erste = bisher ?? (await anlauf(auftrag));
          const befund = await pruefen(erste);
          if (befund.neu.length === 0) return { antwort: erste, befund, anlaeufe: 1 };
          const sitzung = [auftrag.wechselnd?.sitzung ?? "", ...befund.neu].join("\n");
          await senden({ art: "neu" });
          const zweite = await anlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
          return { antwort: zweite, befund: await pruefen(zweite), anlaeufe: 2 };
        },
        arbeitsschritte: () => arbeitsschritte,
        abbruch: abbruch.signal,
      });
      const mitSchritten = nachricht.rolle === "turny" && arbeitsschritte.length > 0;
      await senden({ art: "fertig", nachricht: mitSchritten ? { ...nachricht, arbeitsschritte } : nachricht });
    };
    try {
      await antworten();
      for (const folgt of wahl.danach ?? []) {
        if (abbruch.signal.aborted) return;
        const folge = await folgt();
        if (!folge) continue;
        if ("ereignis" in folge) await senden(folge.ereignis);
        else {
          teil = folge.antwort;
          await antworten();
        }
      }
    } catch (fehler) {
      if (fehler instanceof Abgebrochen || abbruch.signal.aborted) {
        const roh = fehler instanceof Abgebrochen ? fehler.text : "";
        if (roh.trim() !== "") await teil.beiAbbruch?.({ sichtbar: sichtbar(roh), roh });
        return;
      }
      await teil.beiFehler?.();
      if (fehler instanceof KostenlimitErreicht) {
        await senden({ art: "pausiert", bis: fehler.bis.toISOString() });
        return;
      }
      // Ticket 333: Jeder Fehler geht mit Grund an die Oberfläche, mit ID ins Protokoll.
      const grund = fehlerMelden(teil.fehlerText, fehler);
      if (fehler instanceof KeinSchluessel) {
        await senden({ art: "fehler", code: "kein_schluessel", grund });
        return;
      }
      if (fehler instanceof BilderAbgelehnt) {
        await teil.bilderLoesen?.();
        await senden({ art: "fehler", code: "bilder_abgelehnt", grund });
        return;
      }
      await senden({ art: "fehler", code: fehler instanceof DiagrammUnbrauchbar ? "diagramm_unbrauchbar" : "turny_fehler", grund });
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
