import { createContext } from "react";

/**
 * Ticket 66: um wie viel die Seiten des Originals die Seiten der Datei übersteigen. Lud die Person nur Seiten 22 bis 37
 * hoch, ist es 21: Lector zählt die Datei ab 1, die Person sieht S. 22. Seiten, Fundstellen und Belege speichert turned
 * mit den Seitenzahlen des Originals, nur Markierungen mit der Seite der Datei.
 */
export const VersatzKontext = createContext(0);
