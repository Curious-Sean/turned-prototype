import { useState, type ReactNode } from "react";
import type { Attrappe } from "../shared/schemas";
import { attrappeKlicken } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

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
