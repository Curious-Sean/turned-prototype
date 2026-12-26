import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useT } from "./sprache";
import { Trennlinie } from "./Trennlinie";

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

// Ticket 403: Die Breite liegt ausserhalb der Komponente, weil auch der Eckgriff am Nebenfenster sie ändert.
let aktuell = gespeichert();
const hoerer = new Set<() => void>();
const abonnieren = (f: () => void) => {
  hoerer.add(f);
  return () => hoerer.delete(f);
};

/** Die grösste Breite, bei der das Gespräch lesbar bleibt. Abstand zwischen den Spalten mitgerechnet. */
export function breiteHoechstens(r: HTMLElement | null): number {
  if (!r) return STANDARD;
  const abstand = parseFloat(getComputedStyle(r).columnGap) || 0;
  return Math.max(MIN, Math.floor(r.getBoundingClientRect().width - abstand - GESPRAECH_MIN));
}
export const BREITE_MIN = MIN;
export const BREITE_SCHRITT = SCHRITT;

/** Setzt und speichert die Breite des rechten Bereichs, begrenzt wie der Breitengriff. */
export function breiteSetzen(r: HTMLElement | null, w: number) {
  aktuell = Math.round(Math.max(MIN, Math.min(breiteHoechstens(r), w)));
  localStorage.setItem(SPEICHER, String(aktuell));
  hoerer.forEach((f) => { f(); });
}
export function useSeitenbreite(): number {
  return useSyncExternalStore(abonnieren, () => aktuell);
}

export function Breitengriff() {
  const t = useT();
  const huelle = useRef<HTMLDivElement>(null);
  const breite = useSeitenbreite();

  const raster = () => huelle.current?.parentElement?.parentElement ?? null;

  useLayoutEffect(() => {
    raster()?.style.setProperty("--seitenbreite", `${String(breite)}px`);
  }, [breite]);

  function ziehen(clientX: number) {
    const r = raster();
    if (r) breiteSetzen(r, r.getBoundingClientRect().right - clientX);
  }

  function taste(key: string): boolean {
    // Der Griff steht links vom Bereich: nach links heisst breiter.
    const neu =
      key === "ArrowLeft" ? breite + SCHRITT
      : key === "ArrowRight" ? breite - SCHRITT
      : key === "Home" ? breiteHoechstens(raster())
      : key === "End" ? MIN
      : null;
    if (neu === null) return false;
    breiteSetzen(raster(), neu);
    return true;
  }

  return (
    <div ref={huelle} className="breitengriff">
      <Trennlinie
        name={t("schritt.breite")}
        wert={breite}
        min={MIN}
        ziehen={ziehen}
        taste={taste}
      />
    </div>
  );
}
