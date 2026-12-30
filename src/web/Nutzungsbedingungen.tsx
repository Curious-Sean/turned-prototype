import { useId } from "react";
import { useT } from "./sprache";

const PUNKTE = ["prototyp", "ki", "dokumente", "anbieter", "inhalte", "lizenz"] as const;

/**
 * Ticket 644: der volle Wortlaut der Nutzungsbedingungen. Er steht beim ersten Start hinter dem Link im Kästchen und
 * danach auf der Seite "Transparenz und Datenschutz". Ändert er sich, bekommt `ZUSTIMMUNGSFASSUNG` ein neues Datum.
 */
export function Nutzungsbedingungen() {
  const t = useT();
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{t("nutzungsbedingungen.titel")}</h2>
      <ul>
        {PUNKTE.map((p) => (
          <li key={p}>{t(`nutzungsbedingungen.${p}`)}</li>
        ))}
      </ul>
    </section>
  );
}
