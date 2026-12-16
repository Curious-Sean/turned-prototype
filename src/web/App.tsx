import { useCallback, useEffect, useState } from "react";
import type { Ich } from "../shared/schemas";
import { abmelden, einstellungenAendern, ichLaden } from "./api";
import { Begruessung } from "./Begruessung";
import { einstellungenAus } from "./Einstellungen";
import { Einladungsseite } from "./Einladung";
import { ErsterLogin } from "./ErsterLogin";
import { Login } from "./Login";
import { Modellseite } from "./Modellseite";
import { SpracheAnbieter, useSprache, useT } from "./sprache";
import { Start } from "./Start";
import { ZustimmungNachholen } from "./ZustimmungNachholen";

type Zustand = { art: "laedt" } | { art: "abgemeldet" } | { art: "angemeldet"; ich: Ich } | { art: "fehler" };

export function App() {
  return (
    <SpracheAnbieter>
      <Ansicht />
    </SpracheAnbieter>
  );
}

function Ansicht() {
  const t = useT();
  const { aendern: spracheAendern } = useSprache();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });
  /** Ticket 39: Nach dem Bestätigen einer Einladung öffnet die Übersicht gleich die Seite "Streak" mit den Freunden. */
  const [zuFreunden, setZuFreunden] = useState(false);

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

  switch (zustand.art) {
    case "laedt":
      return <p className="mitte leise">{t("app.laedt")}</p>;
    case "fehler":
      return <p className="mitte fehler">{t("fehler.allgemein")}</p>;
    case "abgemeldet":
      return <Login angemeldet={() => void neuLaden()} />;
    case "angemeldet":
      if (zustand.ich.mussPasswortWechseln) {
        return <ErsterLogin erledigt={() => void neuLaden()} />;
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
            einstellungen={einstellungenAus(zustand.ich)}
            kontoGeloescht={() => {
              setZustand({ art: "abgemeldet" });
            }}
            abmelden={() => {
              void abmelden().then(() => {
                setZustand({ art: "abgemeldet" });
              });
            }}
          />
          {/* Ticket 41: Turnys Begrüssung, bis die Person sie gesehen oder geschlossen hat. Gespeichert wird auf dem Server. */}
          {!zustand.ich.begruessungGesehen && (
            <Begruessung
              gesehen={() => {
                setZustand({ art: "angemeldet", ich: { ...zustand.ich, begruessungGesehen: true } });
                void einstellungenAendern({ begruessungGesehen: true });
              }}
            />
          )}
        </>
      );
  }
}
