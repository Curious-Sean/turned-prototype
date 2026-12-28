import { useEffect, useRef, type RefObject } from "react";

/** So lange hält der Finger still, bis die Zeile sich löst. */
const HALTEN_MS = 400;
/** Bewegt er sich vorher weiter als das, scrollt die Person. */
const WISCHEN_PX = 10;
/** So nahe am Rand scrollt die Liste mit. */
const RAND_PX = 44;
const SCHRITT_PX = 8;

export interface Ablage {
  id: string;
  nach: boolean;
}

/**
 * Ticket 571: Zeilen mit dem Finger verschieben, halten und ziehen. Das Ziehen von HTML gibt es mit dem Finger auf manchen
 * Handys nicht. Die Zeilen sind Elemente mit `data-reihe` in `liste`. Wer vorher wischt, scrollt wie gewohnt.
 */
export function useHalten(
  liste: RefObject<HTMLElement | null>,
  tun: { darf: (id: string) => boolean; zeigen: (ablage: Ablage | null) => void; ablegen: (id: string, ziel: Ablage) => void },
) {
  const neueste = useRef(tun);
  useEffect(() => {
    neueste.current = tun;
  });

  useEffect(() => {
    const el = liste.current;
    if (!el) return;
    let uhr = 0;
    let bild = 0;
    let start = { x: 0, y: 0 };
    let y = 0;
    let beruehrt: HTMLElement | null = null;
    let zug: { zeile: HTMLElement; id: string; ziel: Ablage | null; rolle: Element; rolleStart: number } | null = null;

    const zeilen = () => [...el.querySelectorAll<HTMLElement>("[data-reihe]")];

    function ende() {
      window.clearTimeout(uhr);
      cancelAnimationFrame(bild);
      beruehrt = null;
      if (!zug) return;
      zug.zeile.style.transform = "";
      zug.zeile.classList.remove("gehalten");
      zug = null;
      neueste.current.zeigen(null);
    }

    function nachfuehren() {
      if (!zug) return;
      const { rolle, zeile, id } = zug;
      const feld = rolle.getBoundingClientRect();
      const oben = rolle === document.scrollingElement ? 0 : Math.max(0, feld.top);
      const unten = rolle === document.scrollingElement ? window.innerHeight : Math.min(window.innerHeight, feld.bottom);
      if (y < oben + RAND_PX) rolle.scrollTop -= SCHRITT_PX;
      else if (y > unten - RAND_PX) rolle.scrollTop += SCHRITT_PX;
      zeile.style.transform = `translateY(${String(y - start.y + rolle.scrollTop - zug.rolleStart)}px)`;
      const andere = zeilen().filter((z) => z !== zeile);
      const unterFinger = andere.find((z) => y < z.getBoundingClientRect().bottom) ?? andere.at(-1);
      const r = unterFinger?.getBoundingClientRect();
      const ziel = unterFinger?.dataset["reihe"] && r ? { id: unterFinger.dataset["reihe"], nach: y > r.top + r.height / 2 } : null;
      if (ziel?.id !== zug.ziel?.id || ziel?.nach !== zug.ziel?.nach) {
        zug.ziel = ziel;
        neueste.current.zeigen(ziel && ziel.id !== id ? ziel : null);
      }
      bild = requestAnimationFrame(nachfuehren);
    }

    const anfang = (e: TouchEvent) => {
      ende();
      const f = e.touches[0];
      const ziel = e.target instanceof Element ? e.target : null;
      const zeile = ziel?.closest<HTMLElement>("[data-reihe]");
      const id = zeile?.dataset["reihe"];
      if (e.touches.length !== 1 || !f || !zeile || !id || ziel?.closest("button") || !neueste.current.darf(id)) return;
      beruehrt = zeile;
      start = { x: f.clientX, y: f.clientY };
      y = f.clientY;
      uhr = window.setTimeout(() => {
        const rolle = rollfeld(el);
        zug = { zeile, id, ziel: null, rolle, rolleStart: rolle.scrollTop };
        zeile.classList.add("gehalten");
        nachfuehren();
      }, HALTEN_MS);
    };
    const bewegung = (e: TouchEvent) => {
      const f = e.touches[0];
      if (!f) return;
      if (zug) {
        e.preventDefault();
        y = f.clientY;
      } else if (Math.hypot(f.clientX - start.x, f.clientY - start.y) > WISCHEN_PX) ende();
    };
    const los = (e: TouchEvent) => {
      const fertig = zug;
      // Ohne das folgt auf das Loslassen ein Klick.
      if (fertig) e.preventDefault();
      ende();
      if (fertig?.ziel) neueste.current.ablegen(fertig.id, fertig.ziel);
    };
    // Langes Drücken öffnet sonst das Kontextmenü oder startet das Ziehen des Browsers.
    const sperren = (e: Event) => {
      if (beruehrt) e.preventDefault();
    };

    el.addEventListener("touchstart", anfang, { passive: true });
    // Nicht passiv, von Anfang an: Sonst scrollt der Browser, während die Zeile dem Finger folgt.
    el.addEventListener("touchmove", bewegung, { passive: false });
    el.addEventListener("touchend", los);
    el.addEventListener("touchcancel", ende);
    el.addEventListener("contextmenu", sperren);
    el.addEventListener("dragstart", sperren, { capture: true });
    return () => {
      ende();
      el.removeEventListener("touchstart", anfang);
      el.removeEventListener("touchmove", bewegung);
      el.removeEventListener("touchend", los);
      el.removeEventListener("touchcancel", ende);
      el.removeEventListener("contextmenu", sperren);
      el.removeEventListener("dragstart", sperren, { capture: true });
    };
  }, [liste]);
}

/** Das nächste Element, das scrollt, sonst die Seite. */
function rollfeld(el: Element): Element {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return document.scrollingElement ?? document.documentElement;
}
