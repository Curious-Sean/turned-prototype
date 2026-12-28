import { useId, useState } from "react";
import type { Lokal, Modellzugang } from "../shared/schemas";
import { lokalAusschalten, lokaleModelleSuchen, lokalSpeichern } from "./api";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/**
 * Ticket 634: Turny über einen Modellserver mit OpenAI-Schnittstelle, etwa Strata, Ollama oder LM Studio. "Modelle laden"
 * fragt den Server, die Felder schlagen seine Modelle vor und nehmen auch einen getippten Namen. Einschalten prüft beide
 * Modelle. Darunter steht nur, was sie nicht können.
 */
export function LokaleKi(props: { lokal: Lokal; zugang: Modellzugang; geaendert: (neu: Modellzugang) => void }) {
  const t = useT();
  const id = useId();
  const { lokal } = props;
  const stand = props.zugang.stand.modus === "lokal" ? props.zugang.stand : null;
  const [adresse, setAdresse] = useState(stand?.adresse ?? "");
  const [schluessel, setSchluessel] = useState("");
  const [gut, setGut] = useState(stand?.gut ?? "");
  const [guenstig, setGuenstig] = useState(stand?.guenstig ?? "");
  const [modelle, setModelle] = useState<string[]>([]);
  const [laeuft, setLaeuft] = useState<"laden" | "speichern" | "ausschalten" | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const ziel = { adresse: adresse.trim(), ...(schluessel.trim() === "" ? {} : { schluessel: schluessel.trim() }) };

  async function laden() {
    setLaeuft("laden");
    setMeldung(null);
    const ergebnis = await lokaleModelleSuchen(ziel);
    setLaeuft(null);
    if (!ergebnis.ok) {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
      return;
    }
    const erstes = ergebnis.wert.modelle[0];
    setAdresse(ergebnis.wert.adresse);
    setModelle(ergebnis.wert.modelle);
    if (erstes === undefined) setMeldung(t("lokal.keine_modelle"));
    // Dasselbe Modell für beides: Zwei verschiedene müsste der Server oft abwechselnd in den Speicher laden.
    else if (!ergebnis.wert.modelle.includes(gut)) {
      setGut(erstes);
      setGuenstig(erstes);
    }
  }

  async function ausfuehren(art: "speichern" | "ausschalten", aufruf: () => ReturnType<typeof lokalAusschalten>) {
    setLaeuft(art);
    setMeldung(null);
    const ergebnis = await aufruf();
    setLaeuft(null);
    if (!ergebnis.ok) {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
      return;
    }
    setSchluessel("");
    if (ergebnis.wert.stand.modus === "lokal") setAdresse(ergebnis.wert.stand.adresse);
    props.geaendert(ergebnis.wert);
  }

  const modellfeld = (name: "gut" | "guenstig", wert: string, setzen: (wert: string) => void) => (
    <label>
      {t(`modelle.sprach.${name}`)}
      <input type="text" list={`${id}-modelle`} value={wert} onChange={(e) => { setzen(e.target.value); }} />
    </label>
  );
  const gehtNicht = stand ? lokal.ergebnisse.filter((e) => e.geht !== "ja") : [];
  const vollstaendig = ziel.adresse !== "" && gut.trim() !== "" && guenstig.trim() !== "";

  return (
    <form
      className="modellzugang-form"
      aria-label={t("lokal.titel")}
      onSubmit={(e) => {
        e.preventDefault();
        void ausfuehren("speichern", () => lokalSpeichern({ ...ziel, gut: gut.trim(), guenstig: guenstig.trim() }));
      }}
    >
      <h3>
        <Icon name="key" groesse={20} />
        {t("lokal.titel")}
      </h3>
      <span className="klein leise">{t("lokal.einleitung")}</span>
      {stand && <span className="klein schluessel-gilt" role="status">{t("lokal.an", { adresse: stand.adresse })}</span>}
      {!lokal.nutzbar && <span className="klein" role="alert">{t("lokal.nicht_lokal")}</span>}
      {lokal.nutzbar && (
        <>
          <label>
            {t("lokal.adresse")}
            <input type="text" inputMode="url" spellCheck={false} placeholder={t("lokal.beispiel")} value={adresse} onChange={(e) => { setAdresse(e.target.value); }} />
          </label>
          <label>
            {t("lokal.schluessel")}
            <input
              type="password"
              autoComplete="off"
              placeholder={stand?.endung ? t("modellzugang.gespeichert_endung", { endung: stand.endung }) : ""}
              value={schluessel}
              onChange={(e) => { setSchluessel(e.target.value); }}
            />
          </label>
          <button type="button" className="einstellungen-abbrechen lokal-laden" disabled={laeuft !== null || ziel.adresse === ""} onClick={() => void laden()}>
            {t(laeuft === "laden" ? "lokal.laedt" : "lokal.laden")}
          </button>
          <div className="admin-zwei">
            {modellfeld("gut", gut, setGut)}
            {modellfeld("guenstig", guenstig, setGuenstig)}
          </div>
          <datalist id={`${id}-modelle`}>
            {modelle.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <button type="submit" className="haupt" disabled={laeuft !== null || !vollstaendig}>
            {laeuft === "speichern" ? t("lokal.prueft") : t(stand ? "modellzugang.speichern" : "claudecode.einschalten")}
          </button>
        </>
      )}
      {meldung && <span className="klein" role="alert">{meldung}</span>}
      {gehtNicht.length > 0 && (
        <ul className="klein">
          {gehtNicht.map((e) => (
            <li key={`${e.modell} ${e.punkt}`}>
              {e.modell}, {t(`chatgpt.punkt.${e.punkt}`)}: {t(`chatgpt.geht.${e.geht}`)}
              {e.punkt !== "text" && ` ${t(`chatgpt.folge.${e.punkt}`)}`}
            </li>
          ))}
        </ul>
      )}
      {stand && (
        <button type="button" className="einstellungen-loeschen" disabled={laeuft !== null} onClick={() => void ausfuehren("ausschalten", lokalAusschalten)}>
          {t("lokal.ausschalten")}
        </button>
      )}
    </form>
  );
}
