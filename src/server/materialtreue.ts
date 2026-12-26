import { antwortZerlegen, MODELLWISSEN_MARKE } from "../shared/antwort";
import type { Materialtreue } from "../shared/schemas";

// Materialtreue, Ticket 22. Siehe 03-lernablauf.md, "Materialtreue": Bei "strikt" bringt Turny Modellwissen nur auf
// ausdrückliche Nachfrage der Person ein. Ob die Person ausdrücklich fragte, sieht der Code nicht. Er sieht nur, was
// Turny selbst mit [Modellwissen] kennzeichnet, und fordert die Antwort dann einmal neu an. Turny behält die Aussage im
// zweiten Anlauf, wenn die Person danach gefragt hat. Bei "normal" und "flexibel" prüft der Code nichts.

/** Die Aussagen, die Turny bei "strikt" als Modellwissen gekennzeichnet hat. Leer bei den anderen Stufen. */
function modellwissenBeiStrikt(text: string, materialtreue: Materialtreue): string[] {
  if (materialtreue !== "strikt") return [];
  const zerlegt = antwortZerlegen(text);
  return [...zerlegt.abschnitte, ...(zerlegt.hinweis?.abschnitte ?? [])].filter((a) => a.modellwissen).map((a) => a.text);
}

/** Die Zeile "Prüfung:" für den zweiten Anlauf, mit jeder gekennzeichneten Aussage. Leer, wenn es keine gibt. */
export function modellwissenPruefung(text: string, materialtreue: Materialtreue): string[] {
  const aussagen = modellwissenBeiStrikt(text, materialtreue);
  if (aussagen.length === 0) return [];
  const zeilen = [
    `Prüfung: Die Materialtreue ist strikt, und deine letzte Antwort enthielt Aussagen mit der Marke ${MODELLWISSEN_MARKE}:`,
    ...aussagen.map((a) => `- ${a}`),
    `Belege jede davon mit der Marke einer Stelle im Material, die sie trägt, oder lass sie weg. Hat die Person im Verlauf ausdrücklich nach Wissen über ihr Material hinaus gefragt, behalte die Aussagen mit der Marke ${MODELLWISSEN_MARKE}.`,
  ];
  return [zeilen.join("\n")];
}
