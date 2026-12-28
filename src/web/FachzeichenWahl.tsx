import { useState } from "react";
import { THEMA_FACHZEICHEN, type ThemaFachzeichen } from "../shared/fachzeichen";
import type { Thema } from "../shared/schemas";
import { themaAendern } from "./api";
import { Info } from "./Rahmenfelder";
import { useT } from "./sprache";

/**
 * Ticket 555: welche Fachzeichen Turny in diesem Thema einsetzt, in "Rahmen" und beim Anlegen des Themas. Angehakt ist,
 * was Turned nach dem Material vorschlug, bis die Person selbst wählt. Jeder Klick speichert. Das Häkchen wechselt sofort und
 * springt zurück, wenn das Speichern scheitert.
 */
export function FachzeichenWahl(props: { thema: Thema; geaendert: (thema: Thema) => void }) {
  const t = useT();
  const [gescheitert, setGescheitert] = useState(false);
  const { id, fachzeichen } = props.thema;

  async function umschalten(zeichen: ThemaFachzeichen, an: boolean) {
    const neu = THEMA_FACHZEICHEN.filter((z) => (z === zeichen ? an : fachzeichen.includes(z)));
    props.geaendert({ ...props.thema, fachzeichen: neu });
    const ergebnis = await themaAendern(id, { fachzeichen: neu });
    setGescheitert(!ergebnis.ok);
    if (!ergebnis.ok) props.geaendert(props.thema);
  }

  return (
    <div className="feld" role="group" aria-label={t("fachzeichen.titel")}>
      <span className="feldname">
        {t("fachzeichen.titel")} <Info text={t("fachzeichen.hilfe")} />
      </span>
      <div className="fachzeichen-wahl">
        {THEMA_FACHZEICHEN.map((z) => (
          <label key={z} className="klein">
            <input
              type="checkbox"
              checked={fachzeichen.includes(z)}
              onChange={(e) => {
                void umschalten(z, e.target.checked);
              }}
            />
            {t(`fachzeichen.${z}`)}
          </label>
        ))}
        {gescheitert && <span className="klein fehler">{t("rahmen.nicht_gespeichert")}</span>}
      </div>
    </div>
  );
}
