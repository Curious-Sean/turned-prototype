import { zeilenTeilen } from "./zeilenumbruch";

// Teilt Text und Transkripte in Seiten wie Word beim Drucken auf A4, siehe 02-datenmodell.md, "Dokumente in einer
// Session". Die Seiten hängen nur vom Text ab, nie von Bildschirm oder Fensterbreite.

/**
 * Fassung der Regeln, nach denen `seitenAufteilen` teilt. Jede Änderung, die andere Seiten ergibt, erhöht sie um eins:
 * Dann teilt turned die Seiten früher eingelesener Texte und Transkripte beim nächsten Start neu (Ticket 62).
 * 1 war der Schnitt nach genau 80 Zeichen (Ticket 59), 2 der Umbruch zwischen Wörtern (Ticket 62), 3 eine Seite je
 * PowerPoint-Folie (Ticket 732).
 */
export const SEITENREGELN = 3;

/** Zeilen pro Seite auf dem festen A4-Blatt. Startwert ohne Evidenz wie `ZEICHEN_PRO_ZEILE` in shared/zeilenumbruch.ts. */
export const ZEILEN_PRO_SEITE = 45;

/**
 * Ein Block des Texts: eine Leerzeile, eine Überschrift oder ein Absatz. `zeilen`: wo jede Zeile auf dem Blatt im Text
 * beginnt. Eine lange Zeile der Datei bricht wie im Editor zwischen Wörtern um, siehe `zeilenTeilen`, und belegt so
 * mehrere Zeilen auf dem Blatt.
 */
interface Block {
  art: "leer" | "ueberschrift" | "absatz";
  zeilen: number[];
}

/**
 * Blöcke aus dem Text. Ein Absatz sind Zeilen ohne Leerzeile dazwischen. Eine Überschrift ist immer ein eigener Block,
 * auch wenn der Absatz direkt unter ihr steht. `istUeberschrift` bekommt die Stelle, an der die Zeile beginnt.
 */
function bloecke(text: string, istUeberschrift: (stelle: number, zeile: string) => boolean): Block[] {
  const liste: Block[] = [];
  let absatz: Block | null = null;
  let stelle = 0;
  for (const zeile of text.split("\n")) {
    let anfang = stelle;
    const zeilen = zeilenTeilen(zeile).map((teil) => {
      const z = anfang;
      anfang += teil.length;
      return z;
    });
    if (!zeile.trim()) {
      absatz = null;
      liste.push({ art: "leer", zeilen: [stelle] });
    } else if (istUeberschrift(stelle, zeile)) {
      absatz = null;
      liste.push({ art: "ueberschrift", zeilen });
    } else if (absatz) {
      absatz.zeilen.push(...zeilen);
    } else {
      absatz = { art: "absatz", zeilen };
      liste.push(absatz);
    }
    stelle += zeile.length + 1;
  }
  return liste;
}

/** Wie viele Zeilen eines Absatzes mindestens zusammen auf einer Seite stehen: eine allein steht nie am Rand. */
const MINDESTENS = 2;

/**
 * Zeilen, die nach einer Überschrift auf derselben Seite stehen müssen: die nächsten Überschriften, Leerzeilen davor und
 * der folgende Absatz, ganz, wenn er auf eine Seite passt, sonst seine ersten zwei Zeilen.
 */
function mitNaechstem(liste: Block[], ab: number): number {
  let zeilen = 0;
  for (let i = ab; i < liste.length; i++) {
    const b = liste[i];
    if (!b) break;
    if (b.art !== "absatz") {
      zeilen += b.zeilen.length;
      continue;
    }
    return zeilen + (b.zeilen.length <= ZEILEN_PRO_SEITE ? b.zeilen.length : MINDESTENS);
  }
  return zeilen;
}

/**
 * Wo jede Seite im Text beginnt, die erste bei 0. Regeln wie in Word: Ein Absatz, der auf eine Seite passt, wird nie
 * geteilt. Ein längerer bricht so um, dass keine seiner Zeilen allein am Anfang oder Ende einer Seite steht. Eine
 * Überschrift bleibt beim folgenden Absatz. Eine Seite beginnt nie mit Leerzeilen.
 */
export function seitenAufteilen(text: string, istUeberschrift: (stelle: number, zeile: string) => boolean = () => false): number[] {
  const liste = bloecke(text, istUeberschrift);
  const anfaenge = [0];
  /** Belegte Zeilen der aktuellen Seite. */
  let belegt = 0;
  /** Nach einem Umbruch: Die neue Seite hat noch keine Zeile, ihr Anfang steht noch nicht fest. */
  let leer = false;
  const umbrechen = () => {
    belegt = 0;
    leer = true;
  };
  /** Setzt eine Zeile auf die Seite. Die erste Zeile einer neuen Seite legt deren Anfang fest. */
  const setzen = (stelle: number) => {
    if (leer) {
      anfaenge.push(stelle);
      leer = false;
    }
    belegt++;
  };
  // Die erste Seite beginnt bei 0, auch wenn der Text mit Leerzeilen anfängt.
  let erste = true;
  liste.forEach((b, i) => {
    const frei = ZEILEN_PRO_SEITE - belegt;
    if (b.art === "leer") {
      if (belegt === 0 && !erste) return;
      if (frei < 1) {
        umbrechen();
        return;
      }
      belegt++;
      return;
    }
    erste = false;
    const n = b.zeilen.length;
    if (b.art === "ueberschrift") {
      const noetig = n + mitNaechstem(liste, i + 1);
      if (belegt > 0 && noetig > frei) umbrechen();
      for (const z of b.zeilen) {
        if (belegt >= ZEILEN_PRO_SEITE) umbrechen();
        setzen(z);
      }
      return;
    }
    if (n <= ZEILEN_PRO_SEITE) {
      if (n > frei) umbrechen();
      for (const z of b.zeilen) setzen(z);
      return;
    }
    // Länger als eine Seite: Mindestens zwei Zeilen am Ende der Seite, sonst beginnt der Absatz auf der nächsten.
    if (frei < MINDESTENS) umbrechen();
    let rest = n;
    for (const z of b.zeilen) {
      const platz = ZEILEN_PRO_SEITE - belegt;
      // Bliebe nach dieser Seite genau eine Zeile übrig, geht schon die vorletzte auf die nächste Seite.
      if (platz === 0 || (platz === 1 && rest === MINDESTENS && belegt > 0)) umbrechen();
      setzen(z);
      rest--;
    }
  });
  return anfaenge;
}
