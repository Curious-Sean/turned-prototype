/**
 * Ticket 470, entschieden am 24.12.2026 vom Gründer: ein kleiner, angenehmer Ton, wenn eine Pause im Pomodoro beginnt
 * oder endet. Der Browser erzeugt ihn selbst, ohne Tondatei.
 */

/** Tonhöhen in Hertz: abwärts in die Pause (E5, C5), aufwärts zurück ins Lernen (C5, E5). */
const TOENE = { pause: [659.25, 523.25], lernen: [523.25, 659.25] } as const;
const LAUTSTAERKE = 0.12;
const ABSTAND = 0.22;
const DAUER = 0.9;

let kontext: AudioContext | null = null;

/** Browser geben Ton erst nach einer Eingabe der Person frei. Darum entsteht der Kontext beim ersten Klick oder Tastendruck. */
export function signaltonFreigeben(): () => void {
  const frei = () => {
    weg();
    kontext ??= new AudioContext();
  };
  const weg = () => {
    document.removeEventListener("pointerup", frei);
    document.removeEventListener("keydown", frei);
  };
  document.addEventListener("pointerup", frei);
  document.addEventListener("keydown", frei);
  return weg;
}

/** Spielt zwei weiche Sinustöne. Lässt der Browser keinen Ton zu, bleibt es still, Turnys Meldung steht trotzdem da. */
export async function signaltonSpielen(art: keyof typeof TOENE): Promise<void> {
  try {
    kontext ??= new AudioContext();
    const k = kontext;
    await k.resume();
    TOENE[art].forEach((hertz, i) => {
      const beginn = k.currentTime + 0.02 + i * ABSTAND;
      const ton = k.createOscillator();
      const pegel = k.createGain();
      ton.frequency.value = hertz;
      pegel.gain.setValueAtTime(0.0001, beginn);
      pegel.gain.exponentialRampToValueAtTime(LAUTSTAERKE, beginn + 0.03);
      pegel.gain.exponentialRampToValueAtTime(0.0001, beginn + DAUER);
      ton.connect(pegel).connect(k.destination);
      ton.start(beginn);
      ton.stop(beginn + DAUER);
    });
  } catch {
    // Kein Tongerät oder gesperrt.
  }
}
