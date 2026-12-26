import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { BREITE_MIN, BREITE_SCHRITT, breiteHoechstens, breiteSetzen, useSeitenbreite } from "./Breitengriff";
import { useT } from "./sprache";

// Ticket 403: der Griff am unteren Rand des Nebenfensters, gebaut wie der Breitengriff (Ticket 216). Er setzt die Höhe
// als CSS-Variable `--nebenhoehe` am Nebenfenster, seinem Elternteil. Ohne gezogene Höhe gilt die alte Obergrenze.
// Grenzen: unten bleiben Kopf, eine Nachricht und Fuss sichtbar, darunter bleiben vom Reiter mindestens 120 px.

const SPEICHER = "turned.session.nebenhoehe";
const SCHRITT = 20;
const REITER_MIN = 120;
const VERLAUF_MIN = 60;
const RAND_UNTEN = 24;

function gespeichert(): number | null {
  const wert = Number(localStorage.getItem(SPEICHER));
  return Number.isFinite(wert) && wert > 0 ? wert : null;
}

export function Eckgriff() {
  const t = useT();
  const griff = useRef<HTMLDivElement>(null);
  const [hoehe, setHoehe] = useState<number | null>(gespeichert);

  const breite = useSeitenbreite();
  const raster = () => fenster()?.parentElement?.parentElement ?? null;
  const fenster = () => griff.current?.parentElement ?? null;
  const niedrigstens = () => {
    const f = fenster();
    if (!f) return 0;
    const teil = (selektor: string) => f.querySelector<HTMLElement>(selektor)?.offsetHeight ?? 0;
    return teil(".nebenfenster-kopf") + VERLAUF_MIN + teil(".nebenfenster-fuss");
  };
  /** Die grösste Höhe: die Fensterhöhe ab dem Beginn des rechten Bereichs, ohne die anderen Teile, ohne den Reiterinhalt und ohne dessen 120 px. Der Bereich wächst mit seinem Inhalt, darum taugt seine eigene Höhe nicht als Obergrenze. */
  const hoechstens = () => {
    const f = fenster();
    const bereich = f?.parentElement;
    if (!f || !bereich) return niedrigstens();
    let belegt = 0;
    for (const kind of Array.from(bereich.children) as HTMLElement[]) {
      if (kind !== f && kind.getAttribute("role") !== "tabpanel" && getComputedStyle(kind).position !== "absolute") belegt += kind.offsetHeight;
    }
    return Math.max(niedrigstens(), Math.floor(window.innerHeight - (bereich.getBoundingClientRect().top + window.scrollY) - RAND_UNTEN - belegt - REITER_MIN));
  };
  const begrenzt = (h: number) => Math.round(Math.max(niedrigstens(), Math.min(hoechstens(), h)));

  useLayoutEffect(() => {
    const f = fenster();
    if (!f) return;
    if (hoehe === null) f.style.removeProperty("--nebenhoehe");
    else f.style.setProperty("--nebenhoehe", `${String(hoehe)}px`);
  }, [hoehe]);

  function setzen(h: number) {
    const neu = begrenzt(h);
    setHoehe(neu);
    localStorage.setItem(SPEICHER, String(neu));
  }

  function ziehen(e: PointerEvent<HTMLDivElement>) {
    const f = fenster();
    if (!f) return;
    e.preventDefault();
    const h0 = f.getBoundingClientRect().height;
    const b0 = breite;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const ziel = e.currentTarget;
    ziel.setPointerCapture(e.pointerId);
    document.body.style.cursor = "nesw-resize";
    document.body.style.userSelect = "none";
    const bewegen = (ev: globalThis.PointerEvent) => {
      // Nach unten wird das Fenster höher, nach links der rechte Bereich breiter.
      setzen(h0 + ev.clientY - y0);
      breiteSetzen(raster(), b0 + x0 - ev.clientX);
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
    const jetzt = hoehe ?? fenster()?.offsetHeight ?? 0;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      breiteSetzen(raster(), breite + (e.key === "ArrowLeft" ? BREITE_SCHRITT : -BREITE_SCHRITT));
      return;
    }
    const neu =
      e.key === "ArrowDown" ? jetzt + SCHRITT
      : e.key === "ArrowUp" ? jetzt - SCHRITT
      : e.key === "Home" ? hoechstens()
      : e.key === "End" ? niedrigstens()
      : null;
    if (neu === null) return;
    e.preventDefault();
    setzen(neu);
    // Home und End gelten für beide Richtungen.
    if (e.key === "Home") breiteSetzen(raster(), breiteHoechstens(raster()));
    if (e.key === "End") breiteSetzen(raster(), BREITE_MIN);
  }

  return (
    <div
      ref={griff}
      className="eckgriff"
      role="separator"
      aria-label={t("neben.groesse")}
      aria-valuenow={hoehe ?? undefined}
      title={t("neben.groesse_ziehen")}
      tabIndex={0}
      onPointerDown={ziehen}
      onKeyDown={taste}
    >
      <span />
    </div>
  );
}
