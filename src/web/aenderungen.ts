import { useEffect, useRef, useSyncExternalStore } from "react";
import type { InhaltArt } from "../shared/schemas";

// Ticket 667: Wer etwas ändert, meldet, was sich geändert hat. Die Ansichten, die davon abhängen, lesen selbst neu. Wer
// meldet, muss sie nicht kennen. Wovon eine Ansicht abhängt, steht bei der Ansicht.
//
// Gemeldet wird von Hand und nur, was eine andere offene Ansicht zeigt. Aus den Anfragen an den Server liesse es sich
// ableiten, dann würden aber auch das Speichern beim Tippen und jeder Lernschritt Ansichten neu lesen lassen.

/** Was sich ändern kann: eine Art unter "Inhalte", die Themen oder die Ordner. */
export type Gegenstand = InhaltArt | "themen" | "ordner";

export interface Meldestelle {
  melden: (...geaendert: Gegenstand[]) => void;
  abonnieren: (hoerer: () => void) => () => void;
  /** Steigt mit jeder Meldung zu einem dieser Gegenstände. Ohne Angabe zählt jede Meldung. */
  stand: (gegenstaende: readonly Gegenstand[]) => number;
}

export function meldestelleErstellen(): Meldestelle {
  const meldungen: ReadonlySet<Gegenstand>[] = [];
  const hoerer = new Set<() => void>();
  return {
    melden: (...geaendert) => {
      meldungen.push(new Set(geaendert));
      for (const h of [...hoerer]) h();
    },
    abonnieren: (h) => {
      hoerer.add(h);
      return () => {
        hoerer.delete(h);
      };
    },
    stand: (gegenstaende) =>
      gegenstaende.length === 0 ? meldungen.length : meldungen.filter((m) => gegenstaende.some((g) => m.has(g))).length,
  };
}

/** Die Meldestelle der App. */
const app = meldestelleErstellen();
export const aenderungMelden = app.melden;

/** Eine Zahl, die mit jeder Meldung zu diesen Gegenständen steigt, etwa als `key` oder für einen Effekt. */
export function useStand(...gegenstaende: Gegenstand[]): number {
  return useSyncExternalStore(app.abonnieren, () => app.stand(gegenstaende));
}

/** Ruft `tun` bei jeder Meldung zu diesen Gegenständen, nicht beim Öffnen der Ansicht. */
export function useBeiAenderung(gegenstaende: readonly Gegenstand[], tun: () => void): void {
  const stand = useSyncExternalStore(app.abonnieren, () => app.stand(gegenstaende));
  const gesehen = useRef(stand);
  const aktuell = useRef(tun);
  useEffect(() => {
    aktuell.current = tun;
  });
  useEffect(() => {
    if (gesehen.current === stand) return;
    gesehen.current = stand;
    aktuell.current();
  }, [stand]);
}

/** Was eine Seite unter "Inhalte" ausser ihrer eigenen Art zeigt: Einträge tragen Thema und Ordner, viele ihre Session. */
export function abhaengigkeiten(art: InhaltArt): Gegenstand[] {
  const immer: Gegenstand[] = [art, "themen", "ordner", "sessions"];
  // Mit einer eigenen Karte kann ein Lernziel entstehen (Ticket 490).
  if (art === "lernziele") return [...immer, "karten"];
  // Eine Skizze kann auf einer Seite einer Quelle liegen.
  if (art === "skizzen") return [...immer, "quellen"];
  return immer;
}
