import { useEffect, useState } from "react";
import type { SessionLoeschenWahl, SessionUmfang } from "../shared/schemas";
import { sessionLoeschen, sessionUmfangLaden } from "./api";
import { Loeschen, LoeschenRueckfrage } from "./Loeschen";
import { useT } from "./sprache";

const WAEHLBAR = ["dokumente", "mitschrift", "fehler"] as const;

const NICHTS: SessionLoeschenWahl = { dokumente: false, mitschrift: false, fehler: false };

/**
 * Ticket 198: "Löschen" in der Session (02-datenmodell.md, Regel "Papierkorb"), wie "Löschen" auf der Themenseite. Die
 * Rückfrage sagt, dass Gespräch und Plan immer mitgehen und Karteikarten und Lernziele bleiben, und bietet Dokumente,
 * Mitschrift und "Meine Fehler" zur Wahl, nichts vorangekreuzt. Was die Session nicht hat, steht nicht zur Wahl.
 */
export function SessionLoeschen(props: { id: string; geloescht: () => void }) {
  const [wahl, setWahl] = useState(NICHTS);
  return (
    <Loeschen nurIcon frage="session.loeschen_frage" loeschen={() => sessionLoeschen(props.id, wahl)} geloescht={props.geloescht}>
      <Mitnehmen id={props.id} wahl={wahl} setWahl={setWahl} />
    </Loeschen>
  );
}

/** Ticket 516: dieselbe Rückfrage unter der Zeile einer Session in der Seitenleiste, geöffnet aus dem Menü der drei Punkte. */
export function SessionLoeschenFrage(props: { id: string; abbrechen: () => void; geloescht: () => void }) {
  const [wahl, setWahl] = useState(NICHTS);
  return (
    <LoeschenRueckfrage
      frage="session.loeschen_frage"
      abbrechen={props.abbrechen}
      loeschen={() => sessionLoeschen(props.id, wahl)}
      geloescht={props.geloescht}
    >
      <Mitnehmen id={props.id} wahl={wahl} setWahl={setWahl} />
    </LoeschenRueckfrage>
  );
}

/** Was mit der Session in den Papierkorb geht. Liest beim Öffnen der Rückfrage, was die Session hat. */
function Mitnehmen(props: { id: string; wahl: SessionLoeschenWahl; setWahl: (wahl: SessionLoeschenWahl) => void }) {
  const t = useT();
  const [umfang, setUmfang] = useState<SessionUmfang | null>(null);
  useEffect(() => {
    void sessionUmfangLaden(props.id).then((e) => {
      if (e.ok) setUmfang(e.wert);
    });
  }, [props.id]);
  const zurWahl = WAEHLBAR.filter((art) => (umfang?.[art] ?? 0) > 0);
  if (zurWahl.length === 0) return null;
  return (
    <fieldset className="loeschen-wahl klein">
      <legend>{t("session.loeschen_mit")}</legend>
      {zurWahl.map((art) => (
        <label key={art}>
          <input
            type="checkbox"
            checked={props.wahl[art]}
            onChange={(e) => {
              props.setWahl({ ...props.wahl, [art]: e.target.checked });
            }}
          />
          {t(`session.loeschen_${art}`, { n: String(umfang?.[art] ?? 0) })}
        </label>
      ))}
    </fieldset>
  );
}
