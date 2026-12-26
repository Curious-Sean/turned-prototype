// Ticket 154: das Lesezeichen an der Abfragefrage, im Gespräch und auf der Karte "Wiederholung:" (03-lernablauf.md,
// "Karteikarten"). Ein Klick speichert die Frage als Karteikarte, ein zweiter nimmt das zurück.
import { useContext, useRef, useState } from "react";
import { lesezeichenSetzen, lesezeichenZuruecknehmen, type Ergebnis } from "./api";
import { Fehlermeldung } from "./Meldefenster";
import { ZuordnenKontext } from "./SessionZuordnen";
import { useSpeicherUmschalter, ZuruecknehmenFrage } from "./Speicherumschalter";
import { useT } from "./sprache";

export function Lesezeichen(props: { versuchId: string; gesetzt: boolean }) {
  return (
    <KarteUmschalter
      gesetzt={props.gesetzt}
      setzen={() => lesezeichenSetzen(props.versuchId)}
      zuruecknehmen={(bestaetigt) => lesezeichenZuruecknehmen(props.versuchId, bestaetigt)}
    />
  );
}

/** Der Umschalter "Als Karteikarte speichern". `beschriftet`: als Knopf mit Text, so unter "Meine Fehler" (Ticket 488). */
export function KarteUmschalter(props: {
  gesetzt: boolean;
  setzen: () => Promise<Ergebnis<true>>;
  zuruecknehmen: (bestaetigt: boolean) => Promise<Ergebnis<null>>;
  beschriftet?: boolean;
  gesperrt?: boolean;
}) {
  const t = useT();
  const u = useSpeicherUmschalter<true>(props.gesetzt ? true : null, props.setzen, props.zuruecknehmen);
  const gesetzt = u.gespeichert !== null;
  const knopf = useRef<HTMLButtonElement>(null);
  // Ticket 503: Der Hinweis steht nur nach dem Klick, nicht an früher gespeicherten Karten.
  const zuordnen = useContext(ZuordnenKontext);
  const [geklickt, setGeklickt] = useState(false);
  const titel = t(gesetzt ? "lesezeichen.gesetzt" : "lesezeichen.setzen");
  return (
    <span className="lesezeichen">
      <button
        ref={knopf}
        type="button"
        className={`${props.beschriftet ? "neben" : "lesezeichen-knopf"}${gesetzt ? " an" : ""}`}
        aria-pressed={gesetzt}
        aria-label={t("lesezeichen.setzen")}
        title={titel}
        disabled={props.gesperrt}
        // Nicht `disabled`: Der Knopf verlöre sonst beim Speichern den Tastaturfokus (Ticket 503).
        aria-disabled={u.laeuft}
        onClick={() => {
          if (u.laeuft) return;
          if (gesetzt) u.aus(false);
          else {
            setGeklickt(true);
            u.an();
          }
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 1.5h8v13l-4-3-4 3z" fill={gesetzt ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
        {props.beschriftet && t(gesetzt ? "lesezeichen.ist_gesetzt" : "lesezeichen.setzen")}
      </button>
      {zuordnen && (
        <span role="status" className="lesezeichen-hinweis">
          {geklickt && gesetzt && (
            <>
              {t("lesezeichen.gespeichert")}{" "}
              <button type="button" className="link" onClick={() => { zuordnen(knopf.current); }}>
                {t("lesezeichen.zuordnen")}
              </button>
            </>
          )}
        </span>
      )}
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
