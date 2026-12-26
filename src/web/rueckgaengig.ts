import { useState } from "react";

/** So viele Stände lassen sich zurücknehmen. */
const HOECHSTENS = 50;

/**
 * Die Stände vor den letzten Änderungen, für den Pfeil zurück. Beides nimmt eine Funktion, die speichert und sagt, ob es
 * gelang. Scheitert eine Änderung, zählt sie nicht. Scheitert das Zurücknehmen, bleibt der Stand für einen neuen Versuch.
 */
export function useRueckgaengig<T>() {
  // Jeder Eintrag ist ein eigenes Objekt: So trifft das Entfernen auch bei zwei gleichen Ständen den richtigen.
  const [frueher, setFrueher] = useState<{ stand: T }[]>([]);
  const letzter = frueher.at(-1);
  return {
    aendern: async (vorher: T, speichern: () => Promise<boolean>) => {
      const eintrag = { stand: vorher };
      setFrueher((f) => [...f, eintrag].slice(-HOECHSTENS));
      if (!(await speichern())) setFrueher((f) => f.filter((e) => e !== eintrag));
    },
    /** `undefined`, solange es nichts zurückzunehmen gibt. */
    zurueck:
      letzter &&
      (async (speichern: (stand: T) => Promise<boolean>) => {
        setFrueher((f) => f.filter((e) => e !== letzter));
        if (!(await speichern(letzter.stand))) setFrueher((f) => [...f, letzter]);
      }),
  };
}
