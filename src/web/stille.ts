import { useEffect, useRef, useState } from "react";
import { LUECKE_MAX } from "./pomodorouhr";

/**
 * Ticket 172: Nachfrage bei Stille (04-oberflaeche.md, "Heatmap"). Schreibt die Person so viele Minuten nichts, fragt Turny
 * nach. Die Frist hängt am Prompt-Cache von Anthropic (5 Minuten), andere Anbieter haben andere Fristen, ungeprüft.
 */
export const NACHFRAGE_NACH_MINUTEN = 4;
/** Nach so vielen Nachfragen ohne Reaktion pausiert die Session, eine Frist nach der letzten. */
export const NACHFRAGEN_BIS_PAUSE = 3;
/** Ohne Nachfrage pausiert die Session still nach so vielen Minuten ohne Eingabe, auch beim Wiederholen. */
export const STILLE_PAUSE_MINUTEN = NACHFRAGE_NACH_MINUTEN * NACHFRAGEN_BIS_PAUSE;

const MINUTE = 60_000;

/** Was als Nächstes kommt und wann, in Millisekunden wie `Date.now()`. */
export interface Stillschritt {
  art: "nachfrage" | "pause";
  um: number;
}

/**
 * `seit`: der letzte Anstoss in Millisekunden, etwa die letzte Nachricht, auch eine Nachfrage. `nachfragen`: so viele
 * Nachfragen ohne Reaktion stehen schon. `nachfrageAn`: Die Einstellung ist an, und es gibt eine offene Frage.
 */
export function naechsterStillschritt(lage: { seit: number; nachfragen: number; nachfrageAn: boolean }): Stillschritt {
  if (!lage.nachfrageAn) return { art: "pause", um: lage.seit + STILLE_PAUSE_MINUTEN * MINUTE };
  return {
    art: lage.nachfragen < NACHFRAGEN_BIS_PAUSE ? "nachfrage" : "pause",
    um: lage.seit + NACHFRAGE_NACH_MINUTEN * MINUTE,
  };
}

/**
 * Nachfrage und automatische Pause in einer Session. Die Uhr der Stille beginnt neu beim Öffnen, beim Tippen im
 * Antwortfeld und immer, wenn die Session wieder `bereit` ist, also nach jeder Antwort von Turny, nach einer
 * Pomodoro-Pause und nach "Fortsetzen". Als Reaktion auf eine Nachfrage zählen Tippen und jede Antwort von Turny, die
 * die Person anstösst. Entschieden in Ticket 172: Pause 4 Minuten nach der dritten Nachfrage; Tippen setzt die Uhr
 * zurück, weil wer schreibt bei der Sache ist; ohne offene Frage pausiert die Session still.
 * `bereit`: Die Session läuft, keine Pomodoro-Pause, Turny antwortet nicht. `nachfrageAn`: Die Einstellung ist an, und
 * es gibt eine offene Frage.
 */
export function useNachfrageBeiStille(lage: {
  bereit: boolean;
  turnyAntwortet: boolean;
  nachfrageAn: boolean;
  eingabe: string;
  nachfragen: () => Promise<void>;
  pausieren: () => void;
}): () => void {
  const [anstoss, setAnstoss] = useState(() => Date.now());
  /** Nachfragen ohne Reaktion, auch fehlgeschlagene. So pausiert die Session auch, wenn das Modell nicht antwortet. */
  const zahl = useRef(0);
  const nachfragend = useRef(false);
  const tun = useRef({ nachfragen: lage.nachfragen, pausieren: lage.pausieren });
  tun.current = { nachfragen: lage.nachfragen, pausieren: lage.pausieren };

  useEffect(() => {
    zahl.current = 0;
    setAnstoss(Date.now());
  }, [lage.eingabe]);
  useEffect(() => {
    if (lage.turnyAntwortet && !nachfragend.current) zahl.current = 0;
  }, [lage.turnyAntwortet]);
  useEffect(() => {
    if (lage.bereit) setAnstoss(Date.now());
  }, [lage.bereit]);

  useEffect(() => {
    if (!lage.bereit) return;
    const schritt = naechsterStillschritt({ seit: anstoss, nachfragen: zahl.current, nachfrageAn: lage.nachfrageAn });
    let letzter = Date.now();
    const uhr = window.setInterval(() => {
      const jetzt = Date.now();
      // Ticket 703, entschieden am 30.12.2026 vom Gründer: Hat der Computer geschlafen, ist die Session danach pausiert.
      const geschlafen = jetzt - letzter > LUECKE_MAX * 1000;
      letzter = jetzt;
      if (!geschlafen && jetzt < schritt.um) return;
      window.clearInterval(uhr);
      if (geschlafen || schritt.art === "pause") {
        zahl.current = 0;
        tun.current.pausieren();
        return;
      }
      zahl.current += 1;
      nachfragend.current = true;
      void tun.current.nachfragen().finally(() => {
        nachfragend.current = false;
        setAnstoss(Date.now());
      });
    }, 1000);
    return () => {
      window.clearInterval(uhr);
    };
  }, [lage.bereit, lage.nachfrageAn, anstoss]);

  // Ticket 710: "Ja, ich bin noch dran" zählt wie Tippen.
  return () => {
    zahl.current = 0;
    setAnstoss(Date.now());
  };
}
