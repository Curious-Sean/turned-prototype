import type { SessionNachricht } from "../shared/schemas";
import { useT } from "./sprache";

/** Ab so vielen Nachrichten der Person erscheint die Leiste, wie im Chat von DeepTutor 1.7. */
const AB_NACHRICHTEN = 3;
/** So viele Wörter zeigt ein Strich von seiner Nachricht. */
const WOERTER = 8;

/** Die ersten Wörter einer Nachricht, mit "…", wenn sie länger ist. */
function anfang(text: string): string {
  const woerter = text.trim().split(/\s+/);
  return woerter.length > WOERTER ? `${woerter.slice(0, WOERTER).join(" ")} …` : woerter.join(" ");
}

/**
 * Ticket 78: Am linken Rand des Gesprächs ein kurzer Strich pro Nachricht der Person. So findet sie in langen Sessions
 * zu ihren Fragen zurück, ohne zu scrollen. Vorbild ist die Leiste im Chat von DeepTutor (HKUDS/DeepTutor, Version 1.7).
 * Fährt die Maus über einen Strich oder steht der Fokus der Tastatur darauf, zeigt er die ersten Wörter der
 * Nachricht. Ein Klick springt zu ihr.
 * Übersprungene Fragen zählen nicht, sie stehen im Gespräch als Systemzeile.
 */
export function Randleiste(props: { nachrichten: SessionNachricht[] }) {
  const t = useT();
  const eigene = props.nachrichten.filter((n) => n.rolle === "person" && !n.uebersprungen);
  if (eigene.length < AB_NACHRICHTEN) return null;
  return (
    <nav className="randleiste" aria-label={t("rand.leiste")}>
      {eigene.map((n) => (
        <button
          key={n.id}
          type="button"
          className="randstrich"
          aria-label={t("rand.strich", { anfang: anfang(n.text) })}
          onClick={() => {
            // Die Marke vor jeder Nachricht setzt das Gespräch, Ticket 104.
            document.getElementById(`nachricht-${n.id}`)?.scrollIntoView({ block: "start" });
          }}
        >
          <span className="randstrich-anfang" aria-hidden="true">
            {anfang(n.text)}
          </span>
        </button>
      ))}
    </nav>
  );
}
