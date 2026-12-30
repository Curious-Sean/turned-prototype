import { useState, type ReactNode } from "react";
import type { Attrappe } from "../shared/schemas";
import { attrappeKlicken } from "./api";
import { useT } from "./sprache";
import { Icon, type IconName } from "./Icon";

/**
 * Eine Attrappe: ein Knopf für eine Funktion, die es noch nicht gibt (00-ueberblick.md, Abschnitt Attrappen).
 * `klicken` zählt den Klick und zeigt den Hinweis wie im Mockup, `hinweis` ist der Hinweis zum Einbauen oder null.
 */
export function useAttrappe(attrappe: Attrappe): { klicken: () => void; hinweis: ReactNode } {
  const t = useT();
  const [offen, setOffen] = useState(false);
  return {
    klicken: () => {
      setOffen(true);
      void attrappeKlicken(attrappe);
    },
    hinweis: offen ? (
      <div className="attrappe-hinweis" role="status">
        <span className="wachsen">{t("attrappe.hinweis")}</span>
        <button
          type="button"
          className="symbol"
          title={t("attrappe.schliessen")}
          aria-label={t("attrappe.schliessen")}
          onClick={() => {
            setOffen(false);
          }}
        >
          <Icon name="close" groesse={18} />
        </button>
      </div>
    ) : null,
  };
}

/**
 * Ticket 698: eine Attrappe für das Lernen mit anderen, das mit nur einem Konto nicht geht (ADR 0016). Blass und mit dem
 * Wort "Später", so sieht man vor dem Klick, dass es die Funktion noch nicht gibt.
 */
export function Platzhalter(props: { attrappe: Attrappe; icon: IconName; text: string }) {
  const t = useT();
  const { klicken, hinweis } = useAttrappe(props.attrappe);
  return (
    <div className="platzhalter">
      <button type="button" onClick={klicken}>
        <Icon name={props.icon} groesse={17} />
        {props.text}
        <span className="platzhalter-wort">{t("attrappe.spaeter")}</span>
      </button>
      {hinweis}
    </div>
  );
}
