import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { TurnysZeichnung } from "../shared/schemas";
import { bildDerSzene, type Zeichnung } from "./Zeichenflaeche";
import { zeichnungsplan } from "./zeichnungsplan";

/**
 * Ticket 556: Turnys Zeichnung als Szene und PNG, wie der Skizzeneditor sie speichert. Das Modul lädt erst nach
 * "Nachbearbeitbar", Excalidraw ist gross.
 */
export async function alsSkizze(zeichnung: TurnysZeichnung): Promise<NonNullable<Zeichnung>> {
  const umwandeln = () => convertToExcalidrawElements(zeichnungsplan(zeichnung) as Parameters<typeof convertToExcalidrawElements>[0]);
  // Das erste Bild lädt die Schriften. Erst danach misst Excalidraw die Texte mit der richtigen Schrift.
  await bildDerSzene(umwandeln(), {});
  const elemente = umwandeln();
  return { szene: { elements: elemente.map((e) => ({ ...e })), files: {} }, bild: await bildDerSzene(elemente, {}) };
}
