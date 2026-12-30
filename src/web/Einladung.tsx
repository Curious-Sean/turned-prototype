import { useT } from "./sprache";

/**
 * Ticket 698: die Seite hinter einem Einladungslink oder einem Link zu einem E-Learning. Die App hat nur ein Konto
 * (ADR 0016), darum steht hier wie bei jeder Attrappe, dass es die Funktion noch nicht gibt.
 */
export function Linkseite(props: { fertig: () => void }) {
  const t = useT();
  return (
    <main className="einladung-seite streak-karte">
      <p>{t("attrappe.hinweis")}</p>
      <div className="knoepfe">
        <button type="button" className="neben" onClick={props.fertig}>
          {t("freunde.zur_uebersicht")}
        </button>
      </div>
    </main>
  );
}
