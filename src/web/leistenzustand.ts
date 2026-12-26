import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

/**
 * Ticket 350: Die Seitenleiste entsteht bei jedem Öffnen neu. Was die Person darin auf- und zugeklappt oder gewählt hat,
 * liegt darum hier, ausserhalb von React, und gilt beim nächsten Öffnen wieder. Ein Neuladen der Seite beginnt frisch;
 * nur "Verlauf" merkt sich seinen Zustand seit Ticket 187 im Browser.
 */
const speicher = new Map<string, unknown>();

/** Wie `useState`, aber der Wert überdauert das Schliessen der Seitenleiste. `schluessel` ist pro Stelle eindeutig. */
export function useLeistenzustand<T>(schluessel: string, anfang: T): [T, Dispatch<SetStateAction<T>>] {
  const [wert, setWert] = useState<T>(() => (speicher.has(schluessel) ? (speicher.get(schluessel) as T) : anfang));
  useEffect(() => {
    speicher.set(schluessel, wert);
  }, [schluessel, wert]);
  return [wert, setWert];
}
