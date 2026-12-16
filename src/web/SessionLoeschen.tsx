import { useState } from "react";
import type { SessionLoeschenWahl, SessionUmfang } from "../shared/schemas";
import { sessionLoeschen, sessionUmfangLaden } from "./api";
import { Loeschen } from "./Loeschen";
import { useT } from "./sprache";

const WAEHLBAR = ["dokumente", "mitschrift", "fehler"] as const;

/**
 * Ticket 198: "Löschen" in der Session (02-datenmodell.md, Regel "Papierkorb"), wie "Löschen" auf der Themenseite. Die
 * Rückfrage sagt, dass Gespräch und Plan immer mitgehen und Karteikarten und Lernziele bleiben, und bietet Dokumente,
 * Mitschrift und "Meine Fehler" zur Wahl, nichts vorangekreuzt. Was die Session nicht hat, steht nicht zur Wahl.
 */
export function SessionLoeschen(props: { id: string; geloescht: () => void }) {
  const t = useT();
  const [umfang, setUmfang] = useState<SessionUmfang | null>(null);
  const [wahl, setWahl] = useState<SessionLoeschenWahl>({
    dokumente: false,
    mitschrift: false,
    fehler: false,
  });
  const zurWahl = WAEHLBAR.filter((art) => (umfang?.[art] ?? 0) > 0);

  return (
    <Loeschen
      frage="session.loeschen_frage"
      geoeffnet={() => {
        void sessionUmfangLaden(props.id).then((e) => {
          if (e.ok) setUmfang(e.wert);
        });
      }}
      loeschen={() => sessionLoeschen(props.id, wahl)}
      geloescht={props.geloescht}
    >
      {zurWahl.length > 0 && (
        <fieldset className="loeschen-wahl klein">
          <legend>{t("session.loeschen_mit")}</legend>
          {zurWahl.map((art) => (
            <label key={art}>
              <input
                type="checkbox"
                checked={wahl[art]}
                onChange={(e) => {
                  setWahl((w) => ({ ...w, [art]: e.target.checked }));
                }}
              />
              {t(`session.loeschen_${art}`, { n: String(umfang?.[art] ?? 0) })}
            </label>
          ))}
        </fieldset>
      )}
    </Loeschen>
  );
}
