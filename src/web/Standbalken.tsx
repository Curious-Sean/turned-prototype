import type { Stand } from "../shared/schemas";
import { useT } from "./sprache";

/**
 * Reihenfolge der Stände im Balken: wie im Mockup von "sitzt" bis "offen". "Gefestigt" (Ticket 271) und "ohne Hilfe
 * sofort" (Ticket 84) fehlen dort.
 */
const REIHENFOLGE: Stand[] = ["retained", "unaided", "selbst", "unaided_now", "hinted", "told", "wrong", "open"];

/**
 * Ticket 568: der eine Balken für die Stände der Lernziele, auf der Übersicht je Thema und auf der Themenseite je
 * Session. So hat ein Stand überall dieselbe Farbe, sie steht in stil.css, `.leiste-*`. Beim Überfahren nennt er Anzahl
 * und Name der Stände. `stumm`: Er steht in einem Knopf, der die Lernziele schon in Worten nennt.
 */
export function Standbalken(props: { staende: Partial<Record<Stand, number>>; stumm?: boolean }) {
  const t = useT();
  const teile = REIHENFOLGE.flatMap((stand) => {
    const anzahl = props.staende[stand] ?? 0;
    return anzahl > 0 ? [{ stand, anzahl }] : [];
  });
  const text = teile.map(({ stand, anzahl }) => `${String(anzahl)} ${t(`stand.${stand}`)}`).join(", ");
  return (
    <span className="standbalken" title={text || undefined} {...(props.stumm ? { "aria-hidden": true } : { role: "img", "aria-label": text })}>
      {teile.map(({ stand, anzahl }) => (
        <span key={stand} className={`leiste-${stand}`} style={{ flex: anzahl }} />
      ))}
    </span>
  );
}
