import { AUSZUEGE, BUCH } from "../shared/probe-pdfs";
import { useSprache, useT } from "./sprache";

/** Ticket 492: Buch, Autor und Lizenz mit Links, wie CC BY-SA 4.0 es verlangt. Im Dialog und im Impressum. */
export function BuchAngaben() {
  const t = useT();
  return (
    <>
      {t("probe.quelle")}{" "}
      <a href={BUCH.adresse} target="_blank" rel="noopener noreferrer">
        {BUCH.titel}
      </a>
      , {BUCH.autor},{" "}
      <a href={BUCH.lizenzadresse} target="_blank" rel="noopener noreferrer">
        {BUCH.lizenz}
      </a>
      . {t("probe.aenderung")}
    </>
  );
}

/** Ticket 492 und 515: die Probe-PDFs, in der Oberfläche "Beispiel-PDFs", im Schritt "Material" von "Neues Thema", nur während der Demo. */
export function ProbePdfWahl(props: { an: boolean; aendern: (an: boolean) => void }) {
  const t = useT();
  const { sprache } = useSprache();
  return (
    <section className="probe-pdfs" aria-label={t("probe.waehlen")}>
      <label className="zustimmung">
        <input
          type="checkbox"
          checked={props.an}
          onChange={(e) => {
            props.aendern(e.target.checked);
          }}
        />
        <strong>{t("probe.waehlen")}</strong>
      </label>
      <ul>
        {AUSZUEGE.map((a) => (
          <li key={a.id}>{t("probe.auszug", { titel: a.titel[sprache], n: String(a.bis - a.von + 1) })}</li>
        ))}
      </ul>
      <span className="leise klein">
        <BuchAngaben />
      </span>
    </section>
  );
}
