import { useCallback, useEffect, useState } from "react";
import type { ELearningNeuerung } from "../shared/schemas";
import { eLearningFassungWaehlen, neueFassungLaden } from "./api";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/**
 * Ticket 155: "Neue Fassung verfügbar" in einem Thema, das aus einem E-Learning stammt. Zeigt, was neu, geändert und
 * entfernt ist. Die lernende Person übernimmt es oder nicht, beides blendet den Hinweis bis zur nächsten Fassung aus.
 */
export function NeueFassung(props: { themaId: string; melden: (text: string, stoerung?: boolean) => void; uebernommen: () => void }) {
  const t = useT();
  const [neuerung, setNeuerung] = useState<ELearningNeuerung | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  const { themaId } = props;
  const laden = useCallback(async () => {
    const ergebnis = await neueFassungLaden(themaId);
    return ergebnis.ok ? ergebnis.wert : null;
  }, [themaId]);
  useEffect(() => {
    let aktuell = true;
    void laden().then((n) => {
      if (aktuell) setNeuerung(n);
    });
    return () => {
      aktuell = false;
    };
  }, [laden]);

  if (!neuerung) return null;

  async function waehlen(nr: number, uebernehmen: boolean) {
    setLaeuft(true);
    const ergebnis = await eLearningFassungWaehlen(themaId, { nr, uebernehmen });
    setLaeuft(false);
    if (ergebnis.ok) {
      setNeuerung(null);
      props.melden(t(uebernehmen ? "neue_fassung.uebernommen" : "neue_fassung.behalten"));
      if (uebernehmen) props.uebernommen();
      return;
    }
    // Der Ersteller hat inzwischen noch einmal gespeichert oder das E-Learning gelöscht: Die Liste stimmt nicht mehr.
    const veraltet = ergebnis.code === "geaendert" || ergebnis.code === "nicht_gefunden";
    props.melden(t(veraltet ? "neue_fassung.veraltet" : "fehler.allgemein"), !veraltet);
    if (veraltet) setNeuerung(await laden());
  }

  const gruppen = [
    { art: "neu", hilfe: null, liste: neuerung.neu.map((x) => ({ ...x, eigene: false })) },
    { art: "geaendert", hilfe: null, liste: neuerung.geaendert },
    { art: "entfernt", hilfe: t("neue_fassung.entfernt_hilfe"), liste: neuerung.entfernt.map((x) => ({ ...x, eigene: false })) },
  ] as const;

  return (
    <section className="hinweiskarte neue-fassung" aria-label={t("neue_fassung.titel")}>
      <h2>
        <Icon name="autorenew" groesse={18} />
        {t("neue_fassung.titel")}
      </h2>
      <span className="klein">{t("neue_fassung.text")}</span>
      {gruppen.map(
        (g) =>
          g.liste.length > 0 && (
            <details key={g.art} className="aufklapp" open={g.liste.length <= 5}>
              <summary>
                <Icon name="expand_more" />
                {t(`neue_fassung.${g.art}`, { n: String(g.liste.length) })}
              </summary>
              {g.hilfe && <span className="leise klein">{g.hilfe}</span>}
              <ul>
                {g.liste.map((x, i) => (
                  <li key={i}>
                    <span className="leise">{t(`neue_fassung.art.${x.art}`)}</span> {x.name}
                    {x.eigene && <span className="leise klein"> {t("neue_fassung.eigene")}</span>}
                  </li>
                ))}
              </ul>
            </details>
          ),
      )}
      <div className="knopfreihe">
        <button type="button" className="haupt" disabled={laeuft} onClick={() => void waehlen(neuerung.nr, true)}>
          {t("neue_fassung.uebernehmen")}
        </button>
        <button type="button" className="neben" disabled={laeuft} onClick={() => void waehlen(neuerung.nr, false)}>
          {t("neue_fassung.nicht_uebernehmen")}
        </button>
      </div>
    </section>
  );
}
