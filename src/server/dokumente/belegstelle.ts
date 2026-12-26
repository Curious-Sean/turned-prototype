import type { BelegAusschnitt } from "../../shared/schemas";
import { ersterSatz, saetze, zitatFinden, type Zeichenbereich } from "../../shared/seitentext";
import { kernwortAnteil } from "../fragepruefung";

/**
 * Die belegte Stelle auf einer Seite (Ticket 130): Steht das Zitat aus der Marke auf der Seite, ist sein Zeichenbereich
 * die Stelle und der Ausschnitt der Satz darum. Sonst der Satz mit dem höchsten Anteil an Kernwörtern der Aussage, wie
 * in der Quellenprüfung, und ohne Treffer der erste Satz der Seite. Dann ist der Satz die Stelle.
 */
export function stelleAufSeite(text: string, zitat: string, aussage: string): BelegAusschnitt {
  const liste = saetze(text);
  const gefunden = zitatFinden(text, zitat);
  if (gefunden) {
    const satz = liste.find((s) => s.bis > gefunden.von) ?? gefunden;
    return { ausschnitt: ersterSatz(text, satz.von), bereich: gefunden };
  }
  let bester: Zeichenbereich = liste[0] ?? { von: 0, bis: 0 };
  let hoechster = 0;
  for (const s of liste) {
    const anteil = kernwortAnteil(aussage, text.slice(s.von, s.bis)) ?? 0;
    if (anteil > hoechster) {
      bester = s;
      hoechster = anteil;
    }
  }
  return { ausschnitt: ersterSatz(text, bester.von), bereich: bester };
}
