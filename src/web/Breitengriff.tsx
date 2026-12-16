import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useT } from "./sprache";

// Ticket 216: der Griff zwischen Gespräch und rechtem Bereich der Session, wie im Mockup (`startPanelDrag`).
// Er steht im rechten Bereich und setzt dessen Breite als CSS-Variable am Raster `.schritt`, dem Elternteil des Bereichs.
// Grenzen wie im Mockup: rechts mindestens 240 px, für das Gespräch bleiben mindestens 340 px. stil.css hält dieselben
// Grenzen, damit ein schmaleres Fenster die gespeicherte Breite nicht über das Gespräch legt.

const SPEICHER = "turned.session.seitenbreite";
const STANDARD = 400;
const MIN = 240;
const GESPRAECH_MIN = 340;
const SCHRITT = 20;

function gespeichert(): number {
  const wert = Number(localStorage.getItem(SPEICHER));
  return Number.isFinite(wert) && wert >= MIN ? wert : STANDARD;
}

export function Breitengriff() {
  const t = useT();
  const griff = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState(gespeichert);

  const raster = () => griff.current?.parentElement?.parentElement ?? null;
  /** Die grösste Breite, bei der das Gespräch lesbar bleibt. Abstand zwischen den Spalten mitgerechnet. */
  const hoechstens = () => {
    const r = raster();
    if (!r) return STANDARD;
    const abstand = parseFloat(getComputedStyle(r).columnGap) || 0;
    return Math.max(MIN, Math.floor(r.getBoundingClientRect().width - abstand - GESPRAECH_MIN));
  };
  const begrenzt = (w: number) => Math.round(Math.max(MIN, Math.min(hoechstens(), w)));

  useLayoutEffect(() => {
    raster()?.style.setProperty("--seitenbreite", `${String(breite)}px`);
  }, [breite]);

  function setzen(w: number) {
    const neu = begrenzt(w);
    setBreite(neu);
    localStorage.setItem(SPEICHER, String(neu));
  }

  function ziehen(e: PointerEvent<HTMLDivElement>) {
    const r = raster();
    if (!r) return;
    e.preventDefault();
    const rechts = r.getBoundingClientRect().right;
    const ziel = e.currentTarget;
    ziel.setPointerCapture(e.pointerId);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const bewegen = (ev: globalThis.PointerEvent) => {
      setzen(rechts - ev.clientX);
    };
    const loslassen = () => {
      ziel.removeEventListener("pointermove", bewegen);
      ziel.removeEventListener("pointerup", loslassen);
      ziel.removeEventListener("pointercancel", loslassen);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    ziel.addEventListener("pointermove", bewegen);
    ziel.addEventListener("pointerup", loslassen);
    ziel.addEventListener("pointercancel", loslassen);
  }

  function taste(e: KeyboardEvent<HTMLDivElement>) {
    // Der Griff steht links vom Bereich: nach links heisst breiter.
    const neu =
      e.key === "ArrowLeft" ? breite + SCHRITT
      : e.key === "ArrowRight" ? breite - SCHRITT
      : e.key === "Home" ? hoechstens()
      : e.key === "End" ? MIN
      : null;
    if (neu === null) return;
    e.preventDefault();
    setzen(neu);
  }

  return (
    <div
      ref={griff}
      className="breitengriff"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("schritt.breite")}
      aria-valuenow={breite}
      aria-valuemin={MIN}
      title={t("schritt.breite_ziehen")}
      tabIndex={0}
      onPointerDown={ziehen}
      onKeyDown={taste}
    >
      <span />
    </div>
  );
}
