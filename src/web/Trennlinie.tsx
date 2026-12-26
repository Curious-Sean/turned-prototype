import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/** So lange bleibt die Maus auf der Lücke, bis der Griff erscheint. Beim blossen Darüberfahren soll sich nichts ändern. */
const VERWEILEN_MS = 50;

/**
 * Ticket 485: die ziehbare Linie zwischen zwei Spalten. Aussehen und Ziehen stehen hier, die Breite und ihre Grenzen
 * gehören der Ansicht. Sie legt mit CSS fest, wo die Linie steht (`left`), der Elternteil braucht `position: relative`.
 */
export function Trennlinie({ name, wert, min, ziehen, taste }: {
  name: string;
  wert: number;
  min: number;
  /** Die Maus steht beim Ziehen an dieser Stelle, gemessen vom linken Rand des Fensters. */
  ziehen: (clientX: number) => void;
  /** Meldet `true`, wenn die Taste die Breite geändert hat. */
  taste: (key: string) => boolean;
}) {
  const [zieht, setZieht] = useState(false);
  const [verweilt, setVerweilt] = useState(false);
  const uhr = useRef<number>(undefined);

  useEffect(() => () => {
    window.clearTimeout(uhr.current);
  }, []);

  function betreten() {
    window.clearTimeout(uhr.current);
    uhr.current = window.setTimeout(() => {
      setVerweilt(true);
    }, VERWEILEN_MS);
  }

  function verlassen() {
    window.clearTimeout(uhr.current);
    setVerweilt(false);
  }

  function beginnen(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const ziel = e.currentTarget;
    ziel.setPointerCapture(e.pointerId);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    setZieht(true);
    const bewegen = (ev: globalThis.PointerEvent) => {
      ziehen(ev.clientX);
    };
    const loslassen = () => {
      ziel.removeEventListener("pointermove", bewegen);
      ziel.removeEventListener("pointerup", loslassen);
      ziel.removeEventListener("pointercancel", loslassen);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setZieht(false);
    };
    ziel.addEventListener("pointermove", bewegen);
    ziel.addEventListener("pointerup", loslassen);
    ziel.addEventListener("pointercancel", loslassen);
  }

  return (
    <div
      className={`trennlinie${zieht || verweilt ? " da" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={name}
      aria-valuenow={wert}
      aria-valuemin={min}
      tabIndex={0}
      onPointerEnter={betreten}
      onPointerLeave={verlassen}
      onPointerDown={beginnen}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (taste(e.key)) e.preventDefault();
      }}
    >
      <span />
    </div>
  );
}
