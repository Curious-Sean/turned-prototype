import type { Schluessel } from "../shared/woerterbuch";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/** Das kurze Ziel, das neben dem Pfeil steht. Den ganzen Satz lesen Vorleseprogramme. */
const ZIEL_KURZ = {
  "thema.zurueck": "zurueck.uebersicht",
  "profil.zurueck": "zurueck.uebersicht",
  "dokument.zurueck": "zurueck.thema",
  "profil.xp_zurueck": "zurueck.profil",
} as const satisfies Partial<Record<Schluessel, Schluessel>>;

export type ZurueckZiel = keyof typeof ZIEL_KURZ;

/** Ticket 599, entschieden am 27.12.2026 vom Gründer: eine kleine Zeile über dem Titel, die eine Ansicht verlässt. */
export function Zurueck(props: { ziel: ZurueckZiel; zurueck: () => void }) {
  const t = useT();
  return (
    <button type="button" className="zurueck-zeile" onClick={props.zurueck} aria-label={t(props.ziel)}>
      <Icon name="arrow_back" groesse={16} />
      {t(ZIEL_KURZ[props.ziel])}
    </button>
  );
}

/** Im Viewer ist der Kopf eine schmale Leiste. Dort steht nur der Pfeil, das Ziel nennt der Tooltip. */
export function ZurueckPfeil(props: { ziel: Schluessel; zurueck: () => void }) {
  const t = useT();
  return (
    <button type="button" className="symbol zurueck-pfeil" onClick={props.zurueck} title={t(props.ziel)} aria-label={t(props.ziel)}>
      <Icon name="arrow_back" groesse={20} />
    </button>
  );
}
