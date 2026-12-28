import { useRef, useState } from "react";
import { FREITEXT_MAX } from "../shared/schemas";
import { Info } from "./Rahmenfelder";
import { useT } from "./sprache";
import { Zeichengrenze } from "./Zeichengrenze";

/**
 * "Dein Hintergrund" wie im Mockup: gilt für alle Themen der Person. Anzeige mit "Ändern", danach Eingabe mit "Fertig".
 * `form` "dialog" ist Schritt 2 von "Neues Thema", "zeile" der Rahmen der Themenseite mit "gilt für alle Themen".
 * Das Mockup verweist auf der Themenseite mit "Im Profil ändern" aufs Profil. Das Profil kommt mit Ticket 38,
 * bis dahin ändert die Person ihren Hintergrund hier.
 * Leer zeigt sich gleich die Eingabe. Gespeichert wird beim Verlassen der Eingabe und mit "Fertig".
 * Scheitert das Speichern, bleibt die Eingabe offen und als nicht gespeichert markiert.
 */
export function DeinHintergrund(props: { wert: string; speichern: (neu: string) => Promise<boolean>; form: "dialog" | "zeile" }) {
  const t = useT();
  const [eingabe, setEingabe] = useState<string | null>(props.wert === "" ? "" : null);
  const [gescheitert, setGescheitert] = useState(false);
  // Verlassen und "Fertig" kommen kurz nacheinander. Derselbe Wert geht nur einmal an den Server.
  const unterwegs = useRef<string | null>(null);

  async function sichern(schliessen: boolean) {
    if (eingabe === null) return;
    const neu = eingabe.trim();
    let ok = true;
    if (neu !== props.wert && unterwegs.current !== neu) {
      unterwegs.current = neu;
      ok = await props.speichern(neu);
      unterwegs.current = null;
    }
    setGescheitert(!ok);
    if (ok && schliessen && neu !== "") setEingabe(null);
  }

  const kopf = (
    <span className="feldname">
      {t("hintergrund.titel")} <Info text={t("hintergrund.hilfe")} />
    </span>
  );
  const inhalt =
    eingabe === null ? (
      <>
        <span className="hintergrund-text">{props.wert}</span>
        {props.form === "zeile" && <span className="klein leise kennung">{t("hintergrund.gilt")}</span>}
        <button
          type="button"
          className="link"
          onClick={() => {
            setEingabe(props.wert);
          }}
        >
          {t("hintergrund.aendern")}
        </button>
      </>
    ) : (
      <>
        <input
          value={eingabe}
          maxLength={FREITEXT_MAX}
          aria-label={t("hintergrund.titel")}
          className={gescheitert ? "ungespeichert" : ""}
          autoFocus={props.wert !== ""}
          onChange={(e) => {
            setEingabe(e.target.value);
          }}
          onBlur={() => void sichern(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void sichern(true);
          }}
        />
        <Zeichengrenze wert={eingabe} max={FREITEXT_MAX} />
        {gescheitert && <span className="klein warnung">{t("rahmen.nicht_gespeichert")}</span>}
        <button type="button" className="neben" onClick={() => void sichern(true)}>
          {t("hintergrund.fertig")}
        </button>
      </>
    );

  if (props.form === "zeile") {
    return (
      <div className="hintergrund zeile">
        {kopf}
        {inhalt}
      </div>
    );
  }
  return (
    <div className="feld">
      {kopf}
      <div className={eingabe === null ? "hintergrund" : "hintergrund eingabe"}>{inhalt}</div>
    </div>
  );
}
