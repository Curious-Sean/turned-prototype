import { useRef, useState } from "react";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/**
 * Herunterladen einer Notiz oder Mitschrift (Ticket 257): zuerst nur ein Icon. Ein Klick zeigt die Wahl zwischen PDF und
 * ZIP mit Markdown und PNG, auch als Icons. Wahl, Klick daneben und Escape schliessen sie.
 */
export function Herunterladen(props: {
  /** Öffnet das Drucken des Browsers, dort entsteht das PDF. */
  drucken: () => void;
  /** Adresse des ZIP mit Markdown und PNG. */
  zipPfad: string;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const knopf = useRef<HTMLButtonElement>(null);
  const schliessen = () => {
    setOffen(false);
  };
  return (
    <span
      className="herunterladen"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !offen) return;
        e.stopPropagation();
        schliessen();
        knopf.current?.focus();
      }}
    >
      <button
        ref={knopf}
        type="button"
        className="neben klein-knopf"
        title={t("notiz.herunterladen")}
        aria-label={t("notiz.herunterladen")}
        aria-expanded={offen}
        onClick={() => {
          setOffen(!offen);
        }}
      >
        <Icon name="download" groesse={16} />
      </button>
      {offen && (
        <>
          <div className="menue-hintergrund" onClick={schliessen} />
          <span className="herunterladen-wahl" role="group" aria-label={t("notiz.herunterladen")}>
            <button
              type="button"
              title={t("notiz.als_pdf")}
              aria-label={t("notiz.als_pdf")}
              onClick={() => {
                schliessen();
                props.drucken();
              }}
            >
              <Icon name="picture_as_pdf" groesse={22} />
            </button>
            <a href={props.zipPfad} download title={t("notiz.als_md_png")} aria-label={t("notiz.als_md_png")} onClick={schliessen}>
              <Icon name="markdown" groesse={22} />
            </a>
          </span>
        </>
      )}
    </span>
  );
}
