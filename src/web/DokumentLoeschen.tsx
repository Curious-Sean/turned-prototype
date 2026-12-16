import { useState } from "react";
import { dokumentLoeschen } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Ticket 198: × an einem Dokument eines Themas oder einer Session, mit derselben Rückfrage wie unter "Nicht zugeordnet"
 * (Ticket 189). Erst "Löschen" in der Rückfrage legt das Dokument in den Papierkorb und meldet das an `geloescht`.
 */
export function DokumentLoeschen(props: { id: string; dateiname: string; geloescht: (ok: boolean) => void }) {
  const t = useT();
  const [offen, setOffen] = useState(false);

  async function loeschen() {
    setOffen(false);
    const ergebnis = await dokumentLoeschen(props.id);
    props.geloescht(ergebnis.ok);
  }

  return (
    <>
      <button
        type="button"
        className="symbol leise-symbol"
        title={t("leiste.nicht_zugeordnet.loeschen")}
        aria-label={t("leiste.nicht_zugeordnet.loeschen")}
        aria-expanded={offen}
        onClick={() => {
          setOffen(!offen);
        }}
      >
        <Icon name="delete" groesse={18} />
      </button>
      {offen && (
        <div className="rueckfrage" role="alertdialog" aria-label={t("leiste.nicht_zugeordnet.loeschen")}>
          <span className="klein">{t("leiste.nicht_zugeordnet.loeschen_frage", { name: props.dateiname })}</span>
          <div className="rueckfrage-knoepfe">
            <button
              type="button"
              className="neben"
              onClick={() => {
                setOffen(false);
              }}
            >
              {t("leiste.nicht_zugeordnet.abbrechen")}
            </button>
            <button type="button" className="loeschen" onClick={() => void loeschen()}>
              {t("leiste.nicht_zugeordnet.loeschen_ja")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
