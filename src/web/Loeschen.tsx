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
  /** Ticket 190: Die Rückfrage geht auf, etwa um ihren Inhalt zu laden. */
  geoeffnet?: () => void;
  loeschen: () => Promise<Ergebnis<null>>;
  geloescht: () => void;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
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
    <span className="loeschen-feld">
      <button
        type="button"
        className="loeschen-knopf"
        aria-expanded={offen}
        title={t("loeschen")}
        onClick={() => {
          if (!offen) props.geoeffnet?.();
          setOffen(!offen);
          setFehler(false);
        }}
      >
        <Icon name="delete" groesse={17} />
        {t("loeschen")}
      </button>
      {offen && (
        <div className="rueckfrage loeschen-rueckfrage" role="alertdialog" aria-label={t("loeschen")}>
          <span className="klein">{fehler ? t("loeschen.fehler") : t(props.frage, props.werte)}</span>
          {props.children}
          <div className="rueckfrage-knoepfe">
            <button
              type="button"
              className="neben klein-knopf"
              onClick={() => {
                setOffen(false);
              }}
            >
              {t("loeschen.abbrechen")}
            </button>
            <button type="button" className="loeschen" disabled={laeuft} onClick={() => void bestaetigen()}>
              {t("loeschen")}
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
