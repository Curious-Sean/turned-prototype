// Ticket 609: Kopieren mit Kontrolle. Hält ein anderes Programm die Zwischenablage von Windows offen, schreibt Chromium
// nichts, und `clipboard.writeText` meldet trotzdem Erfolg. Darum liest die App zurück.

const VERSUCHE = 10;
const PAUSE_MS = 100;

interface Ablage {
  writeText: (text: string) => Promise<void>;
  readText: () => Promise<string>;
}

/** Legt `text` in die Zwischenablage und versucht es rund eine Sekunde lang. Sagt, ob er danach wirklich dort liegt. */
export async function textKopieren(ablage: Ablage, text: string): Promise<boolean> {
  for (let versuch = 0; versuch < VERSUCHE; versuch++) {
    if (versuch > 0) await new Promise((weiter) => setTimeout(weiter, PAUSE_MS));
    try {
      await ablage.writeText(text);
      if ((await ablage.readText()) === text) return true;
    } catch (fehler) {
      console.error(fehler);
    }
  }
  return false;
}
