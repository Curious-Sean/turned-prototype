import { useEffect, useRef } from "react";

/**
 * Was mit Escape geschieht. Gibt es `false` zurück, hatte es nichts zu tun, und der Eintrag darunter ist dran. Alles
 * andere verbraucht die Taste.
 */
type Nehmen = () => unknown;

/** Alles, was gerade auf Escape wartet, das zuletzt Geöffnete am Ende. */
const stapel: Nehmen[] = [];

/** Menüs des Editors. BlockNote schliesst sie mit Escape selbst, sagt es aber niemandem. */
const EDITORMENUES = ".bn-suggestion-menu, .bn-menu-dropdown, .bn-popover-content";

function taste(e: KeyboardEvent) {
  // Ein Eingabefeld, das Escape selbst braucht, hält das Ereignis an oder ruft `preventDefault`.
  if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(EDITORMENUES)) return;
  if (escapeVerteilen()) e.preventDefault();
}

/** Fragt den Stapel von oben, bis ein Eintrag Escape verbraucht. Falsch, wenn keiner es brauchte. */
export function escapeVerteilen(): boolean {
  return [...stapel].reverse().some((nehmen) => nehmen() !== false);
}

/**
 * Meldet an, was mit Escape geschehen soll, solange etwas offen ist oder läuft. Nur der oberste Eintrag bekommt die Taste.
 * `zuunterst`: unter allem, was offen ist, etwa der Abbruch von Turnys Antwort. Gibt das Abmelden zurück.
 */
export function escapeAnmelden(nehmen: Nehmen, zuunterst = false): () => void {
  if (stapel.length === 0 && typeof document !== "undefined") document.addEventListener("keydown", taste);
  // Eine eigene Funktion je Anmeldung, damit das Abmelden genau diese trifft.
  const eintrag = () => nehmen();
  if (zuunterst) stapel.unshift(eintrag);
  else stapel.push(eintrag);
  return () => {
    const stelle = stapel.indexOf(eintrag);
    if (stelle >= 0) stapel.splice(stelle, 1);
    if (stapel.length === 0 && typeof document !== "undefined") document.removeEventListener("keydown", taste);
  };
}

/** `escapeAnmelden` für eine Ansicht, solange `offen` gilt. */
export function useEscape(offen: boolean, nehmen: Nehmen, zuunterst = false): void {
  const aktuell = useRef(nehmen);
  aktuell.current = nehmen;
  useEffect(() => (offen ? escapeAnmelden(() => aktuell.current(), zuunterst) : undefined), [offen, zuunterst]);
}

/** Ein kleines Menü oder eine Liste: Escape und ein Klick ausserhalb von `rahmen` schliessen es. */
export function useSchliessenDaneben(offen: boolean, rahmen: () => Element | null | undefined, schliessen: () => void): void {
  useEscape(offen, schliessen);
  const aktuell = useRef({ rahmen, schliessen });
  aktuell.current = { rahmen, schliessen };
  useEffect(() => {
    if (!offen) return;
    const klick = (e: MouseEvent) => {
      const el = aktuell.current.rahmen();
      if (el && e.target instanceof Node && !el.contains(e.target)) aktuell.current.schliessen();
    };
    document.addEventListener("mousedown", klick);
    return () => {
      document.removeEventListener("mousedown", klick);
    };
  }, [offen]);
}
