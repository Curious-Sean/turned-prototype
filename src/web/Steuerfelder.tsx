import { abfrageAbstandSchema, tiefeSchema, type AbfrageAbstand, type Fokus, type Regler, type Tiefe } from "../shared/schemas";
import { useT } from "./sprache";

// Die Felder, mit denen die Person steuert, welche Fragen kommen: Tiefe und Abfrage-Abstand. Hauptziel (Fokus) und
// Regler stehen zusammen in `Fragearten.tsx` (Ticket 254).
// Sie stehen in "Neue Session" und in "Session anpassen" (Ticket 18), wie im Mockup in beiden gleich.

/** Eine Wahl aus festen Werten als Knöpfe, wie "Zweck" in "Neues Thema". `hilfe` erscheint beim Zeigen wie im Mockup, mit `hilfeSichtbar` als Satz unter jedem Wert. */
export function Wahl<W extends string>(props: {
  name: string;
  werte: readonly W[];
  wert: W;
  text: (w: W) => string;
  hilfe?: (w: W) => string;
  hilfeSichtbar?: boolean;
  /** Breitere Knöpfe für längere Texte: Auf dem Handy stehen dann zwei statt drei nebeneinander. */
  breit?: boolean;
  waehlen: (w: W) => void;
}) {
  return (
    <div className={props.breit ? "wahl breit" : "wahl"} role="radiogroup" aria-label={props.name}>
      {props.werte.map((w) => (
        <button
          key={w}
          type="button"
          role="radio"
          aria-checked={props.wert === w}
          className={props.wert === w ? "an" : ""}
          title={props.hilfeSichtbar ? undefined : props.hilfe?.(w)}
          onClick={() => {
            props.waehlen(w);
          }}
        >
          {props.text(w)}
          {props.hilfe && props.hilfeSichtbar && <span className="wahl-hilfe">{props.hilfe(w)}</span>}
        </button>
      ))}
    </div>
  );
}

/** Die Einstellungen, die Hauptziel, Tiefe, Abfrage-Abstand und Regler festlegen. */
export interface Steuerwerte {
  fokus: Fokus;
  tiefe: Tiefe;
  abfrageAbstand: AbfrageAbstand;
  regler: Regler;
}

/** Tiefe und Abfrage-Abstand als Wahl. */
export function Steuerwahl(props: { werte: Steuerwerte; aendern: (neu: Steuerwerte) => void }) {
  const t = useT();
  const { werte, aendern } = props;
  return (
    <>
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
