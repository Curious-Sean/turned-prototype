import { useState, type ReactNode } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import type { Ergebnis } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * "Löschen" wie in der Ansicht "Notiz" im Mockup: roter Knopf mit Mülleimer. Ticket 99: Er fragt erst nach, mit
 * Abbrechen. Erst "Löschen" in der Rückfrage legt den Eintrag in den Papierkorb und meldet das an `geloescht`.
 */
export function Loeschen(props: {
  /** Der Text der Rückfrage, etwa "Die Notiz kommt in den Papierkorb. Sicher?" */
  frage: Schluessel;
  /** Werte für Platzhalter in `frage`. */
  werte?: Record<string, string>;
  /** Ticket 190: steht in der Rückfrage unter dem Text, etwa die Wahl, was mit einem Thema mitgeht. */
  children?: ReactNode;
  /** Ticket 793: der Text, wenn das Löschen scheitert, sonst "Nicht gelöscht". */
  fehler?: Schluessel;
  /** Ticket 190: Die Rückfrage geht auf, etwa um ihren Inhalt zu laden. */
  geoeffnet?: () => void;
  /** Ticket 249: nur der Papierkorb, der Name steht im Tooltip und für Bildschirmleser. */
  nurIcon?: boolean;
  loeschen: () => Promise<Ergebnis<null>>;
  geloescht: () => void;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  return (
    <span className="loeschen-feld">
      <button
        type="button"
        className="loeschen-knopf"
        aria-expanded={offen}
        title={t("loeschen")}
        aria-label={t("loeschen")}
        onClick={() => {
          if (!offen) props.geoeffnet?.();
          setOffen(!offen);
        }}
      >
        <Icon name="delete" groesse={props.nurIcon ? 20 : 17} />
        {!props.nurIcon && t("loeschen")}
      </button>
      {offen && (
        <LoeschenRueckfrage
          klasse="loeschen-rueckfrage"
          frage={props.frage}
          {...(props.werte ? { werte: props.werte } : {})}
          {...(props.fehler ? { fehler: props.fehler } : {})}
          abbrechen={() => {
            setOffen(false);
          }}
          loeschen={props.loeschen}
          geloescht={props.geloescht}
        >
          {props.children}
        </LoeschenRueckfrage>
      )}
    </span>
  );
}

/** Die Rückfrage von `Loeschen` allein. Ticket 516: Die Seitenleiste öffnet sie aus dem Menü einer Zeile. */
export function LoeschenRueckfrage(props: {
  klasse?: string;
  frage: Schluessel;
  werte?: Record<string, string>;
  fehler?: Schluessel;
  children?: ReactNode;
  abbrechen: () => void;
  loeschen: () => Promise<Ergebnis<null>>;
  geloescht: () => void;
}) {
  const t = useT();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);

  async function bestaetigen() {
    setLaeuft(true);
    const ergebnis = await props.loeschen();
    setLaeuft(false);
    if (ergebnis.ok) props.geloescht();
    else setFehler(true);
  }

  return (
    <div className={props.klasse ? `rueckfrage ${props.klasse}` : "rueckfrage"} role="alertdialog" aria-label={t("loeschen")}>
      <span className="klein">{fehler ? t(props.fehler ?? "loeschen.fehler") : t(props.frage, props.werte)}</span>
      {props.children}
      <div className="rueckfrage-knoepfe">
        <button type="button" className="neben klein-knopf" onClick={props.abbrechen}>
          {t("loeschen.abbrechen")}
        </button>
        <button type="button" className="loeschen" disabled={laeuft} onClick={() => void bestaetigen()}>
          {t("loeschen")}
        </button>
      </div>
    </div>
  );
}
