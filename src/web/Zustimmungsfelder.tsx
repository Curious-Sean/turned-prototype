import { useState } from "react";
import type { LoginZustimmung } from "../shared/schemas";
import { DialogHintergrund } from "./DialogHintergrund";
import { Icon } from "./Icon";
import { Nutzungsbedingungen } from "./Nutzungsbedingungen";
import { useT } from "./sprache";
import { Transparenzseite } from "./Transparenz";

/**
 * Ein Kästchen pro Zustimmung, mit dem Text aus dem Wörterbuch. Der Name des Dokuments darin öffnet es (Ticket 644): Vor
 * dem ersten Login gibt es keinen anderen Weg dorthin.
 */
export function Zustimmungsfelder(props: {
  arten: readonly LoginZustimmung[];
  gewaehlt: ReadonlySet<LoginZustimmung>;
  aendern: (art: LoginZustimmung, an: boolean) => void;
}) {
  const t = useT();
  const [offen, setOffen] = useState<LoginZustimmung | null>(null);
  const schliessen = () => {
    setOffen(null);
  };
  const mitLink = (art: LoginZustimmung) => {
    const name = t(`zustimmung.${art}.name`);
    const [vor = "", ...nach] = t(`zustimmung.${art}.text`).split(name);
    return (
      <span>
        {vor}
        <button
          type="button"
          className="zustimmung-link"
          onClick={() => {
            setOffen(art);
          }}
        >
          {name}
        </button>
        {nach.join(name)}
      </span>
    );
  };
  return (
    <>
      {props.arten.map((art) => (
        <label key={art} className="zustimmung">
          <input
            type="checkbox"
            checked={props.gewaehlt.has(art)}
            onChange={(e) => {
              props.aendern(art, e.target.checked);
            }}
          />
          {mitLink(art)}
        </label>
      ))}
      {offen && (
        <DialogHintergrund beiEscape={schliessen} onClick={schliessen}>
          <div
            className="dialog zustimmung-dokument"
            role="dialog"
            aria-modal="true"
            aria-label={t(`zustimmung.${offen}.name`)}
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            <button type="button" className="symbol" autoFocus title={t("zustimmung.schliessen")} aria-label={t("zustimmung.schliessen")} onClick={schliessen}>
              <Icon name="close" groesse={20} />
            </button>
            {offen === "nutzungsbedingungen" ? (
              <main className="textseite">
                <Nutzungsbedingungen />
              </main>
            ) : (
              <Transparenzseite />
            )}
          </div>
        </DialogHintergrund>
      )}
    </>
  );
}

/** Zustand der Kästchen: welche Arten angehakt sind. */
export function mitAuswahl(
  gewaehlt: ReadonlySet<LoginZustimmung>,
  art: LoginZustimmung,
  an: boolean,
): Set<LoginZustimmung> {
  const neu = new Set(gewaehlt);
  if (an) neu.add(art);
  else neu.delete(art);
  return neu;
}
