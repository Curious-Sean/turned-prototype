import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/** So nah am Ende gilt die Ansicht noch als "ganz unten", in Pixeln. Startwert ohne Evidenz. */
const AM_ENDE_PX = 40;

/**
 * Ticket 185: Ein scrollbarer Bereich läuft mit neuem Inhalt mit, solange die Person ganz unten steht. Scrollt sie
 * hoch, bleibt er stehen, bis sie wieder unten ankommt oder `ansEnde` ruft. Der Bereich beobachtet seinen Inhalt
 * selbst, darum gilt das auch für Text, der Stück für Stück kommt, und für aufgeklappte Arbeitsschritte.
 * `rahmen` gehört an den scrollenden Bereich. `loslassen` hält die Ansicht an, etwa vor einem Sprung zu einer Nachricht.
 */
export function useAmEndeBleiben(): {
  rahmen: (element: HTMLElement | null) => void;
  amEnde: boolean;
  ansEnde: () => void;
  loslassen: () => void;
} {
  // Als Zustand statt als Ref: Der Bereich entsteht erst, wenn das Gespräch geladen ist, und der Effekt muss dann laufen.
  const [r, setR] = useState<HTMLElement | null>(null);
  const folgt = useRef(true);
  const [amEnde, setAmEnde] = useState(true);

  const setzen = useCallback((wert: boolean) => {
    folgt.current = wert;
    setAmEnde(wert);
  }, []);

  useEffect(() => {
    if (!r) return;
    const beimScrollen = () => {
      setzen(r.scrollHeight - r.scrollTop - r.clientHeight <= AM_ENDE_PX);
    };
    const beimInhalt = () => {
      if (folgt.current) r.scrollTop = r.scrollHeight;
      else beimScrollen();
    };
    r.addEventListener("scroll", beimScrollen, { passive: true });
    const beobachter = new MutationObserver(beimInhalt);
    beobachter.observe(r, { childList: true, subtree: true, characterData: true });
    beimInhalt();
    return () => {
      r.removeEventListener("scroll", beimScrollen);
      beobachter.disconnect();
    };
  }, [r, setzen]);

  const ansEnde = useCallback(() => {
    if (r) r.scrollTop = r.scrollHeight;
    setzen(true);
  }, [r, setzen]);
  const loslassen = useCallback(() => {
    setzen(false);
  }, [setzen]);

  return { rahmen: setR, amEnde, ansEnde, loslassen };
}

/** Der Pfeil ans Ende, unten im scrollenden Bereich. Er steht nur da, wenn die Person nicht ganz unten ist. */
export function AnsEndeKnopf(props: { sichtbar: boolean; ansEnde: () => void }) {
  const t = useT();
  if (!props.sichtbar) return null;
  return (
    <div className="ans-ende">
      <button type="button" title={t("gespraech.ans_ende")} aria-label={t("gespraech.ans_ende")} onClick={props.ansEnde}>
        <Icon name="arrow_downward" groesse={18} />
      </button>
    </div>
  );
}
