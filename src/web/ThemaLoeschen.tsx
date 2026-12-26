import { useState } from "react";
import type { ThemaLoeschenWahl, ThemaUmfang } from "../shared/schemas";
import { themaLoeschen, themaUmfangLaden } from "./api";
import { Loeschen } from "./Loeschen";
import { useT } from "./sprache";

const WAEHLBAR = ["sessions", "dokumente", "notizen"] as const;

/**
 * Ticket 190: "Löschen" auf der Themenseite (02-datenmodell.md, Regel "Papierkorb"). Die Rückfrage nennt, wie viele
 * Lernziele, Termine und Karteikarten immer mitgehen, und bietet Sessions, Dokumente und Notizen zur Wahl, nichts
 * vorangekreuzt. Abgewählt kommen sie unter "Nicht zugeordnet". Was das Thema nicht hat, steht nicht zur Wahl.
 */
export function ThemaLoeschen(props: { id: string; geloescht: () => void }) {
  const t = useT();
  const [umfang, setUmfang] = useState<ThemaUmfang | null>(null);
  const [wahl, setWahl] = useState<ThemaLoeschenWahl>({ sessions: false, dokumente: false, notizen: false });
  const zurWahl = WAEHLBAR.filter((art) => (umfang?.[art] ?? 0) > 0);

  return (
    <Loeschen
      nurIcon
      frage="thema.loeschen_frage"
      werte={{
        lernziele: String(umfang?.lernziele ?? "…"),
        termine: String(umfang?.termine ?? "…"),
        karten: String(umfang?.karteikarten ?? "…"),
      }}
      geoeffnet={() => {
        void themaUmfangLaden(props.id).then((e) => {
          if (e.ok) setUmfang(e.wert);
        });
      }}
      loeschen={() => themaLoeschen(props.id, wahl)}
      geloescht={props.geloescht}
    >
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
    </Loeschen>
  );
}
