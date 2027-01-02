import { useEffect, useState } from "react";
import type { SessionLoeschenWahl, SessionUmfang } from "../shared/schemas";
import { sessionLoeschen, sessionUmfangLaden } from "./api";
import { Loeschen, LoeschenRueckfrage } from "./Loeschen";
import { useT } from "./sprache";

const WAEHLBAR = ["dokumente", "mitschrift", "fehler"] as const;

export const NICHTS_MITNEHMEN: SessionLoeschenWahl = { dokumente: false, mitschrift: false, fehler: false };

/**
 * Ticket 198: "Löschen" in der Session (02-datenmodell.md, Regel "Papierkorb"), wie "Löschen" auf der Themenseite. Die
 * Rückfrage sagt, dass Gespräch und Plan immer mitgehen und Karteikarten und Lernziele bleiben, und bietet Dokumente,
 * Mitschrift und "Meine Fehler" zur Wahl, nichts vorangekreuzt. Was die Session nicht hat, steht nicht zur Wahl.
 */
export function SessionLoeschen(props: { id: string; geloescht: () => void }) {
  const [wahl, setWahl] = useState(NICHTS_MITNEHMEN);
  return (
    <Loeschen nurIcon frage="session.loeschen_frage" loeschen={() => sessionLoeschen(props.id, wahl)} geloescht={props.geloescht}>
      <SessionMitnehmen ids={[props.id]} wahl={wahl} setWahl={setWahl} />
    </Loeschen>
  );
}

/** Ticket 516: dieselbe Rückfrage unter der Zeile einer Session in der Seitenleiste, geöffnet aus dem Menü der drei Punkte. */
export function SessionLoeschenFrage(props: { id: string; abbrechen: () => void; geloescht: () => void }) {
  const [wahl, setWahl] = useState(NICHTS_MITNEHMEN);
  return (
    <LoeschenRueckfrage
      frage="session.loeschen_frage"
      abbrechen={props.abbrechen}
      loeschen={() => sessionLoeschen(props.id, wahl)}
      geloescht={props.geloescht}
    >
      <SessionMitnehmen ids={[props.id]} wahl={wahl} setWahl={setWahl} />
    </LoeschenRueckfrage>
  );
}

/**
 * Was mit der Session in den Papierkorb geht. Liest beim Öffnen der Rückfrage, was die Session hat, bei mehreren
 * zusammengezählt (Ticket 793).
 */
export function SessionMitnehmen(props: { ids: string[]; wahl: SessionLoeschenWahl; setWahl: (wahl: SessionLoeschenWahl) => void }) {
  const t = useT();
  const [umfang, setUmfang] = useState<SessionUmfang | null>(null);
  const ids = props.ids.join(",");
  useEffect(() => {
    let aktuell = true;
    void Promise.all(ids.split(",").map(sessionUmfangLaden)).then((ergebnisse) => {
      if (!aktuell) return;
      const summe: SessionUmfang = { dokumente: 0, mitschrift: 0, fehler: 0 };
      for (const e of ergebnisse) if (e.ok) for (const art of WAEHLBAR) summe[art] += e.wert[art];
      setUmfang(summe);
    });
    return () => {
      aktuell = false;
    };
  }, [ids]);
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
