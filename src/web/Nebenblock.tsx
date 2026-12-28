import { useId, useState, type ReactNode } from "react";
import type { Neben, PlanGeaendert } from "../shared/schemas";
import { Icon } from "./Icon";
import { useT } from "./sprache";

// Ticket 554: Das Gespräch zum Plan und nach einer Abweichung steht im Verlauf, aber im Nebenkontext: grau abgesetzt und
// zuklappbar. Turny liest den Block beim Lernen nicht. Siehe 04-oberflaeche.md, "Graue Blöcke".

/** `zugeklappt`: was auch bei geschlossenem Block dasteht, etwa "Plan geändert" mit "Rückgängig". */
export function Nebenblock(props: { art: Neben; offen: boolean; klappen: (offen: boolean) => void; zugeklappt: ReactNode; children: ReactNode }) {
  const t = useT();
  const inhalt = useId();
  return (
    <section className="nebenblock" aria-label={t(`neben.art.${props.art}`)}>
      <button
        type="button"
        className="nebenblock-kopf"
        aria-expanded={props.offen}
        aria-controls={inhalt}
        onClick={() => {
          props.klappen(!props.offen);
        }}
      >
        <Icon name={props.offen ? "expand_more" : "chevron_right"} groesse={17} />
        <span className="nebenblock-titel">{t(`neben.art.${props.art}`)}</span>
        <span className="nebenblock-hinweis">{t("neben.ausserhalb")}</span>
      </button>
      {/* Zugeklappt bleibt der Inhalt im Dokument, damit eine begonnene Wahl oder Eingabe nicht verloren geht. */}
      <div id={inhalt} className="nebenblock-inhalt" hidden={!props.offen}>
        {props.children}
      </div>
      {!props.offen && props.zugeklappt}
    </section>
  );
}

/** "Plan geändert" unter Turnys Nachricht, mit "Rückgängig", solange dabei nichts verloren geht. */
export function Planaenderungszeile(props: { stand: PlanGeaendert; gesperrt: boolean; zuruecknehmen: () => Promise<void> }) {
  const t = useT();
  const [laeuft, setLaeuft] = useState(false);
  return (
    <p className="planaenderung" role="status">
      <Icon name="check" groesse={16} />
      <span>{t(props.stand === "zurueckgenommen" ? "planaenderung.zurueckgenommen" : "planaenderung.geaendert")}</span>
      {props.stand === "rueckgaengig_moeglich" && (
        <button
          type="button"
          className="link"
          disabled={props.gesperrt || laeuft}
          onClick={() => {
            setLaeuft(true);
            void props.zuruecknehmen().finally(() => {
              setLaeuft(false);
            });
          }}
        >
          {t("planaenderung.rueckgaengig")}
        </button>
      )}
    </p>
  );
}
