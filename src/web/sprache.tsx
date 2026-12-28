import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { spracheSchema, type Sprache } from "../shared/schemas";
import { uebersetzen, type Schluessel } from "../shared/woerterbuch";

const SPEICHER = "turned.sprache";

/** Sprache vor dem Login: zuletzt gewählte, sonst die des Browsers, sonst Deutsch. */
function startSprache(): Sprache {
  const gespeichert = spracheSchema.safeParse(localStorage.getItem(SPEICHER));
  return gespeichert.success ? gespeichert.data : spracheDesBrowsers();
}

export function spracheDesBrowsers(): Sprache {
  return navigator.language.toLowerCase().startsWith("en") ? "en" : "de";
}

interface SpracheWert {
  sprache: Sprache;
  /** Wechselt die Sprache der Oberfläche und merkt sie im Browser. */
  aendern: (sprache: Sprache) => void;
}

const SpracheKontext = createContext<SpracheWert>({ sprache: "de", aendern: () => undefined });

/** Hält die Sprache der Oberfläche. Jede Ansicht darunter liest und ändert sie über `useSprache`. */
export function SpracheAnbieter({ children }: { children: ReactNode }) {
  const [sprache, setSprache] = useState<Sprache>(startSprache);
  const aendern = useCallback((s: Sprache) => {
    localStorage.setItem(SPEICHER, s);
    document.documentElement.lang = s;
    setSprache(s);
  }, []);
  const wert = useMemo(() => ({ sprache, aendern }), [sprache, aendern]);
  return <SpracheKontext.Provider value={wert}>{children}</SpracheKontext.Provider>;
}

export function useSprache(): SpracheWert {
  return useContext(SpracheKontext);
}

/** Gibt eine Funktion zurück, die Schlüssel des Wörterbuchs in Text der aktuellen Sprache übersetzt. */
export function useT(): (schluessel: Schluessel, werte?: Record<string, string>) => string {
  const { sprache } = useSprache();
  return (schluessel, werte) => uebersetzen(sprache, schluessel, werte);
}
