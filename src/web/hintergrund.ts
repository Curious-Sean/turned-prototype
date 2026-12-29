import { useCallback, useEffect, useRef, useState } from "react";
import { vorgangsstandLesen, type Ergebnis } from "./api";
import type { Schluessel } from "../shared/woerterbuch";
import type { z } from "zod";

/**
 * Ticket 650, gewünscht am 29.12.2026 vom Gründer: Karten, Lernziele und Plan dauern. Wer das Fenster schliesst, bricht
 * nichts ab. Öffnet die Person es wieder, sieht sie den laufenden Vorgang oder sein Ergebnis, auch nach dem Neuladen der
 * Seite. Ist das Fenster beim Ende zu, meldet Turned es. `weg` ist der Pfad der Anfrage, derselbe wie in
 * src/server/vorgaenge.ts.
 */

interface Zuschauer {
  angekommen: (e: Ergebnis<unknown>) => void;
}
interface Laufend {
  zuschauer: Zuschauer | null;
}
const laufend = new Map<string, Laufend>();
/** Ergebnisse, die bei geschlossenem Fenster ankamen, für das nächste Öffnen. */
const liegen = new Map<string, Ergebnis<unknown>>();
/** Wie oft ein wieder geöffnetes Fenster nach einem Vorgang fragt, der vor dem Neuladen begann. */
const NACHFRAGE_MS = 1500;

type Melder = (text: Schluessel, stoerung: boolean) => void;
let melder: Melder | null = null;
/**
 * `Start` meldet hier, was nach dem Schliessen fertig wird. Gibt das Abmelden zurück. Es vergisst alle Ergebnisse, damit
 * nach einem Kontowechsel im selben Fenster niemand die Vorschläge einer anderen Person sieht.
 */
export function hintergrundMelder(melden: Melder): () => void {
  melder = melden;
  return () => {
    melder = null;
    laufend.clear();
    liegen.clear();
  };
}

/** Was nach dem Schliessen geschieht. */
export interface ImHintergrund<T> {
  /** Bei Erfolg statt der Meldung `fertig`. Ein Fehler meldet immer `fehler`. */
  zuEnde?: (wert: T) => void;
  fertig: Schluessel;
  fehler: Schluessel;
  /** Das Ergebnis erscheint beim nächsten Öffnen. */
  aufheben: boolean;
}

/**
 * `wegJetzt` bei `starten` nennt den Weg, wenn er beim Zeichnen noch nicht feststand, etwa zu einem eben angelegten Thema.
 * `angekommen` bekommt ein Ergebnis, das ein früheres, geschlossenes Fenster angestossen hat. `starten` gibt das Ergebnis
 * zurück, solange das Fenster offen ist, sonst null. Ohne `nachfragen` fragt das Öffnen den Server nicht nach dem Stand.
 */
export function useImHintergrund<T>(weg: string | null, schema: z.ZodType<T>, angekommen: (e: Ergebnis<T>) => void, nachfragen = true) {
  const [laeuft, setLaeuft] = useState(false);
  const zuletzt = useRef(angekommen);
  useEffect(() => {
    zuletzt.current = angekommen;
  });
  const ich = useRef<Zuschauer | null>(null);
  const montiert = useRef(true);
  useEffect(() => {
    montiert.current = true;
    return () => {
      montiert.current = false;
    };
  }, []);

  useEffect(() => {
    if (weg === null) return;
    const lage = { offen: true };
    const zuschauer: Zuschauer = {
      angekommen: (e) => {
        if (!lage.offen) return;
        setLaeuft(false);
        zuletzt.current(e as Ergebnis<T>);
      },
    };
    ich.current = zuschauer;
    const l = laufend.get(weg);
    const abgelegt = liegen.get(weg);
    if (l) {
      l.zuschauer = zuschauer;
      setLaeuft(true);
    } else if (abgelegt) {
      liegen.delete(weg);
      zuschauer.angekommen(abgelegt);
    } else if (nachfragen) {
      void (async () => {
        for (;;) {
          const stand = await vorgangsstandLesen(weg, schema);
          if (stand === "keiner") return;
          if (stand !== "laeuft") {
            // Der Server gibt es nur einmal heraus. Ging das Fenster gerade zu, wartet es auf das nächste Öffnen.
            if (lage.offen) zuschauer.angekommen(stand);
            else liegen.set(weg, stand);
            return;
          }
          if (!lage.offen) return;
          setLaeuft(true);
          await new Promise((weiter) => setTimeout(weiter, NACHFRAGE_MS));
        }
      })();
    }
    return () => {
      lage.offen = false;
      ich.current = null;
      const jetzt = laufend.get(weg);
      if (jetzt?.zuschauer === zuschauer) jetzt.zuschauer = null;
      setLaeuft(false);
    };
  }, [weg, schema, nachfragen]);

  const starten = useCallback(
    async (aufruf: () => Promise<Ergebnis<T>>, danach: ImHintergrund<T>, wegJetzt?: string): Promise<Ergebnis<T> | null> => {
      const ziel = wegJetzt ?? weg;
      if (ziel === null) return aufruf();
      const eigener = ich.current;
      const eintrag: Laufend = { zuschauer: eigener };
      laufend.set(ziel, eintrag);
      setLaeuft(true);
      // Eine Antwort in unerwarteter Form wirft. Sie zählt als Fehler, sonst bliebe das Fenster auf "läuft" stehen.
      const e = await aufruf().catch((): Ergebnis<T> => ({ ok: false, status: 0, code: null }));
      // Weg ist der Eintrag, wenn ein neuerer Lauf ihn ersetzt oder die Person sich abgemeldet hat.
      const gilt = laufend.get(ziel) === eintrag;
      if (gilt) laufend.delete(ziel);
      if (montiert.current && (wegJetzt !== undefined || ich.current === eigener)) {
        setLaeuft(false);
        return e;
      }
      if (eintrag.zuschauer) {
        eintrag.zuschauer.angekommen(e);
        return null;
      }
      if (!gilt) return null;
      if (danach.aufheben && e.ok) liegen.set(ziel, e);
      if (e.ok && danach.zuEnde) danach.zuEnde(e.wert);
      else melder?.(e.ok ? danach.fertig : danach.fehler, !e.ok);
      return null;
    },
    [weg],
  );

  return { laeuft, starten };
}
