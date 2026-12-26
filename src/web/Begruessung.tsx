import { useEscape } from "./escape";
import { useT } from "./sprache";
import { Turny } from "./Turny";
import { Icon } from "./Icon";
import { demoStarten } from "./Demo";

/**
 * Ticket 41, entschieden vom Gründer am 14.12.2026: Turnys Begrüssung beim ersten Login, wie im Mockup. Statt "Diese
 * Website ist ein Mockup" steht der Prototyp-Hinweis, statt "Tour starten" der Knopf "Demo ansehen". Er öffnet das Mockup
 * als eigene Seite in einem neuen Reiter, wie "Demo-Tour" in der Hilfe. Beides, Demo ansehen und Schliessen, zählt als
 * gesehen: `gesehen` meldet es dem Server, danach erscheint die Begrüssung nicht mehr.
 *
 * Ticket 315, entschieden vom Gründer am 21.12.2026: Tour und "Demo ansehen" entfallen. "Los geht's" schliesst die
 * Begrüssung, danach zeigen Hinweise jede Stelle beim ersten Anblick.
 *
 * Ticket 322, Rückmeldung des Gründers vom 21.12.2026: Willkommensfenster wie `tourWelcome` im Mockup, mit zwei Knöpfen.
 * "Hinweise zeigen" lässt die Hinweise an, "Selbst umschauen" schaltet sie aus. Das Kreuz schliesst nur und lässt die
 * Hinweise, wie sie sind. Darunter steht klein, wo die Hinweise später zu finden sind.
 *
 * Ticket 493, entschieden am 25.12.2026 vom Gründer: Die Knöpfe heissen "Demo starten" und "Selbst umschauen". "Selbst
 * umschauen" schaltet die Hinweise nicht mehr aus, das geht auf jeder Hinweiskarte und in der Hilfe.
 */
export function Begruessung(props: { gesehen: () => void }) {
  const t = useT();
  // Escape trifft nichts unter diesem Fenster, etwa Turnys laufende Antwort.
  useEscape(true, () => undefined);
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
          <button
            type="button"
            className="begruessung-selbst"
            onClick={props.gesehen}
          >
            {t("begruessung.selbst")}
          </button>
          <button
            type="button"
            className="begruessung-starten"
            onClick={() => {
              demoStarten();
              props.gesehen();
            }}
          >
            {t("begruessung.starten")}
          </button>
        </div>
        <span className="begruessung-spaeter">{t("begruessung.spaeter")}</span>
      </div>
    </div>
  );
}
