import type { DiagrammEingabe } from "./schemas";
import type { Schluessel } from "./woerterbuch";

type Uebersetzer = (schluessel: Schluessel, werte?: Record<string, string>) => string;

/** Worüber das Diagramm ist: die Eingabe, sonst der laufende Schritt, beim Überblicksdiagramm die ganze Session (Ticket 556, 602). */
export function diagrammWorueber(t: Uebersetzer, eingabe: DiagrammEingabe, schritt: string): string {
  return eingabe.worueber || (eingabe.art === "ueberblick" ? t("diagramm.ganze_session") : schritt);
}

/** Die Bitte aus "Visualisieren als …", wie sie im Gespräch steht, etwa "Visualisiere als Ablauf: Der Kreislauf". */
export function diagrammBitte(t: Uebersetzer, eingabe: DiagrammEingabe, schritt: string): string {
  const worueber = diagrammWorueber(t, eingabe, schritt);
  if (eingabe.art === "automatisch") return t("diagramm.bitte_automatisch", { worueber });
  if (eingabe.art === "eigene") return t("diagramm.bitte", { art: eingabe.form, worueber });
  return t("diagramm.bitte", { art: t(`diagramm.art.${eingabe.art}`), worueber });
}
