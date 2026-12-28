import { createContext } from "react";
import type { Seitenlage } from "../shared/seitenbereich";

/**
 * Tickets 66 und 629: welche Seiten des Originals die offene Datei enthält. Lud die Person nur Seiten 22 bis 37 hoch, zählt
 * Lector die Datei ab 1, die Person sieht S. 22. Seiten, Fundstellen und Belege speichert turned mit den Seitenzahlen des
 * Originals, nur Markierungen mit der Seite der Datei.
 */
export const SeitenlageKontext = createContext<Seitenlage>({ ersteSeite: 1 });
