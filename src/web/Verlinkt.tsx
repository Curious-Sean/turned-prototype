import { createContext, useContext } from "react";
import type { Skizze, VerlinktVon } from "../shared/schemas";
import { useT } from "./sprache";

/**
 * Ticket 101: Was ein Klick in "Verlinkt von" tut, egal wo die Liste steht. Start stellt es bereit. Ticket 105: dazu
 * eine Skizze aus "Seite skizzieren" öffnen und von ihr aus ihre Seite im Viewer.
 */
export const VerlinktKontext = createContext<{
  notizOeffnen: (id: string) => void;
  skizzeOeffnen: (id: string) => void;
  seiteOeffnen: (seite: NonNullable<Skizze["seite"]>) => void;
  /** Ticket 204: öffnet die Session im Reiter "Mitschrift", wenn eine Mitschrift auf die Notiz zeigt. */
  mitschriftOeffnen: (sessionId: string) => void;
}>({ notizOeffnen: () => undefined, skizzeOeffnen: () => undefined, seiteOeffnen: () => undefined, mitschriftOeffnen: () => undefined });

/**
 * "Verlinkt von" bei einem Lernziel, in der Mitschrift und bei einer Seite im Viewer (Ticket 101, Regel "Links" in
 * 02-datenmodell.md). Aussehen wie unter der Notiz (Ticket 100). Ohne Links steht nichts da, damit nicht jede Zeile und
 * jede Seite einen leeren Abschnitt trägt.
 */
export function VerlinktVonAbschnitt(props: { liste: VerlinktVon | undefined }) {
  const t = useT();
  const { notizOeffnen, skizzeOeffnen, mitschriftOeffnen } = useContext(VerlinktKontext);
  if (!props.liste || props.liste.length === 0) return null;
  return (
    <section className="notiz-verlinkt" aria-label={t("notiz.verlinkt_von")}>
      <h2>{t("notiz.verlinkt_von")}</h2>
      <ul>
        {props.liste.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => {
                if (n.art === "skizze") skizzeOeffnen(n.id);
                else if (n.art === "mitschrift" && n.sessionId) mitschriftOeffnen(n.sessionId);
                else notizOeffnen(n.id);
              }}
            >
              {n.titel || t(n.art === "skizze" ? "skizze.unbenannt" : "notiz.unbenannt")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
