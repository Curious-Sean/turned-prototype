import { DialogHintergrund } from "./DialogHintergrund";
import { useT } from "./sprache";

/** Ticket 696: sagt nach dem Update auf 0.8.0 einmal, was entfällt und dass Lerndaten und Schlüssel da sind. */
export function OhneLoginHinweis(props: { verstanden: () => void }) {
  const t = useT();
  return (
    <DialogHintergrund beiEscape={props.verstanden} onClick={props.verstanden}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("ohne_login.titel")}
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <h2>{t("ohne_login.titel")}</h2>
        <p>{t("ohne_login.text")}</p>
        <button type="button" className="haupt" autoFocus onClick={props.verstanden}>
          {t("ohne_login.verstanden")}
        </button>
      </div>
    </DialogHintergrund>
  );
}
