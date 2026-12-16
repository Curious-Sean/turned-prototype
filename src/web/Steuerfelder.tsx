import {
  abfrageAbstandSchema,
  fokusSchema,
  REGLER,
  reglerstufeSchema,
  startregler,
  tiefeSchema,
  type AbfrageAbstand,
  type Fokus,
  type Regler,
  type Tiefe,
} from "../shared/schemas";
import { useT } from "./sprache";

// Die Felder, mit denen die Person steuert, welche Fragen kommen: Ziel (Fokus), Tiefe, Abfrage-Abstand und die Regler.
// Sie stehen in "Neue Session" und in "Session anpassen" (Ticket 18), wie im Mockup in beiden gleich.

/** Eine Wahl aus festen Werten als Knöpfe, wie "Zweck" in "Neues Thema". Mit `hilfe` steht unter jedem Wert ein Satz. */
export function Wahl<W extends string>(props: {
  name: string;
  werte: readonly W[];
  wert: W;
  text: (w: W) => string;
  hilfe?: (w: W) => string;
  waehlen: (w: W) => void;
}) {
  return (
    <div className="wahl" role="radiogroup" aria-label={props.name}>
      {props.werte.map((w) => (
        <button
          key={w}
          type="button"
          role="radio"
          aria-checked={props.wert === w}
          className={props.wert === w ? "an" : ""}
          onClick={() => {
            props.waehlen(w);
          }}
        >
          {props.text(w)}
          {props.hilfe && <span className="wahl-hilfe">{props.hilfe(w)}</span>}
        </button>
      ))}
    </div>
  );
}

/** Die Einstellungen, die Ziel, Tiefe, Abfrage-Abstand und Regler festlegen. */
export interface Steuerwerte {
  fokus: Fokus;
  tiefe: Tiefe;
  abfrageAbstand: AbfrageAbstand;
  regler: Regler;
}

/** Ziel, Tiefe und Abfrage-Abstand als Wahl. Wie im Mockup setzt das Ziel die Regler auf ihre Startwerte. */
export function Steuerwahl(props: { werte: Steuerwerte; aendern: (neu: Steuerwerte) => void }) {
  const t = useT();
  const { werte, aendern } = props;
  return (
    <>
      <div className="feld">
        <span className="feldname">{t("neue_session.ziel")}</span>
        <Wahl
          name={t("neue_session.ziel")}
          werte={fokusSchema.options}
          wert={werte.fokus}
          text={(w) => t(`neue_session.fokus.${w}`)}
          hilfe={(w) => t(`neue_session.fokus.${w}_hilfe`)}
          waehlen={(w) => {
            aendern({ ...werte, fokus: w, regler: startregler(w) });
          }}
        />
      </div>
      <div className="feld">
        <span className="feldname">{t("neue_session.tiefe")}</span>
        <Wahl
          name={t("neue_session.tiefe")}
          werte={tiefeSchema.options}
          wert={werte.tiefe}
          text={(w) => t(`neue_session.tiefe.${w}`)}
          hilfe={(w) => t(`neue_session.tiefe.${w}_hilfe`)}
          waehlen={(w) => {
            aendern({ ...werte, tiefe: w });
          }}
        />
      </div>
      <div className="feld">
        <span className="feldname">{t("neue_session.abfrage")}</span>
        <Wahl
          name={t("neue_session.abfrage")}
          werte={abfrageAbstandSchema.options}
          wert={werte.abfrageAbstand}
          text={(w) => t(`neue_session.abfrage.${w}`)}
          hilfe={(w) => t(`neue_session.abfrage.${w}_hilfe`)}
          waehlen={(w) => {
            aendern({ ...werte, abfrageAbstand: w });
          }}
        />
      </div>
    </>
  );
}

/** Die neun Regler mit fünf Stufen und "Zurücksetzen" auf die Startwerte des Ziels. */
export function Reglerliste(props: { regler: Regler; fokus: Fokus; aendern: (neu: Regler) => void }) {
  const t = useT();
  const { regler, aendern } = props;
  return (
    <div className="regler">
      {REGLER.map((r) => {
        const stufe = reglerstufeSchema.options.indexOf(regler[r]);
        return (
          <label key={r} className="regler-zeile">
            <span>
              <span className="regler-name">{t(`neue_session.regler.${r}`)}</span>
              <span className="leise klein">{t(`neue_session.regler.${r}_hilfe`)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={4}
              step={1}
              value={stufe}
              aria-label={t(`neue_session.regler.${r}`)}
              aria-valuetext={t(`neue_session.stufe.${regler[r]}`)}
              onChange={(e) => {
                const neu = reglerstufeSchema.options[Number(e.target.value)];
                if (neu) aendern({ ...regler, [r]: neu });
              }}
            />
            <span className="klein">{t(`neue_session.stufe.${regler[r]}`)}</span>
          </label>
        );
      })}
      <button
        type="button"
        className="neben"
        onClick={() => {
          aendern(startregler(props.fokus));
        }}
      >
        {t("neue_session.zuruecksetzen")}
      </button>
    </div>
  );
}
