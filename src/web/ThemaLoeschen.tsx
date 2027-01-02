import { useEffect, useState } from "react";
import type { ThemaLoeschenWahl, ThemaUmfang } from "../shared/schemas";
import { themaLoeschen, themaUmfangLaden } from "./api";
import { Loeschen, LoeschenRueckfrage } from "./Loeschen";
import { useT } from "./sprache";

const WAEHLBAR = ["sessions", "dokumente", "notizen"] as const;

/**
 * Ticket 190: "Löschen" auf der Themenseite (02-datenmodell.md, Regel "Papierkorb"). Die Rückfrage nennt, wie viele
 * Lernziele, Termine und Karteikarten immer mitgehen, und bietet Sessions, Dokumente und Notizen zur Wahl, nichts
 * vorangekreuzt. Abgewählt kommen sie unter "Nicht zugeordnet". Was das Thema nicht hat, steht nicht zur Wahl.
 */
export function ThemaLoeschen(props: { id: string; geloescht: () => void }) {
  const r = useRueckfrage(props.id);
  return (
    <Loeschen nurIcon frage="thema.loeschen_frage" werte={r.werte} geoeffnet={r.laden} loeschen={r.loeschen} geloescht={props.geloescht}>
      {r.auswahl}
    </Loeschen>
  );
}

/** Ticket 576: dieselbe Rückfrage unter der Zeile eines Themas in der Seitenleiste, geöffnet aus dem Menü der drei Punkte. */
export function ThemaLoeschenFrage(props: { id: string; abbrechen: () => void; geloescht: () => void }) {
  const r = useRueckfrage(props.id);
  useEffect(r.laden, [props.id]);
  return (
    <LoeschenRueckfrage frage="thema.loeschen_frage" werte={r.werte} abbrechen={props.abbrechen} loeschen={r.loeschen} geloescht={props.geloescht}>
      {r.auswahl}
    </LoeschenRueckfrage>
  );
}

/** Was mit dem Thema in den Papierkorb geht: die Zahlen der Rückfrage und die Wahl der Person. */
function useRueckfrage(id: string) {
  const t = useT();
  const [umfang, setUmfang] = useState<ThemaUmfang | null>(null);
  const [wahl, setWahl] = useState<ThemaLoeschenWahl>({ sessions: false, dokumente: false, notizen: false });
  const zurWahl = WAEHLBAR.filter((art) => (umfang?.[art] ?? 0) > 0);
  const geteilte = umfang?.geteilteDokumente ?? 0;
  return {
    werte: {
      lernziele: String(umfang?.lernziele ?? "…"),
      termine: String(umfang?.termine ?? "…"),
      karten: String(umfang?.karteikarten ?? "…"),
    },
    laden: () => {
      void themaUmfangLaden(id).then((e) => {
        if (e.ok) setUmfang(e.wert);
      });
    },
    loeschen: () => themaLoeschen(id, wahl),
    auswahl: (
      <>
        {geteilte > 0 && <p className="klein">{t("thema.loeschen_geteilt", { n: String(geteilte) })}</p>}
        {zurWahl.length > 0 && (
          <fieldset className="loeschen-wahl klein">
            <legend>{t("thema.loeschen_mit")}</legend>
            {zurWahl.map((art) => (
              <label key={art}>
                <input
                  type="checkbox"
                  checked={wahl[art]}
                  onChange={(e) => {
                    setWahl((w) => ({ ...w, [art]: e.target.checked }));
                  }}
                />
                {t(`thema.loeschen_${art}`, { n: String(umfang?.[art] ?? 0) })}
              </label>
            ))}
          </fieldset>
        )}
      </>
    ),
  };
}
