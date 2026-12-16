import { RAHMEN_FELDER_IM_THEMA, type RahmenImThema } from "../shared/schemas";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/** Ein "i", das beim Zeigen mit der Maus die Hilfe nennt. */
export function Info({ text }: { text: string }) {
  return (
    <span className="info" title={text} aria-label={text} role="img">
      <Icon name="info" groesse={15} />
    </span>
  );
}

/**
 * Die Felder des Rahmens wie im Mockup, in dessen Reihenfolge. Weglassen, Tiefenfilter und Materialtreue stehen nicht
 * hier, sondern in "Neue Session" und "Anpassen" (Ticket 87, Ausnahme vom Mockup laut 00-ueberblick.md).
 * `aendern` meldet jede Eingabe, `fertig` ein Feld, das die Person verlässt.
 * Felder in `ungespeichert` tragen einen Rahmen in Warnfarbe und den Hinweis "nicht gespeichert".
 */
export function Rahmenfelder(props: {
  rahmen: RahmenImThema;
  aendern: (teil: Partial<RahmenImThema>) => void;
  fertig?: (teil: Partial<RahmenImThema>) => void;
  ungespeichert?: ReadonlySet<keyof RahmenImThema>;
}) {
  const t = useT();
  return (
    <div className="rahmenfelder">
      {RAHMEN_FELDER_IM_THEMA.map((feld) => (
        <label key={feld} className="feld">
          <span className="feldname">
            {t(`rahmen.${feld}`)} <Info text={t(`rahmen.${feld}_hilfe`)} />
          </span>
          <textarea
            rows={2}
            className={props.ungespeichert?.has(feld) ? "ungespeichert" : ""}
            value={props.rahmen[feld]}
            placeholder={t(`rahmen.${feld}_beispiel`)}
            onChange={(e) => {
              props.aendern({ [feld]: e.target.value });
            }}
            onBlur={(e) => props.fertig?.({ [feld]: e.target.value })}
          />
          {props.ungespeichert?.has(feld) && <span className="klein warnung">{t("rahmen.nicht_gespeichert")}</span>}
        </label>
      ))}
    </div>
  );
}
