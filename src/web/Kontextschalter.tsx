import { useState } from "react";
import { useT } from "./sprache";

/**
 * Ein Schalter für etwas, das Turny liest, wie im Mockup (Ticket 174, 03-lernablauf.md, "Kontext abwählen"). Einschalten
 * gilt sofort, Ausschalten erst nach der Warnung darunter. `grund`: der Satz der Warnung, ohne Angabe der für die Session.
 */
export function Kontextschalter(props: { an: boolean; name: string; setzen: (an: boolean) => void; grund?: string }) {
  const t = useT();
  const [warnung, setWarnung] = useState(false);
  return (
    <>
      <button
        type="button"
        role="switch"
        className={props.an ? "schalter an" : "schalter"}
        aria-checked={props.an}
        aria-label={props.name}
        title={t("kontext.schalter_hilfe")}
        onClick={() => {
          if (props.an) setWarnung(true);
          else props.setzen(true);
        }}
      >
        <span />
      </button>
      {warnung && (
        <div className="kontext-warnung" role="alert">
          <strong>{t("kontext.warnung.frage", { name: props.name })}</strong>
          <p>{props.grund ?? t("kontext.warnung.grund")}</p>
          <div className="kontext-knoepfe">
            <button
              type="button"
              className="neben"
              onClick={() => {
                setWarnung(false);
              }}
            >
              {t("kontext.abbrechen")}
            </button>
            <button
              type="button"
              className="haupt"
              onClick={() => {
                setWarnung(false);
                props.setzen(false);
              }}
            >
              {t("kontext.ausschalten")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Der Füllstand der Session (Ticket 174, 04-oberflaeche.md, "Seitenbereiche"): ein Kreis, dessen Rand sich mit den Tokens
 * des letzten Turns bis zur Grenze der Kompaktierung füllt. Vor dem ersten Turn leer.
 */
export function Fuellstand(props: { tokens: number | null; grenze: number }) {
  const t = useT();
  const anteil = Math.min(1, Math.max(0, (props.tokens ?? 0) / props.grenze));
  const text = t("kontext.fuellstand", { n: String(Math.round(anteil * 100)) });
  const umfang = 2 * Math.PI * 6;
  return (
    <span className="fuellstand" role="img" title={text} aria-label={`${t("kontext.fuellstand.name")}: ${text}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" className="fuellstand-grund" />
        <circle
          cx="8"
          cy="8"
          r="6"
          className="fuellstand-rand"
          strokeDasharray={`${String(anteil * umfang)} ${String(umfang)}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
    </span>
  );
}
