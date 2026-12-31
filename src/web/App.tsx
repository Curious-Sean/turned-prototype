import { useCallback, useEffect, useState } from "react";
import type { Ich } from "../shared/schemas";
import { AblaufFenster } from "./Ablaeufe";
import { einstellungenAendern, ichLaden } from "./api";
import { einstellungenAus } from "./Einstellungen";
import { Einrichten } from "./Einrichten";
import { Linkseite } from "./Einladung";
import { Ladebild } from "./Ladebild";
import { SpracheAnbieter, useSprache, useT } from "./sprache";
import { Start } from "./Start";
import { ZustimmungNachholen } from "./ZustimmungNachholen";
import { OhneLoginHinweis } from "./OhneLoginHinweis";
import { browserZuruecksetzen } from "./zuruecksetzen";

type Zustand = { art: "laedt" } | { art: "ohneZugang" } | { art: "da"; ich: Ich } | { art: "fehler" };

export function App() {
  // Ticket 235: Turny tanzt, bis die Seite das Konto kennt.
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

  const neuLaden = useCallback(async () => {
    const ergebnis = await ichLaden();
    if (ergebnis.ok) {
      spracheAendern(ergebnis.wert.sprache);
      setZustand({ art: "da", ich: ergebnis.wert });
    } else {
      setZustand(ergebnis.status === 401 ? { art: "ohneZugang" } : { art: "fehler" });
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
    // Ticket 696: Der Server kennt nur das Fenster der App.
    case "ohneZugang":
      return <p className="mitte">{t("app.nur_im_fenster")}</p>;
    case "da":
      // Beim ersten Start und nach einer neuen Textfassung.
      if (zustand.ich.offeneZustimmungen.length > 0) {
        return <ZustimmungNachholen offen={zustand.ich.offeneZustimmungen} ersterStart={!zustand.ich.begruessungGesehen} erledigt={() => void neuLaden()} />;
      }
      // Ticket 698: ein Einladungslink oder ein Link zu einem E-Learning.
      if (/^\/(einladung|e)\//.test(window.location.pathname)) {
        return (
          <Linkseite
            fertig={() => {
              window.history.replaceState(null, "", "/");
              void neuLaden();
            }}
          />
        );
      }
      return (
        <>
          <Start
            hintergrund={zustand.ich.hintergrund}
            einstellungen={einstellungenAus(zustand.ich)}
            theme={zustand.ich.theme}
            vorlagen={zustand.ich.vorlagen}
            kontoGeloescht={async () => {
              await browserZuruecksetzen(true);
              // Neu laden: Turned beginnt wieder mit dem ersten Start.
              window.location.assign("/");
            }}
          />
          {/* Ticket 41: Turnys Begrüssung, ohne Modell zuerst das Verbinden (Ticket 610), bis die Person sie gesehen oder geschlossen hat. Gespeichert wird auf dem Server. */}
          {!zustand.ich.begruessungGesehen && (
            <Einrichten
              gesehen={() => {
                setZustand({ art: "da", ich: { ...zustand.ich, begruessungGesehen: true } });
                void einstellungenAendern({ begruessungGesehen: true });
              }}
            />
          )}
          {zustand.ich.umzugHinweis && (
            <OhneLoginHinweis
              verstanden={() => {
                setZustand({ art: "da", ich: { ...zustand.ich, umzugHinweis: false } });
                void einstellungenAendern({ umzugHinweis: false });
              }}
            />
          )}
          <AblaufFenster />
        </>
      );
  }
}
