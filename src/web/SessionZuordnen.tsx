import { createContext, useState } from "react";
import type { Session } from "../shared/schemas";
import { sessionZuordnen } from "./api";
import { DialogHintergrund } from "./DialogHintergrund";
import { Icon } from "./Icon";
import { THEMA_SYMBOL } from "./inhalt-symbole";
import { SessionUmzugFrage } from "./SessionUmzugFrage";
import { useT } from "./sprache";

/**
 * Ticket 503: öffnet die Themenwahl der offenen Session. null, wenn die Session schon ein Thema hat oder keine offen ist.
 * `zurueck` bekommt den Fokus, wenn das Fenster schliesst.
 */
export const ZuordnenKontext = createContext<((zurueck: HTMLElement | null) => void) | null>(null);

export interface Zielthema {
  id: string;
  name: string;
}

/**
 * Ticket 503: ein Thema für eine Session ohne Thema wählen, dann die Rückfrage wie beim Verschieben in der Seitenleiste.
 * `vorgabe`: ein eben angelegtes Thema, damit beginnt es bei der Rückfrage.
 */
export function SessionZuordnen(props: {
  session: { id: string; name: string };
  themen: Zielthema[];
  vorgabe: Zielthema | null;
  neuesThema: () => void;
  schliessen: () => void;
  zugeordnet: (session: Session, ziel: Zielthema) => void;
}) {
  const t = useT();
  const [ziel, setZiel] = useState(props.vorgabe);
  return (
    <DialogHintergrund beiEscape={props.schliessen}>
      {ziel ? (
        <div className="dialog schmal">
          <SessionUmzugFrage
            session={props.session}
            thema=""
            ziel={ziel.name}
            nachOben={false}
            abbrechen={props.schliessen}
            bestaetigen={async () => {
              const ergebnis = await sessionZuordnen(props.session.id, ziel.id, true);
              if (ergebnis.ok) props.zugeordnet(ergebnis.wert, ziel);
              return ergebnis.ok;
            }}
          />
        </div>
      ) : (
        <div className="dialog schmal" role="dialog" aria-modal="true" aria-label={t("leiste.session_verschieben")}>
          <div className="dialog-kopf">
            <h3>{t("leiste.session_verschieben")}</h3>
          </div>
          <div className="themenwahl">
            {props.themen.map((th) => (
              <button key={th.id} type="button" className="neben" onClick={() => { setZiel(th); }}>
                <Icon name={THEMA_SYMBOL} groesse={16} className="leise-symbol" />
                {th.name}
              </button>
            ))}
            <button type="button" className="link" autoFocus={props.themen.length === 0} onClick={props.neuesThema}>
              + {t("kopf.neu.thema")}
            </button>
          </div>
          <div className="dialog-fuss rechts">
            <button type="button" className="neben" autoFocus={props.themen.length > 0} onClick={props.schliessen}>
              {t("loeschen.abbrechen")}
            </button>
          </div>
        </div>
      )}
    </DialogHintergrund>
  );
}
