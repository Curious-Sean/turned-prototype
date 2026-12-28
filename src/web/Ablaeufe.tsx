import { lazy, Suspense, useEffect, useState } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { DialogHintergrund } from "./DialogHintergrund";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/** Der Spieler samt Szenen und Bildern, erst geladen, wenn ein Ablauf startet. */
const Ablaufspieler = lazy(() => import("./Ablaufspieler"));

/**
 * Ticket 580, entschieden am 27.12.2026 vom Gründer: die Abläufe, ein kurzer Film je Wunsch der lernenden Person. Die Liste
 * steht unter Hilfe. Das Fenster öffnet sich von überall mit `AblaufLink`, mit der Liste oder gleich mit einem Ablauf. Es
 * liegt über allem und ändert darunter nichts: Danach ist die Person wieder dort, wo sie war.
 */
export const ABLAEUFE = ["pruefung", "plan", "kurz", "morgen", "unterwegs", "nachschlagen", "falsch", "stand"] as const;
export type AblaufId = (typeof ABLAEUFE)[number];

const EREIGNIS = "turned-ablaeufe";

const oeffnen = (ablauf: AblaufId | null) => window.dispatchEvent(new CustomEvent(EREIGNIS, { detail: ablauf }));

/** Öffnet die Liste oder den genannten Ablauf. `vorher` läuft davor, etwa das Ende der Demo. */
export function AblaufLink(props: { ablauf?: AblaufId; text: Schluessel; className: string; vorher?: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className={props.className}
      // Der Fokus bleibt, wo er war, etwa im Suchfeld. Das Fenster gibt ihn dorthin zurück.
      onMouseDown={(e) => {
        e.preventDefault();
      }}
      onClick={() => {
        props.vorher?.();
        oeffnen(props.ablauf ?? null);
      }}
    >
      {t(props.text)}
    </button>
  );
}

function AblaufListe() {
  const t = useT();
  return (
    <ul className="ablauf-liste" aria-label={t("ablauf.titel")}>
      {ABLAEUFE.map((id) => (
        <li key={id}>
          <button
            type="button"
            className="hilfe-eintrag"
            onClick={() => {
              oeffnen(id);
            }}
          >
            <Icon name="play_circle" groesse={18} className="leise-symbol" />
            <span className="wachsen">{t(`ablauf.${id}`)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Ticket 580, entschieden am 27.12.2026 vom Gründer: die Abläufe direkt unter dem Erklärfilm. */
export function Ablaufbereich() {
  const t = useT();
  return (
    <details className="hilfe-hinweise" open>
      <summary className="hilfe-eintrag">
        <Icon name="play_circle" groesse={18} className="leise-symbol" />
        <span className="wachsen">{t("ablauf.titel")}</span>
        <Icon name="expand_more" groesse={18} className="leise-symbol" />
      </summary>
      <AblaufListe />
    </details>
  );
}

export function AblaufFenster() {
  const [offen, setOffen] = useState<{ ablauf: AblaufId | null } | null>(null);
  useEffect(() => {
    const auf = (e: Event) => {
      setOffen({ ablauf: (e as CustomEvent<AblaufId | null>).detail });
    };
    window.addEventListener(EREIGNIS, auf);
    return () => {
      window.removeEventListener(EREIGNIS, auf);
    };
  }, []);
  if (!offen) return null;
  return (
    <Fenster
      ablauf={offen.ablauf}
      schliessen={() => {
        setOffen(null);
      }}
    />
  );
}

function Fenster(props: { ablauf: AblaufId | null; schliessen: () => void }) {
  const t = useT();
  const { ablauf } = props;
  const [vorher] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (vorher instanceof HTMLElement) vorher.focus();
    },
    [vorher],
  );
  const naechster = ablauf && ABLAEUFE[ABLAEUFE.indexOf(ablauf) + 1];
  const titel = t(ablauf ? `ablauf.${ablauf}` : "ablauf.titel");
  return (
    <DialogHintergrund className="ablauf-hintergrund" beiEscape={props.schliessen}>
      <div className="dialog ablauf-fenster" role="dialog" aria-modal="true" aria-label={titel}>
        <div className="ablauf-kopf">
          <h2>{titel}</h2>
          <button type="button" className="begruessung-schliessen" autoFocus title={t("einstellungen.schliessen")} aria-label={t("einstellungen.schliessen")} onClick={props.schliessen}>
            <Icon name="close" groesse={20} />
          </button>
        </div>
        {ablauf ? (
          <>
            <Suspense fallback={<div className="ablauf-laedt" />}>
              <Ablaufspieler key={ablauf} ablauf={ablauf} titel={titel} />
            </Suspense>
            <div className="ablauf-fuss">
              <AblaufLink text="ablauf.alle" className="link" />
              {naechster && <AblaufLink ablauf={naechster} text="ablauf.naechster" className="link" />}
            </div>
          </>
        ) : (
          <AblaufListe />
        )}
      </div>
    </DialogHintergrund>
  );
}
