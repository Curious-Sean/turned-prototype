// Wie eine Zeile der Datei auf dem festen A4-Blatt umbricht, siehe 02-datenmodell.md, "Dokumente in einer Session".
// Server und Textansicht teilen diese Regel, darum bricht die Ansicht an denselben Stellen um wie die Seitenzählung.

/** Zeichen pro Zeile auf dem festen A4-Blatt. Startwert ohne Evidenz, etwa A4 mit 11 Punkt Schrift (Ticket 59). */
export const ZEICHEN_PRO_ZEILE = 80;

/**
 * Teilt eine Zeile der Datei in die Zeilen auf dem Blatt, wie ein Editor umbricht (Ticket 62): zwischen Wörtern, nur
 * ein Wort über `ZEICHEN_PRO_ZEILE` Zeichen wird geteilt. Leerraum am Umbruch bleibt am Ende der Zeile davor und zählt
 * nicht zur Breite, die nächste Zeile beginnt mit dem Wort. Die Teile ergeben zusammen wieder die Zeile.
 */
export function zeilenTeilen(zeile: string): string[] {
  const teile: string[] = [];
  let anfang = 0;
  while (zeile.length - anfang > ZEICHEN_PRO_ZEILE) {
    const grenze = anfang + ZEICHEN_PRO_ZEILE;
    // Das Wort an der Grenze: Ist die Stelle dahinter Leerraum, passt die Zeile bis zur Grenze ganz.
    let ende = grenze;
    while (ende > anfang && !/\s/.test(zeile[ende] ?? "")) ende--;
    // Kein Leerraum in der Zeile, oder nur Einzug davor: ein Wort über die ganze Breite, es wird geteilt.
    if (ende === anfang || !zeile.slice(anfang, ende).trim()) ende = grenze;
    // Leerraum am Umbruch hängt an der Zeile davor.
    while (ende < zeile.length && /\s/.test(zeile[ende] ?? "")) ende++;
    if (ende >= zeile.length) break;
    teile.push(zeile.slice(anfang, ende));
    anfang = ende;
  }
  teile.push(zeile.slice(anfang));
  return teile;
}
