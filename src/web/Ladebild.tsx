import { useEffect, useState } from "react";
import { useT } from "./sprache";

/** Wie im Mockup: Das Ladebild bleibt mindestens so lange und blendet dann aus, in Millisekunden. */
const MINDESTENS = 2850;
const AUSBLENDEN = 400;

/**
 * Ticket 235: Beim Laden der Seite tanzt Turny über allem, wie `splash` im Mockup: dieselbe Grösse, Stelle, Bewegung und
 * Dauer. Die Seite lädt darunter weiter. Wer im System "weniger Bewegung" gewählt hat, sieht Turny sich langsam wiegen
 * (Ticket 265, Bewegung in `stil.css`) und nur so lange, wie die Seite wirklich lädt.
 * Das Startfenster der Windows-App hat eine Kopie von Figur und Bewegung in `desktop/fenster` (Ticket 609).
 */
export function Ladebild(props: { geladen: boolean }) {
  const t = useT();
  const [wenigerBewegung] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [getanzt, setGetanzt] = useState(wenigerBewegung);
  const [weg, setWeg] = useState(false);
  const fertig = props.geladen && getanzt;

  useEffect(() => {
    if (getanzt) return;
    const uhr = window.setTimeout(() => {
      setGetanzt(true);
    }, MINDESTENS);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [getanzt]);

  useEffect(() => {
    if (!fertig) return;
    const uhr = window.setTimeout(() => {
      setWeg(true);
    }, AUSBLENDEN);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [fertig]);

  if (weg || (fertig && wenigerBewegung)) return null;
  return (
    <div className={fertig ? "ladebild fertig" : "ladebild"} role="status">
      <div className="ladebild-turny">
        <svg width="120" height="182" viewBox="0 0 120 182" aria-hidden="true">
          <g className="kopf">
            <path d="M0 0 H120 A60 60 0 0 1 0 0 Z" fill="#00A676" />
            <g className="augen">
              <circle cx="44" cy="22" r="5.5" fill="#0F2E27" />
              <circle cx="76" cy="22" r="5.5" fill="#0F2E27" />
              <circle cx="46" cy="20" r="1.8" fill="#fff" />
              <circle cx="78" cy="20" r="1.8" fill="#fff" />
            </g>
            <circle cx="32" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
            <circle cx="88" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
            <path d="M53 34 Q60 41 67 34" fill="none" stroke="#0F2E27" strokeWidth="3.2" strokeLinecap="round" />
          </g>
          <path className="arme" d="M0 120 A60 60 0 0 1 120 120 Z" fill="#00A676" />
          <path className="fuesse" d="M0 182 A60 60 0 0 1 120 182 Z" fill="#00A676" />
        </svg>
      </div>
      <span>{t("app.laedt")}</span>
    </div>
  );
}
