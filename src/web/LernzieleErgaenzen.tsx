import { useEffect, useRef, useState } from "react";
import type { Lernziel } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { lernzieleSpeichern, lernzielVorschlagHolen } from "./api";
import {
  EigenesZielFeld,
  eigenesZiel,
  ZielListe,
  zumSpeichern,
  type ZielEntwurf,
} from "./LernzielWahl";
import { Icon } from "./Icon";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";
import { DialogHintergrund } from "./DialogHintergrund";

type Vorschlag =
  | { art: "ruht" }
  | { art: "laedt" }
  | { art: "keine" }
  | { art: "fehler"; text: Schluessel };

/**
 * Ticket 274: Fenster hinter dem "+" im Kopf von "Lernziele" der Themenseite. Die Person trägt eigene Lernziele ein
 * wie in "Neues Thema" und lässt Turny auf Klick weitere vorschlagen, weil jeder Vorschlag einen Modellaufruf kostet.
 * Der Server lässt dabei weg, was ein vorhandenes Lernziel wiederholt. Erst "Speichern" legt die angekreuzten an,
 * dazu einen Text, der noch im Feld steht. Abbrechen lässt nichts im Thema zurück. Ausnahme vom Mockup, entschieden
 * am 20.12.2026 vom Gründer.
 */
export function LernzieleErgaenzen(props: {
  themaId: string;
  schliessen: () => void;
  gespeichert: (alle: Lernziel[]) => void;
}) {
  const t = useT();
  const [ziele, setZiele] = useState<ZielEntwurf[]>([]);
  const [eigenes, setEigenes] = useState("");
  const [vorschlag, setVorschlag] = useState<Vorschlag>({ art: "ruht" });
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState(false);
  const neue = zumSpeichern(ziele, eigenes);

  // Ein Vorschlag, der nach dem Schliessen ankommt, ändert nichts mehr.
  const offen = useRef(true);
  useEffect(() => {
    offen.current = true;
    return () => {
      offen.current = false;
    };
  }, []);

  function eigenesAnfuegen() {
    if (eigenes.trim() === "") return;
    setZiele((alt) => [...alt, eigenesZiel(eigenes)]);
    setEigenes("");
  }

  /** Ein neuer Vorschlag ersetzt den alten, eigene Lernziele bleiben darunter stehen. */
  async function vorschlagen() {
    setVorschlag({ art: "laedt" });
    const ergebnis = await lernzielVorschlagHolen(props.themaId);
    if (!offen.current) return;
    if (ergebnis.ok) {
      const neu = ergebnis.wert.map((v) => ({ ...v, an: true, eigen: false }));
      setZiele((alt) => [...neu, ...alt.filter((z) => z.eigen)]);
      setVorschlag({ art: neu.length === 0 ? "keine" : "ruht" });
      return;
    }
    const text: Schluessel =
      ergebnis.code === "kostenlimit_erreicht"
        ? "lernziele.kostenlimit"
        : ergebnis.code === "kein_schluessel"
          ? "lernziele.kein_schluessel"
          : ergebnis.code === "material_wird_eingelesen"
            ? "lernziele.weitere_wird_eingelesen"
            : "lernziele.weitere_fehler";
    setVorschlag({ art: "fehler", text });
  }

  async function speichern() {
    setSpeichert(true);
    setFehler(false);
    const ergebnis = await lernzieleSpeichern(props.themaId, {
      lernziele: neue,
    });
    if (ergebnis.ok) {
      props.gespeichert(ergebnis.wert);
      return;
    }
    setSpeichert(false);
    setFehler(true);
  }

  return (
    <DialogHintergrund>
      <div
        className="dialog schmal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lernziele-ergaenzen-titel"
      >
        <div className="dialog-kopf">
          <h3 id="lernziele-ergaenzen-titel">{t("lernziele.ergaenzen")}</h3>
          <button
            type="button"
            className="symbol"
            onClick={props.schliessen}
            aria-label={t("karten.schliessen")}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <span className="erklaerung">{t("lernziele.ergaenzen_hilfe")}</span>
        <ZielListe ziele={ziele} setZiele={setZiele} />
        <EigenesZielFeld
          wert={eigenes}
          setWert={setEigenes}
          anfuegen={eigenesAnfuegen}
        />
        <div>
          <button
            type="button"
            className="neben klein-knopf"
            disabled={vorschlag.art === "laedt"}
            onClick={() => void vorschlagen()}
          >
            {t("lernziele.weitere_vorschlagen")}
          </button>
        </div>
        {vorschlag.art === "laedt" && (
          <span className="erklaerung" role="status">
            {t("lernziele.weitere_laedt")}
          </span>
        )}
        {vorschlag.art === "keine" && (
          <span className="erklaerung" role="status">
            {t("lernziele.weitere_keine")}
          </span>
        )}
        {vorschlag.art === "fehler" && (
          <Fehlermeldung
            text={t(vorschlag.text)}
            meldbar={vorschlag.text === "lernziele.weitere_fehler"}
          />
        )}
        {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
        <div className="dialog-fuss rechts">
          <button type="button" className="neben" onClick={props.schliessen}>
            {t("karten.abbrechen")}
          </button>
          <button
            type="button"
            className="haupt"
            disabled={neue.length === 0 || speichert}
            onClick={() => void speichern()}
          >
            {t("karten.speichern")}
          </button>
        </div>
      </div>
    </DialogHintergrund>
  );
}
