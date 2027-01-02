import { useState } from "react";
import { inhalteFiltern } from "../shared/inhalte-suche";
import type { InhaltEintrag, TagebuchArt } from "../shared/schemas";
import { inPapierkorbLegen } from "./api";
import { Loeschen } from "./Loeschen";
import { Kaestchen } from "./Mehrfachauswahl";
import { useSprache, useT } from "./sprache";
import { mitTagebuchTitel } from "./Tagebuch";

/**
 * Inhalte, Tagebuch (Ticket 582): die Rückblicke, neueste zuerst, umschaltbar zwischen Tagen und Wochen. Die Suche
 * findet auch Wochentag, Datum, Nummer der Woche und Stufe.
 */
export function Tagebuchliste(props: { name: string; eintraege: InhaltEintrag[]; anfrage: string; oeffnen: (eintrag: InhaltEintrag) => void; geloescht: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [art, setArt] = useState<TagebuchArt>("tag");
  const mitTitel = props.eintraege.map((e) => mitTagebuchTitel(t, sprache, e));
  const gefunden = inhalteFiltern(mitTitel, props.anfrage).filter((e) => e.tagebuch?.art === art);
  return (
    <>
      <div className="inhalte-reiter tagebuch-reiter" role="group" aria-label={t("tagebuch.ansicht")}>
        {(["tag", "woche"] as const).map((a) => (
          <button
            key={a}
            type="button"
            className={a === art ? "an" : ""}
            aria-pressed={a === art}
            onClick={() => {
              setArt(a);
            }}
          >
            {t("inhalte.reiter", {
              name: t(a === "tag" ? "tagebuch.tage" : "tagebuch.wochen"),
              anzahl: String(mitTitel.filter((e) => e.tagebuch?.art === a).length),
            })}
          </button>
        ))}
      </div>
      {gefunden.length === 0 ? (
        <p className="leise">{t(mitTitel.some((e) => e.tagebuch?.art === art) ? "inhalte.nichts" : art === "tag" ? "tagebuch.keine_tage" : "tagebuch.keine_wochen")}</p>
      ) : (
        <ul className="inhalte-liste" aria-label={props.name}>
          {gefunden.map((e) => (
            <li key={e.id}>
              <Kaestchen id={e.id} name={e.titel} />
              <button
                type="button"
                onClick={() => {
                  props.oeffnen(e);
                }}
              >
                <span className="inhalte-liste-titel">{e.titel}</span>
                {e.text !== "" && <span className="inhalte-liste-text">{e.text.replace(/\s+/g, " ")}</span>}
              </button>
              <Loeschen nurIcon frage="tagebuch.loeschen_frage" loeschen={() => inPapierkorbLegen("tagebuch", e.id)} geloescht={props.geloescht} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
