import { FREITEXT_MAX, RAHMEN_FELDER_IM_THEMA, type RahmenImThema } from "../shared/schemas";
import { useT } from "./sprache";
import { Icon } from "./Icon";
import { Zeichengrenze } from "./Zeichengrenze";

/**
 * Das "i" für jeden Hinweis der App, der beim Zeigen mit der Maus erscheint (Ticket 566). Mit `id` beschreibt es ein Feld
 * über `aria-describedby`; dann erreicht es auch die Tastatur, und der Fokus zeigt den Text (Ticket 425).
 */
export function Info({ text, id }: { text: string; id?: string }) {
  return (
    <span id={id} className={id === undefined ? "info" : "info am-feld"} title={text} aria-label={text} role="img" tabIndex={id === undefined ? undefined : 0}>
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
            maxLength={FREITEXT_MAX}
            placeholder={t(`rahmen.${feld}_beispiel`)}
            onChange={(e) => {
              props.aendern({ [feld]: e.target.value });
            }}
            onBlur={(e) => props.fertig?.({ [feld]: e.target.value })}
          />
          <Zeichengrenze wert={props.rahmen[feld]} max={FREITEXT_MAX} />
          {props.ungespeichert?.has(feld) && <span className="klein warnung">{t("rahmen.nicht_gespeichert")}</span>}
        </label>
      ))}
    </div>
  );
}
