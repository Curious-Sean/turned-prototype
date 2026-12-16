import { DEMO_ADRESSE } from "./Hilfe";
import { useT } from "./sprache";
import { Turny } from "./Turny";
import { Icon } from "./Icon";

/**
 * Ticket 41, entschieden vom Gründer am 14.12.2026: Turnys Begrüssung beim ersten Login, wie im Mockup. Statt "Diese
 * Website ist ein Mockup" steht der Prototyp-Hinweis, statt "Tour starten" der Knopf "Demo ansehen". Er öffnet das Mockup
 * als eigene Seite in einem neuen Reiter, wie "Demo-Tour" in der Hilfe. Beides, Demo ansehen und Schliessen, zählt als
 * gesehen: `gesehen` meldet es dem Server, danach erscheint die Begrüssung nicht mehr.
 */
export function Begruessung(props: { gesehen: () => void }) {
  const t = useT();
  return (
    <div className="begruessung-hintergrund">
      <div className="begruessung" role="dialog" aria-modal="true" aria-label={t("begruessung.titel")}>
        <div className="begruessung-kopf">
          <button
            type="button"
            className="begruessung-schliessen"
            title={t("einstellungen.schliessen")}
            aria-label={t("einstellungen.schliessen")}
            onClick={props.gesehen}
          >
            <Icon name="close" groesse={20} />
          </button>
        </div>
        <div className="begruessung-turny">
          <Turny hoehe={71} />
          <span className="begruessung-blase">{t("begruessung.turny")}</span>
        </div>
        <p>{t("begruessung.hinweis")}</p>
        <div className="begruessung-fuss">
          <span>{t("begruessung.spaeter")}</span>
          <a href={DEMO_ADRESSE} target="_blank" rel="noopener" onClick={props.gesehen}>
            {t("begruessung.demo")}
          </a>
        </div>
      </div>
    </div>
  );
}
