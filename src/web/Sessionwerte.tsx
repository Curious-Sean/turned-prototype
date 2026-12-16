import { materialtreueSchema, type FuerThema, type Materialtreue } from "../shared/schemas";
import { Info } from "./Rahmenfelder";
import { useT } from "./sprache";
import { Wahl } from "./Steuerfelder";

// Ticket 87: Weglassen, Tiefenfilter und Materialtreue stellt die Person nur in "Neue Session" und "Anpassen" ein. Unter
// jedem Feld steht das Häkchen "Für alle Sessions dieses Themas", immer vorausgewählt, auch ohne Thema
// (02-datenmodell.md, "Regeln"; Ausnahme vom Mockup laut 00-ueberblick.md).

/** Die drei Werte der Session mit ihren Häkchen, wie "Neue Session" und "Anpassen" sie halten. */
export interface Sessionwerte {
  weglassen: string;
  tiefenfilter: string;
  materialtreue: Materialtreue;
  fuerThema: FuerThema;
}

function FuerThemaHaekchen(props: { an: boolean; aendern: (an: boolean) => void }) {
  const t = useT();
  return (
    <label className="zustimmung klein">
      <input
        type="checkbox"
        checked={props.an}
        onChange={(e) => {
          props.aendern(e.target.checked);
        }}
      />
      <span>{t("session.fuer_thema")}</span>
    </label>
  );
}

/** Weglassen und Tiefenfilter, je mit Häkchen. */
export function WeglassenUndFilter(props: { werte: Sessionwerte; aendern: (neu: Sessionwerte) => void }) {
  const t = useT();
  const { werte } = props;
  return (
    <>
      {(["weglassen", "tiefenfilter"] as const).map((feld) => (
        <div key={feld} className="feld">
          <label className="feld">
            <span className="feldname">{t(`rahmen.${feld}`)}</span>
            <textarea
              rows={2}
              value={werte[feld]}
              placeholder={t(`rahmen.${feld}_beispiel`)}
              onChange={(e) => {
                props.aendern({ ...werte, [feld]: e.target.value });
              }}
            />
          </label>
          <FuerThemaHaekchen
            an={werte.fuerThema[feld]}
            aendern={(an) => {
              props.aendern({ ...werte, fuerThema: { ...werte.fuerThema, [feld]: an } });
            }}
          />
        </div>
      ))}
    </>
  );
}

/** Die Materialtreue mit Häkchen. Ohne Material fehlt sie, dann gilt flexibel (03-lernablauf.md). */
export function MaterialtreueFeld(props: { werte: Sessionwerte; aendern: (neu: Sessionwerte) => void }) {
  const t = useT();
  const { werte } = props;
  return (
    <div className="feld">
      <span className="feldname">
        {t("rahmen.materialtreue")} <Info text={t("rahmen.materialtreue_hilfe")} />
      </span>
      <Wahl
        name={t("rahmen.materialtreue")}
        werte={materialtreueSchema.options}
        wert={werte.materialtreue}
        text={(w) => t(`rahmen.materialtreue.${w}`)}
        waehlen={(materialtreue) => {
          props.aendern({ ...werte, materialtreue });
        }}
      />
      <FuerThemaHaekchen
        an={werte.fuerThema.materialtreue}
        aendern={(an) => {
          props.aendern({ ...werte, fuerThema: { ...werte.fuerThema, materialtreue: an } });
        }}
      />
    </div>
  );
}
