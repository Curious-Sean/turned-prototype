import { useEffect } from "react";
import { aktiveMinuteMelden } from "./api";
import { STILLE_PAUSE_MINUTEN } from "./stille";

/** Eingaben beim Wiederholen: tippen, klicken, scrollen. `scroll` steigt nicht auf, darum hört die Seite in der Capture-Phase mit. */
const EREIGNISSE = ["keydown", "pointerdown", "wheel", "scroll"] as const;

/** So oft prüft die Seite, ob eine neue Minute begonnen hat. Kürzer als eine Minute, damit keine ausfällt. */
const TAKT = 15_000;

/**
 * Lernzeit, Ticket 172 (04-oberflaeche.md, "Heatmap"): Eine Minute zählt, solange eine Session oder das Wiederholen von
 * Karten offen und nicht pausiert ist. Ersetzt die Regel "getippt, geklickt oder gescrollt" aus Ticket 37. Die Seite
 * meldet jede Minute einmal, auch im Hintergrund: Gegen offen vergessene Tabs schützt die Pause bei Stille. Welche
 * Minute zählt, setzt der Server. Jede gemeldete Minute ist eine Lernminute und zählt für die Streak (Ticket 38).
 * `zaehlt`: Session offen, nicht unterbrochen und keine Pomodoro-Pause, oder Wiederholen offen. `nurMitEingabe`: beim
 * Wiederholen. Dort gibt es keine Nachfrage: Nach 12 Minuten ohne Eingabe zählt keine Minute mehr, bis zur nächsten.
 * Ticket 167: `sessionId` ist die offene Session. Wechselt die Person in derselben Minute in eine andere, meldet die
 * Seite die Minute nochmals mit ihr. Ticket 661: ebenso `themaId`, das Thema der Karte beim Wiederholen.
 */
export function useLernzeit(zaehlt: boolean, nurMitEingabe: boolean, sessionId: string | null = null, themaId: string | null = null): void {
  useEffect(() => {
    if (!zaehlt) return;
    let letzteEingabe = Date.now();
    let gemeldet: number | null = null;
    function melden() {
      if (nurMitEingabe && Date.now() - letzteEingabe >= STILLE_PAUSE_MINUTEN * 60_000) return;
      const minute = Math.floor(Date.now() / 60_000);
      if (gemeldet === minute) return;
      gemeldet = minute;
      void aktiveMinuteMelden(true, sessionId, themaId);
    }
    function eingabe() {
      letzteEingabe = Date.now();
      melden();
    }
    melden();
    const takt = window.setInterval(melden, TAKT);
    if (nurMitEingabe) for (const e of EREIGNISSE) document.addEventListener(e, eingabe, { capture: true, passive: true });
    return () => {
      window.clearInterval(takt);
      for (const e of EREIGNISSE) document.removeEventListener(e, eingabe, { capture: true });
    };
  }, [zaehlt, nurMitEingabe, sessionId, themaId]);
}
