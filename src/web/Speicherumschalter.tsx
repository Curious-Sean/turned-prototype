// Ticket 157: "Speichern" ist ein Umschalter (04-oberflaeche.md). Hier, damit Gespräch und Zwischenfrage (Ticket 154)
// denselben nutzen.
import { useState } from "react";
import type { Ergebnis } from "./api";
import { useT } from "./sprache";

/** Ticket 157: Vor welchem Zurücknehmen die Person eine Warnung bestätigt, wie der Server es meldet. */
type Warnung = "geaendert" | "in_notiz";

/**
 * Ticket 157: "Speichern" im Gespräch ist ein Umschalter (04-oberflaeche.md). Der erste Klick speichert, der zweite nimmt
 * es zurück und entfernt das Gespeicherte. `anfangs` ist der Zustand aus dem Gespräch, so bleibt er nach dem Neuladen.
 * Lehnt der Server das Zurücknehmen ab, weil die Person das Gespeicherte seither geändert hat, steht `warnung`;
 * `aus(true)` bestätigt sie, `abbrechen` lässt alles, wie es ist.
 */
export function useSpeicherUmschalter<T>(
  anfangs: T | null,
  speichern: () => Promise<Ergebnis<T>>,
  zuruecknehmen: (bestaetigt: boolean) => Promise<Ergebnis<null>>,
) {
  const [gespeichert, setGespeichert] = useState<T | null>(anfangs);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<"speichern" | "zuruecknehmen" | null>(null);
  const [warnung, setWarnung] = useState<Warnung | null>(null);
  const an = () => {
    setLaeuft(true);
    setFehler(null);
    void speichern().then((e) => {
      setLaeuft(false);
      if (e.ok) setGespeichert(e.wert);
      else setFehler("speichern");
    });
  };
  const aus = (bestaetigt: boolean) => {
    setLaeuft(true);
    setFehler(null);
    void zuruecknehmen(bestaetigt).then((e) => {
      setLaeuft(false);
      // 404: Das Gespeicherte ist schon weg, etwa in einem anderen Fenster zurückgenommen.
      if (e.ok || e.status === 404) {
        setGespeichert(null);
        setWarnung(null);
      } else if (e.code === "geaendert" || e.code === "in_notiz") setWarnung(e.code);
      else {
        setWarnung(null);
        setFehler("zuruecknehmen");
      }
    });
  };
  return {
    gespeichert,
    laeuft,
    fehler,
    warnung,
    an,
    aus,
    abbrechen: () => {
      setWarnung(null);
    },
  };
}

/** Ticket 157: die Warnung vor dem Entfernen von Geändertem, aufgebaut wie die Rückfrage beim Löschen einer Karte. */
export function ZuruecknehmenFrage(props: { text: string; laeuft: boolean; abbrechen: () => void; loeschen: () => void }) {
  const t = useT();
  return (
    <div className="rueckfrage speichern-rueckfrage" role="alertdialog" aria-label={t("speichern.zuruecknehmen")}>
      <span className="klein">{props.text}</span>
      <div className="rueckfrage-knoepfe">
        <button type="button" className="neben klein-knopf" onClick={props.abbrechen}>
          {t("speichern.zuruecknehmen_abbrechen")}
        </button>
        <button type="button" className="loeschen" disabled={props.laeuft} onClick={props.loeschen}>
          {t("speichern.zuruecknehmen_ja")}
        </button>
      </div>
    </div>
  );
}
