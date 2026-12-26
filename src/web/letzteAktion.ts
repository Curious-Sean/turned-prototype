/**
 * Ticket 316: die letzte Aktion der Person für eine Meldung zu einem Fehler, entschieden am 21.12.2026 vom Gründer. Der
 * zuletzt geklickte Knopf mit seiner Beschriftung und die letzte Anfrage an den Server mit Methode und Pfad, ohne Inhalt.
 */
let knopf: string | null = null;
let anfrage: string | null = null;

/** Merkt sich den Knopf eines Klicks. Einmal beim Start der Oberfläche aufgerufen. */
export function knoepfeBeobachten(): void {
  document.addEventListener(
    "click",
    (ereignis) => {
      const ziel = ereignis.target instanceof Element ? ereignis.target.closest("button, a, [role=menuitem]") : null;
      if (!ziel) return;
      const name = (ziel.getAttribute("aria-label") ?? ziel.textContent).replace(/\s+/g, " ").trim().slice(0, 80);
      if (name !== "") knopf = name;
    },
    true,
  );
}

/** Merkt sich eine Anfrage an den Server. Die Anfrage-Parameter fallen weg, sie können Suchwörter enthalten. */
export function anfrageMerken(methode: string, pfad: string): void {
  anfrage = `${methode} ${pfad.split("?")[0] ?? pfad}`;
}

/** Die letzte Aktion als eine Zeile, etwa "Knopf "Plan erstellen", Anfrage POST /api/sessions/…/plan". */
export function letzteAktion(): string | undefined {
  const teile = [knopf && `Knopf "${knopf}"`, anfrage && `Anfrage ${anfrage}`].filter((x): x is string => !!x);
  return teile.length > 0 ? teile.join(", ") : undefined;
}
