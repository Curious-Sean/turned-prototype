import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "./sprache";
import { Trennlinie } from "./Trennlinie";

// Ticket 486: die Griffe der Übersicht. Sie stehen im Raster `.start-spalten` und setzen dort die Breiten als
// CSS-Variablen. Grenzen und Standardwerte stehen auch in stil.css, dort passt sich die Übersicht einem schmaleren
// Fenster an, ohne den gespeicherten Wert zu ändern.

/** Eine Breite, die im Browser gespeichert bleibt. `null` heisst Standardbreite. */
function useBreite(speicher: string, min: number, max: number) {
  const [wert, setWert] = useState<number | null>(() => {
    const gelesen = Number(localStorage.getItem(speicher) ?? NaN);
    return gelesen >= min && gelesen <= max ? gelesen : null;
  });
  function setzen(neu: number | null) {
    if (neu === null) localStorage.removeItem(speicher);
    else localStorage.setItem(speicher, String(neu));
    setWert(neu);
  }
  return [wert, setzen] as const;
}

function variable(ort: HTMLElement | null | undefined, name: string, wert: string | null) {
  if (wert === null) ort?.style.removeProperty(name);
  else ort?.style.setProperty(name, wert);
}

const LINKS_MIN = 45;
const LINKS_MAX = 75;
const LINKS_STANDARD = 200 / 3;
const LINKS_SCHRITT = 2;

/** Zwischen linker und rechter Spalte. Der Wert ist der Anteil der linken Spalte in Prozent. */
export function Spaltengriff() {
  const t = useT();
  const huelle = useRef<HTMLDivElement>(null);
  const [gewaehlt, setGewaehlt] = useBreite("turned.uebersicht.links", LINKS_MIN, LINKS_MAX);
  const anteil = gewaehlt ?? LINKS_STANDARD;

  useLayoutEffect(() => {
    variable(huelle.current?.parentElement, "--anteil-links", gewaehlt === null ? null : String(gewaehlt / 100));
  }, [gewaehlt]);

  function setzen(prozent: number) {
    setGewaehlt(Math.round(Math.max(LINKS_MIN, Math.min(LINKS_MAX, prozent)) * 100) / 100);
  }

  function ziehen(clientX: number) {
    const raster = huelle.current?.parentElement;
    if (!raster) return;
    const { left, width } = raster.getBoundingClientRect();
    const abstand = parseFloat(getComputedStyle(raster).columnGap) || 0;
    setzen(((clientX - left - abstand / 2) / (width - abstand)) * 100);
  }

  function taste(key: string): boolean {
    const neu =
      key === "ArrowLeft" ? anteil - LINKS_SCHRITT
      : key === "ArrowRight" ? anteil + LINKS_SCHRITT
      : key === "Home" ? LINKS_MIN
      : key === "End" ? LINKS_MAX
      : null;
    if (neu === null) return false;
    setzen(neu);
    return true;
  }

  return (
    <div ref={huelle} className="spaltengriff" onDoubleClick={() => { setGewaehlt(null); }}>
      <Trennlinie name={t("start.breite_spalten")} wert={Math.round(anteil)} min={LINKS_MIN} ziehen={ziehen} taste={taste} />
    </div>
  );
}

const BREITE_MIN = 900;
const BREITE_STANDARD = 1240;
const BREITE_SCHRITT = 20;
/** Die Mitte des Griffs liegt so weit rechts neben den Kästen, siehe `.randgriff`. */
const NEBEN_DEN_KAESTEN = 10;

/**
 * Am rechten Rand der Übersicht und der Session (Ticket 603). Der Wert ist die Breite des Elternteils in Pixeln, es bleibt
 * in der Mitte. Jede der beiden Ansichten merkt sich ihre eigene Breite.
 */
export function Randgriff({ ort }: { ort: "uebersicht" | "session" }) {
  const t = useT();
  const huelle = useRef<HTMLDivElement>(null);
  const [gewaehlt, setGewaehlt] = useBreite(`turned.${ort}.breite`, BREITE_MIN, Infinity);
  /** Im schmaleren Fenster kleiner als die gewählte Breite. */
  const [sichtbar, setSichtbar] = useState(BREITE_STANDARD);

  useLayoutEffect(() => {
    variable(huelle.current?.closest("main"), "--breite", gewaehlt === null ? null : `${String(gewaehlt)}px`);
  }, [gewaehlt]);

  useLayoutEffect(() => {
    const raster = huelle.current?.parentElement;
    if (!raster) return;
    const messen = () => { setSichtbar(Math.round(raster.getBoundingClientRect().width)); };
    messen();
    const beobachter = new ResizeObserver(messen);
    beobachter.observe(raster);
    return () => { beobachter.disconnect(); };
  }, []);

  function setzen(px: number) {
    const raster = huelle.current?.parentElement;
    const main = raster?.closest("main");
    if (!raster || !main?.parentElement) return;
    const rand = getComputedStyle(main);
    const hoechstens = Math.floor(main.parentElement.clientWidth - parseFloat(rand.paddingLeft) - parseFloat(rand.paddingRight));
    const neu = Math.round(Math.max(BREITE_MIN, Math.min(hoechstens, px)));
    // Ändert sich nichts, bleibt auch eine gespeicherte Breite stehen, für die das Fenster gerade zu schmal ist.
    if (Math.abs(neu - raster.getBoundingClientRect().width) >= 1) setGewaehlt(neu);
  }

  function ziehen(clientX: number) {
    const raster = huelle.current?.parentElement;
    if (!raster) return;
    const { left, width } = raster.getBoundingClientRect();
    setzen(2 * (clientX - NEBEN_DEN_KAESTEN - (left + width / 2)));
  }

  function taste(key: string): boolean {
    // Frisch gemessen: `sichtbar` hinkt nach, wenn sich das Fenster gerade erst geändert hat.
    const breite = huelle.current?.parentElement?.getBoundingClientRect().width ?? sichtbar;
    const neu =
      key === "ArrowLeft" ? breite - BREITE_SCHRITT
      : key === "ArrowRight" ? breite + BREITE_SCHRITT
      : key === "Home" ? BREITE_MIN
      : key === "End" ? Infinity
      : null;
    if (neu === null) return false;
    setzen(neu);
    return true;
  }

  return (
    <div ref={huelle} className="randgriff" onDoubleClick={() => { setGewaehlt(null); }}>
      <Trennlinie name={t(ort === "session" ? "session.breite" : "start.breite")} wert={sichtbar} min={BREITE_MIN} ziehen={ziehen} taste={taste} />
    </div>
  );
}
