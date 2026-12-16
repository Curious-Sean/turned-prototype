// Ticket 154: das Lesezeichen an der Abfragefrage, im Gespräch und auf der Karte "Wiederholung:" (03-lernablauf.md,
// "Karteikarten"). Ein Klick speichert die Frage als Karteikarte, ein zweiter nimmt das zurück.
import { lesezeichenSetzen, lesezeichenZuruecknehmen } from "./api";
import { Fehlermeldung } from "./Meldefenster";
import { useSpeicherUmschalter, ZuruecknehmenFrage } from "./Speicherumschalter";
import { useT } from "./sprache";

export function Lesezeichen(props: { versuchId: string; gesetzt: boolean }) {
  const t = useT();
  const u = useSpeicherUmschalter<true>(
    props.gesetzt ? true : null,
    () => lesezeichenSetzen(props.versuchId),
    (bestaetigt) => lesezeichenZuruecknehmen(props.versuchId, bestaetigt),
  );
  const gesetzt = u.gespeichert !== null;
  const titel = t(gesetzt ? "lesezeichen.gesetzt" : "lesezeichen.setzen");
  return (
    <span className="lesezeichen">
      <button
        type="button"
        className={gesetzt ? "lesezeichen-knopf an" : "lesezeichen-knopf"}
        aria-pressed={gesetzt}
        aria-label={t("lesezeichen.setzen")}
        title={titel}
        disabled={u.laeuft}
        onClick={() => {
          if (gesetzt) u.aus(false);
          else u.an();
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 1.5h8v13l-4-3-4 3z" fill={gesetzt ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      </button>
      {u.fehler && <Fehlermeldung als="span" text={t(u.fehler === "speichern" ? "lesezeichen.fehler" : "speichern.zuruecknehmen_fehler")} />}
      {u.warnung && (
        <ZuruecknehmenFrage
          text={t("lesezeichen.zuruecknehmen_frage")}
          laeuft={u.laeuft}
          abbrechen={u.abbrechen}
          loeschen={() => {
            u.aus(true);
          }}
        />
      )}
    </span>
  );
}
