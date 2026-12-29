import { useCallback, useEffect, useState } from "react";
import type { Ich } from "../shared/schemas";
import { AblaufFenster } from "./Ablaeufe";
import { abmelden, einstellungenAendern, ichLaden } from "./api";
import { einstellungenAus } from "./Einstellungen";
import { Einrichten } from "./Einrichten";
import { Einladungsseite } from "./Einladung";
import { ErsterLogin } from "./ErsterLogin";
import { Ladebild } from "./Ladebild";
import { Login } from "./Login";
import { Modellseite } from "./Modellseite";
import { SpracheAnbieter, useSprache, useT } from "./sprache";
import { Start } from "./Start";
import { ZustimmungNachholen } from "./ZustimmungNachholen";

type Zustand = { art: "laedt" } | { art: "abgemeldet" } | { art: "angemeldet"; ich: Ich } | { art: "fehler" };

export function App() {
  // Ticket 235: Turny tanzt, bis die Seite weiss, wer angemeldet ist.
  const [geladen, setGeladen] = useState(false);
  const fertig = useCallback(() => {
    setGeladen(true);
  }, []);
  return (
    <SpracheAnbieter>
      <Ansicht geladen={fertig} />
      <Ladebild geladen={geladen} />
    </SpracheAnbieter>
  );
}

function Ansicht(props: { geladen: () => void }) {
  const t = useT();
  const { aendern: spracheAendern } = useSprache();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });
  /** Ticket 39: Nach dem Bestätigen einer Einladung öffnet die Übersicht gleich die Seite "Streak" mit den Freunden. */
  const [zuFreunden, setZuFreunden] = useState(false);
  // Ticket 42: ein angeklickter Link zu einem E-Learning. Wer abgemeldet ist, meldet sich erst an. Die Adresse geht danach
  // zurück auf "/", der Link steht im Dialog "Link öffnen".
  const [eLearningLink] = useState(() => (window.location.pathname.startsWith("/e/") ? window.location.href : null));

  // Ticket 678: Die Desktop-App öffnet Turned so nach dem Anlegen des Kontos und nach "Passwort vergessen".
  const [startpasswort, setStartpasswort] = useState(() => new URLSearchParams(window.location.search).has("startpasswort"));

  const neuLaden = useCallback(async () => {
    const ergebnis = await ichLaden();
    if (ergebnis.ok) {
      spracheAendern(ergebnis.wert.sprache);
      setZustand({ art: "angemeldet", ich: ergebnis.wert });
    } else {
      setZustand(ergebnis.status === 401 ? { art: "abgemeldet" } : { art: "fehler" });
    }
  }, [spracheAendern]);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  const { geladen } = props;
  useEffect(() => {
    if (zustand.art !== "laedt") geladen();
  }, [zustand.art, geladen]);

  switch (zustand.art) {
    case "laedt":
      return <p className="mitte leise">{t("app.laedt")}</p>;
    case "fehler":
      return <p className="mitte fehler">{t("fehler.allgemein")}</p>;
    case "abgemeldet":
      return <Login startpasswort={startpasswort} angemeldet={() => void neuLaden()} />;
    case "angemeldet":
      if (zustand.ich.mussPasswortWechseln) {
        return (
          <ErsterLogin
            offen={zustand.ich.offeneZustimmungen}
            zurueckgesetztAm={zustand.ich.passwortZurueckgesetztAm}
            erledigt={() => {
              setStartpasswort(false);
              if (startpasswort) window.history.replaceState(null, "", "/");
              void neuLaden();
            }}
          />
        );
      }
      // Neue Textfassung: nur zustimmen, das eigene Passwort bleibt.
      if (zustand.ich.offeneZustimmungen.length > 0) {
        return <ZustimmungNachholen offen={zustand.ich.offeneZustimmungen} erledigt={() => void neuLaden()} />;
      }
      // Die Seite "Modelle" hat eine eigene Adresse, damit der Server sie allen ausser dem Administrator mit 403 verweigert.
      if (window.location.pathname === "/admin") return <Modellseite />;
      // Ticket 39: ein Einladungslink. Wer abgemeldet ist, meldet sich erst an und landet dann hier.
      if (window.location.pathname.startsWith("/einladung/")) {
        return (
          <Einladungsseite
            token={decodeURIComponent(window.location.pathname.slice("/einladung/".length))}
            fertig={(bestaetigt) => {
              window.history.replaceState(null, "", "/");
              setZuFreunden(bestaetigt);
              void neuLaden();
            }}
          />
        );
      }
      return (
        <>
          <Start
            benutzername={zustand.ich.benutzername}
            hintergrund={zustand.ich.hintergrund}
            administrator={zustand.ich.administrator}
            zuFreunden={zuFreunden}
            {...(eLearningLink === null ? {} : { eLearningLink })}
            einstellungen={einstellungenAus(zustand.ich)}
            vorlagen={zustand.ich.vorlagen}
            kontoGeloescht={() => {
              setZustand({ art: "abgemeldet" });
            }}
            abmelden={() => {
              void abmelden().then(() => {
                setZustand({ art: "abgemeldet" });
              });
            }}
          />
          {/* Ticket 41: Turnys Begrüssung, ohne Modell zuerst das Verbinden (Ticket 610), bis die Person sie gesehen oder geschlossen hat. Gespeichert wird auf dem Server. */}
          {!zustand.ich.begruessungGesehen && (
            <Einrichten
              administrator={zustand.ich.administrator}
              verwaltungGewaehlt={(anzeigen) => {
                setZustand({ art: "angemeldet", ich: { ...zustand.ich, verwaltungAnzeigen: anzeigen } });
                void einstellungenAendern({ verwaltungAnzeigen: anzeigen });
              }}
              gesehen={() => {
                setZustand({ art: "angemeldet", ich: { ...zustand.ich, begruessungGesehen: true } });
                void einstellungenAendern({ begruessungGesehen: true });
              }}
            />
          )}
          <AblaufFenster />
        </>
      );
  }
}
