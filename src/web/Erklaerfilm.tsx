import { lazy, Suspense, useState } from "react";
import { useT } from "./sprache";
import { Turny } from "./Turny";
import { Icon } from "./Icon";

/** Der Film selbst, erst nach dem Klick geladen: Szenen und Bilder braucht kein gewöhnlicher Start der App. */
const Erklaerfilmspieler = lazy(() => import("./Erklaerfilmspieler"));

/**
 * Ticket 563, entschieden am 27.12.2026 vom Gründer: der Erklärfilm in der Begrüssung und zuoberst unter Hilfe. Zuerst
 * steht nur ein Vorschaubild da, der Film startet auf Klick. `ende`: Der Film ist durch, die Demo ist dran. Verschwindet
 * die Komponente, hält der Film an.
 */
export function Erklaerfilm(props: { ende: () => void }) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const vorschau = (
    <button
      type="button"
      className="film-vorschau"
      aria-label={t("film.titel")}
      onClick={() => {
        setOffen(true);
      }}
    >
      <Turny hoehe={104} />
      <span className="film-vorschau-text">
        <strong>{t("film.titel")}</strong>
        <span>{t("film.dauer")}</span>
      </span>
      <Icon name="play_circle" groesse={56} />
    </button>
  );
  return (
    <div className="film-rahmen">
      {offen ? (
        <Suspense fallback={vorschau}>
          <Erklaerfilmspieler ende={props.ende} />
        </Suspense>
      ) : (
        <section aria-label={t("film.titel")}>{vorschau}</section>
      )}
    </div>
  );
}
