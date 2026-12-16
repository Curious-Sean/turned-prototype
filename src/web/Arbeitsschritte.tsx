import { useState } from "react";
import type { Arbeitsschritt, BelegDokument } from "../shared/schemas";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Ticket 77: Turnys Arbeitsschritte hinter einer eingeklappten Zeile. Während Turny antwortet, ist die Zeile "Turny
 * schreibt …", danach steht sie an der Antwort. Ein Klick klappt auf, ein zweiter wieder zu. Eingeklappt ist der
 * Standard, auch nach neuem Laden der Seite: Der Zustand liegt nur hier.
 */
export function Arbeitsschritte(props: {
  schritte: Arbeitsschritt[];
  /** Turny antwortet gerade: Die Zeile heisst "Turny schreibt …". */
  laufend: boolean;
  /** Für den Namen hinter einem Kürzel wie D1. Ohne Treffer steht das Kürzel. */
  dokumente: BelegDokument[];
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const zeile = props.laufend ? t("turny.schreibt") : t("arbeitsschritte.zeile", { n: String(props.schritte.length) });
  if (props.schritte.length === 0) return props.laufend ? <p className="leise">{zeile}</p> : null;
  return (
    <div className="arbeitsschritte">
      <button
        type="button"
        className="arbeitsschritte-zeile"
        aria-expanded={offen}
        onClick={() => {
          setOffen((o) => !o);
        }}
      >
        <Icon name={offen ? "expand_more" : "chevron_right"} groesse={16} />
        {zeile}
      </button>
      {offen && (
        <ol className="arbeitsschritte-liste">
          {props.schritte.map((s, i) => (
            <li key={i}>{schrittText(s)}</li>
          ))}
        </ol>
      )}
    </div>
  );

  function schrittText(s: Arbeitsschritt) {
    switch (s.art) {
      case "suche":
        return t("arbeitsschritte.suche", { anfrage: s.anfrage, n: String(s.treffer) });
      case "seiten": {
        const name = props.dokumente.find((d) => d.kurz === s.dokument)?.dateiname ?? s.dokument;
        const seiten = s.von === s.bis ? String(s.von) : `${String(s.von)}–${String(s.bis)}`;
        return t("arbeitsschritte.seiten", { dokument: name, seiten });
      }
      case "reasoning":
        return (
          <>
            <span className="leise">{t("arbeitsschritte.reasoning")}</span>
            <span className="arbeitsschritte-reasoning">{s.text}</span>
          </>
        );
    }
  }
}
