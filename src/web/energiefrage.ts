import { useSyncExternalStore } from "react";

// Ticket 140: Die Zwischenfrage weiss, wann Turny auf die Energiefrage wartet, Turnys Fenster im Pomodoro stellt sie.
// Beide liegen weit auseinander, darum dieser kleine gemeinsame Stand statt Props durch alle Ebenen.

let fragt = false;
const hoerer = new Set<() => void>();

/** true: Turny schreibt, und die Energiefrage soll in seinem Fenster stehen. false: Turnys Antwort ist da. */
export function energiefrageStellen(an: boolean) {
  if (fragt === an) return;
  fragt = an;
  for (const h of hoerer) h();
}

function abonnieren(h: () => void) {
  hoerer.add(h);
  return () => {
    hoerer.delete(h);
  };
}

/** Ob gerade die Energiefrage gestellt ist. */
export function useEnergiefrage(): boolean {
  return useSyncExternalStore(abonnieren, () => fragt);
}
