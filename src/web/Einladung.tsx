import { useEffect, useState } from "react";
import { einladungAnnehmen, einladungVorschau } from "./api";
import { useT } from "./sprache";

// Ticket 39: die Seite hinter einem Einladungslink (04-oberflaeche.md, "Freunde"). Vor dem Bestätigen zeigt sie nur den
// Benutzernamen der einladenden Person und was Freunde voneinander sehen.

type Zustand =
  | { art: "laedt" }
  | { art: "offen"; benutzername: string }
  | { art: "fehler"; text: "freunde.ungueltig" | "freunde.eigene" | "freunde.schon_verbunden" | "fehler.allgemein" };

export function Einladungsseite(props: { token: string; fertig: (bestaetigt: boolean) => void }) {
  const t = useT();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });

  useEffect(() => {
    void einladungVorschau(props.token).then((ergebnis) => {
      setZustand(ergebnis.ok ? { art: "offen", benutzername: ergebnis.wert.benutzername } : { art: "fehler", text: "freunde.ungueltig" });
    });
  }, [props.token]);

  async function bestaetigen() {
    const ergebnis = await einladungAnnehmen(props.token);
    if (ergebnis.ok) {
      props.fertig(true);
      return;
    }
    const text =
      ergebnis.code === "eigene_einladung"
        ? "freunde.eigene"
        : ergebnis.code === "schon_verbunden"
          ? "freunde.schon_verbunden"
          : ergebnis.status === 404
            ? "freunde.ungueltig"
            : "fehler.allgemein";
    setZustand({ art: "fehler", text });
  }

  return (
    <main className="einladung-seite streak-karte">
      {zustand.art === "laedt" ? (
        <p className="leise">{t("app.laedt")}</p>
      ) : zustand.art === "fehler" ? (
        <>
          <p>{t(zustand.text)}</p>
          <div className="knoepfe">
            <button type="button" className="neben" onClick={() => { props.fertig(false); }}>
              {t("freunde.zur_uebersicht")}
            </button>
          </div>
        </>
      ) : (
        <>
          <h1>{t("freunde.einladung_titel", { name: zustand.benutzername })}</h1>
          <p className="klein">{t("freunde.hinweis")}</p>
          <div className="knoepfe">
            <button type="button" className="haupt" onClick={() => void bestaetigen()}>
              {t("freunde.bestaetigen")}
            </button>
            <button type="button" className="neben" onClick={() => { props.fertig(false); }}>
              {t("freunde.ablehnen")}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
