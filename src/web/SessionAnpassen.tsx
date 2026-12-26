import { useState } from "react";
import { FUER_THEMA_ALLE, type Session } from "../shared/schemas";
import { sessionAnpassen } from "./api";
import { Info } from "./Rahmenfelder";
import { MaterialtreueFeld, WeglassenUndFilter, type Sessionwerte } from "./Sessionwerte";
import { useT } from "./sprache";
import { Fragearten } from "./Fragearten";
import { Steuerwahl, type Steuerwerte } from "./Steuerfelder";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/**
 * "Session anpassen" während der Session, Tiefe, Abfragen nach und die Fragearten samt Hauptziel (Ticket 254). Die Änderung gilt
 * ab der nächsten Frage (Ticket 18). Dazu Materialtreue, Weglassen und Filter wie in "Neue Session", je mit Häkchen
 * "Für alle Sessions dieses Themas", immer vorausgewählt (Ticket 87, Ausnahme vom Mockup laut 00-ueberblick.md).
 * Ohne Material fehlt die Materialtreue, dann gilt flexibel.
 */
export function SessionAnpassen(props: { session: Session; fertig: (neu: Session | null) => void; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { session } = props;
  const [werte, setWerte] = useState<Steuerwerte>({
    fokus: session.fokus,
    tiefe: session.tiefe,
    abfrageAbstand: session.abfrageAbstand,
    regler: session.regler,
  });
  const [sessionwerte, setSessionwerte] = useState<Sessionwerte>({
    weglassen: session.weglassen,
    tiefenfilter: session.tiefenfilter,
    materialtreue: session.materialtreue,
    fuerThema: FUER_THEMA_ALLE,
  });
  const mitMaterial = session.dokumentIds.length > 0;
  const [sendet, setSendet] = useState(false);

  async function uebernehmen() {
    setSendet(true);
    const { materialtreue, ...weitere } = sessionwerte;
    const ergebnis = await sessionAnpassen(session.id, { ...werte, ...weitere, ...(mitMaterial ? { materialtreue } : {}) });
    setSendet(false);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    props.fertig(ergebnis.wert);
  }

  return (
    <DialogHintergrund>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="anpassen-titel">
        <span className="abschnitt-titel">{t("anpassen.laufend")}</span>
        <div className="dialog-kopf">
          <h3 id="anpassen-titel">{t("anpassen.titel")}</h3>
          <span className="plakette">{t("anpassen.ab_naechster")}</span>
          <button
            type="button"
            className="symbol"
            onClick={() => {
              props.fertig(null);
            }}
            aria-label={t("anpassen.schliessen")}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <Steuerwahl werte={werte} aendern={setWerte} />
        {mitMaterial && <MaterialtreueFeld werte={sessionwerte} aendern={setSessionwerte} />}
        <details className="aufklapp">
          <summary>
            <Icon name="expand_more" />
            {t("neue_session.weglassen_filter")} <Info text={t("neue_session.weglassen_filter_hilfe")} />
          </summary>
          <WeglassenUndFilter werte={sessionwerte} aendern={setSessionwerte} />
        </details>
        <Fragearten
          fokus={werte.fokus}
          regler={werte.regler}
          aendern={(neu) => {
            setWerte({ ...werte, ...neu });
          }}
        />
        <div className="dialog-fuss rechts">
          <button type="button" className="haupt" disabled={sendet} onClick={() => void uebernehmen()}>
            {t("anpassen.uebernehmen")}
          </button>
        </div>
      </div>
    </DialogHintergrund>
  );
}
