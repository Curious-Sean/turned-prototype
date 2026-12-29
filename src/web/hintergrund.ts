import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { vorgaengeLaden, vorgangsstandLesen, vorgangVergessen, type Ergebnis } from "./api";
import type { Schluessel } from "../shared/woerterbuch";
import type { z } from "zod";

/**
 * Ticket 650, gewünscht am 29.12.2026 vom Gründer: Karten, Lernziele und Plan dauern. Wer das Fenster schliesst, bricht
 * nichts ab. Öffnet die Person es wieder, sieht sie den laufenden Vorgang oder sein Ergebnis, auch nach dem Neuladen der
 * Seite. Ist das Fenster beim Ende zu, meldet Turned es. `weg` ist der Pfad der Anfrage, derselbe wie in
 * src/server/vorgaenge.ts.
 *
 * Ticket 681, gewünscht am 29.12.2026 vom Gründer: Was ohne offenes Fenster läuft oder fertig ist, zeigt die Kopfleiste
 * (Hintergrundarbeit.tsx). Einen Vorschlag für Lernziele kann die Person abbrechen.
 */

interface Zuschauer {
  angekommen: (e: Ergebnis<unknown>) => void;
}
interface Laufend {
  zuschauer: Zuschauer | null;
  abbruch: AbortController;
}
const laufend = new Map<string, Laufend>();
/** Ergebnisse, die bei geschlossenem Fenster ankamen, für das nächste Öffnen. */
const liegen = new Map<string, Ergebnis<unknown>>();
/** Wie oft ein wieder geöffnetes Fenster nach einem Vorgang fragt, der vor dem Neuladen begann. */
const NACHFRAGE_MS = 1500;

export interface Arbeit {
  weg: string;
  stand: "laeuft" | "fertig" | "fehler";
}
/** Was ohne Fenster zu Ende ging, bis die Person es öffnet oder ausblendet. */
const beendet = new Map<string, "fertig" | "fehler">();
/** Vorgänge von vor dem Neuladen, wie der Server sie nennt. */
const fern = new Map<string, Arbeit["stand"]>();
/** Zu diesen Wegen ist ein Fenster offen, es zeigt den Stand selbst. */
const fenster = new Map<string, number>();
/** Abbrüche, die der Server noch nicht bestätigt hat. Ein neuer Lauf wartet darauf, sonst träfe ihn der Abbruch. */
const abbrueche = new Map<string, Promise<void>>();

let sichtbar: Arbeit[] = [];
const hoerer = new Set<() => void>();
function neuZeigen() {
  const alle = new Map<string, Arbeit["stand"]>([...fern, ...beendet]);
  for (const weg of laufend.keys()) alle.set(weg, "laeuft");
  sichtbar = [...alle].filter(([weg]) => !fenster.has(weg)).map(([weg, stand]) => ({ weg, stand }));
  for (const h of hoerer) h();
}
function fensterAuf(weg: string): () => void {
  fenster.set(weg, (fenster.get(weg) ?? 0) + 1);
  neuZeigen();
  return () => {
    const rest = (fenster.get(weg) ?? 1) - 1;
    if (rest === 0) fenster.delete(weg);
    else fenster.set(weg, rest);
    neuZeigen();
  };
}

/** Alles, was ohne offenes Fenster läuft oder zu Ende ging. */
export function useHintergrundarbeit(): Arbeit[] {
  return useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => {
        hoerer.delete(h);
      };
    },
    () => sichtbar,
  );
}

/** Nur Vorschläge für Lernziele lassen sich abbrechen. Karten und Plan speichert der Server selbst. */
export const istVorschlag = (weg: string) => weg.endsWith("/lernziele/vorschlag");

/** Bricht einen Vorschlag ab, hier und auf dem Server. */
export function vorgangAbbrechen(weg: string): void {
  const l = laufend.get(weg);
  laufend.delete(weg);
  fern.delete(weg);
  const bestaetigt = vorgangVergessen(weg)
    .catch(() => undefined)
    .finally(() => {
      if (abbrueche.get(weg) === bestaetigt) abbrueche.delete(weg);
    });
  abbrueche.set(weg, bestaetigt);
  l?.abbruch.abort();
  neuZeigen();
}

/** Nimmt einen beendeten Vorgang aus der Anzeige. Fertige Vorschläge bleiben für das nächste Öffnen liegen. */
export function arbeitAusblenden({ weg, stand }: Arbeit): void {
  const behalten = istVorschlag(weg) && stand === "fertig";
  if (!behalten) liegen.delete(weg);
  if (fern.delete(weg) && !behalten) void vorgangVergessen(weg);
  beendet.delete(weg);
  neuZeigen();
}

/** Liest nach dem Laden der Seite, was der Server noch tut, und fragt nach, bis alles davon zu Ende ist. */
async function fernVerfolgen(lage: { an: boolean }) {
  for (const { weg, stand } of await vorgaengeLaden()) if (lage.an && !laufend.has(weg)) fern.set(weg, stand);
  while (lage.an) {
    neuZeigen();
    if (![...fern.values()].includes("laeuft")) return;
    await new Promise((weiter) => setTimeout(weiter, NACHFRAGE_MS));
    const neu = new Map((await vorgaengeLaden()).map((v) => [v.weg, v.stand]));
    for (const weg of [...fern.keys()]) {
      const stand = neu.get(weg);
      if (stand) fern.set(weg, stand);
      else fern.delete(weg);
    }
  }
}

type Melder = (text: Schluessel, stoerung: boolean) => void;
let melder: Melder | null = null;
/**
 * `Start` meldet hier, was nach dem Schliessen fertig wird. Gibt das Abmelden zurück. Es vergisst alle Ergebnisse, damit
 * nach einem Kontowechsel im selben Fenster niemand die Vorschläge einer anderen Person sieht.
 */
export function hintergrundMelder(melden: Melder): () => void {
  melder = melden;
  const lage = { an: true };
  void fernVerfolgen(lage);
  return () => {
    lage.an = false;
    melder = null;
    laufend.clear();
    liegen.clear();
    beendet.clear();
    fern.clear();
    neuZeigen();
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
  /** Der zuletzt gestartete Weg und das Abmelden seines Fensters, wenn er erst mit `wegJetzt` feststand. */
  const gestartet = useRef<{ weg: string; zu: () => void } | null>(null);
  /** Nach einem Abbruch zählt keine Nachfrage beim Server mehr. */
  const nachfrage = useRef({ gilt: false });
  useEffect(() => {
    montiert.current = true;
    return () => {
      montiert.current = false;
      gestartet.current?.zu();
      gestartet.current = null;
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
    const zu = fensterAuf(weg);
    beendet.delete(weg);
    // Ohne Nachfrage holt niemand das Ergebnis ab, die Ansicht hat es selbst geladen.
    if (fern.has(weg) && fern.get(weg) !== "laeuft") {
      fern.delete(weg);
      if (!nachfragen) void vorgangVergessen(weg);
    }
    const frage = { gilt: true };
    nachfrage.current = frage;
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
          if (!frage.gilt || stand === "keiner") return;
          if (stand !== "laeuft") {
            fern.delete(weg);
            // Der Server gibt es nur einmal heraus. Ging das Fenster gerade zu, wartet es auf das nächste Öffnen.
            if (lage.offen) zuschauer.angekommen(stand);
            else {
              liegen.set(weg, stand);
              beendet.set(weg, stand.ok ? "fertig" : "fehler");
              neuZeigen();
            }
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
      zu();
      setLaeuft(false);
    };
  }, [weg, schema, nachfragen]);

  const starten = useCallback(
    async (aufruf: (signal: AbortSignal) => Promise<Ergebnis<T>>, danach: ImHintergrund<T>, wegJetzt?: string): Promise<Ergebnis<T> | null> => {
      const ziel = wegJetzt ?? weg;
      if (ziel === null) return aufruf(new AbortController().signal);
      const eigener = ich.current;
      const eintrag: Laufend = { zuschauer: eigener, abbruch: new AbortController() };
      const { signal } = eintrag.abbruch;
      laufend.set(ziel, eintrag);
      fern.delete(ziel);
      beendet.delete(ziel);
      if (wegJetzt !== undefined && montiert.current) {
        gestartet.current?.zu();
        gestartet.current = { weg: wegJetzt, zu: fensterAuf(wegJetzt) };
      }
      neuZeigen();
      setLaeuft(true);
      // Eine Antwort in unerwarteter Form wirft. Sie zählt als Fehler, sonst bliebe das Fenster auf "läuft" stehen.
      const e = await (abbrueche.get(ziel) ?? Promise.resolve())
        .then(() => aufruf(signal))
        .catch((): Ergebnis<T> => ({ ok: false, status: 0, code: null }));
      if (signal.aborted) return null;
      // Weg ist der Eintrag, wenn ein neuerer Lauf ihn ersetzt oder die Person sich abgemeldet hat.
      const gilt = laufend.get(ziel) === eintrag;
      if (gilt) {
        laufend.delete(ziel);
        neuZeigen();
      }
      if (montiert.current && (wegJetzt !== undefined || ich.current === eigener)) {
        setLaeuft(false);
        return e;
      }
      if (eintrag.zuschauer) {
        eintrag.zuschauer.angekommen(e);
        return null;
      }
      if (!gilt) return null;
      // Auch einen Fehler: Wer das Fenster öffnet, liest dort den Grund.
      if (danach.aufheben) liegen.set(ziel, e);
      beendet.set(ziel, e.ok ? "fertig" : "fehler");
      neuZeigen();
      if (e.ok && danach.zuEnde) danach.zuEnde(e.wert);
      else melder?.(e.ok ? danach.fertig : danach.fehler, !e.ok);
      return null;
    },
    [weg],
  );

  /** Bricht den Vorgang dieses Fensters ab. `starten` gibt dann null zurück. */
  const abbrechen = useCallback(() => {
    const ziel = weg ?? gestartet.current?.weg;
    if (ziel === undefined) return;
    nachfrage.current.gilt = false;
    vorgangAbbrechen(ziel);
    setLaeuft(false);
  }, [weg]);

  return { laeuft, starten, abbrechen };
}
