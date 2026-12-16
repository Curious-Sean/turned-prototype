import { useEffect, useState, type SyntheticEvent } from "react";
import type { Anbieterschluessel, Meldekontext, Meldung, ModelleSpeichern, ModellWahl, Modellseite as Seite } from "../shared/schemas";
import { anbieterschluesselLoeschen, anbieterschluesselSpeichern, meldungenLaden, modelleLaden, modelleSpeichern, type Ergebnis } from "./api";
import { useT } from "./sprache";

type Art = keyof ModelleSpeichern;
const ARTEN: Art[] = ["gut", "guenstig"];

/**
 * Seite "Modelle", nur für den Administrator (ADR 0007, Ticket 50): das gute und das günstige Modell für den Modus
 * "Modell von turned". Je eine Auswahlliste für Anbieter und Modell, kein Freitext. Neben jedem Modell steht der Preis
 * für Eingabe und Ausgabe pro Million Tokens, damit ein falscher Preis im Katalog auffällt.
 */
export function Modellseite() {
  const t = useT();
  const [seite, setSeite] = useState<Seite | null>(null);
  const [wahl, setWahl] = useState<ModelleSpeichern | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean } | null>(null);
  const [verboten, setVerboten] = useState(false);
  const [ladefehler, setLadefehler] = useState(false);
  const [laeuft, setLaeuft] = useState(false);

  // Nur einmal laden. `t` gehört nicht in die Abhängigkeiten: useT gibt bei jedem Rendern eine neue Funktion zurück,
  // und jedes neue Laden würde die Auswahl im Formular überschreiben.
  useEffect(() => {
    void modelleLaden().then((ergebnis) => {
      if (ergebnis.ok) {
        setSeite(ergebnis.wert);
        setWahl(ergebnis.wert.wahl);
      } else if (ergebnis.status === 403) setVerboten(true);
      else setLadefehler(true);
    });
  }, []);

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    if (!wahl) return;
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await modelleSpeichern(wahl);
    setLaeuft(false);
    if (ergebnis.ok) {
      setSeite(ergebnis.wert);
      setWahl(ergebnis.wert.wahl);
      setMeldung({ text: t("modelle.gespeichert"), fehler: false });
    } else {
      setMeldung({ text: ergebnis.meldung ?? t("fehler.allgemein"), fehler: true });
    }
  }

  /** Nach Speichern oder Löschen eines Schlüssels: Auswahl und Wahl neu, denn ein Anbieter kann dazukommen oder wegfallen. */
  function neueSeite(ergebnis: Ergebnis<Seite>): boolean {
    if (!ergebnis.ok) return false;
    setSeite(ergebnis.wert);
    setWahl(ergebnis.wert.wahl);
    return true;
  }

  if (verboten) return <p className="mitte fehler">{t("modelle.verboten")}</p>;

  return (
    <div className="mitte">
      {seite ? <Schluessel eintraege={seite.schluessel} neueSeite={neueSeite} /> : null}
      <form className="karte breit" onSubmit={(e) => void speichern(e)}>
        <a href="/" className="leise">
          {t("modelle.zurueck")}
        </a>
        <h1>{t("modelle.titel")}</h1>
        <p className="leise">{t("modelle.einleitung")}</p>
        {seite && wahl
          ? ARTEN.map((art) => (
              <Gruppe
                key={art}
                titel={t(art === "gut" ? "modelle.gut" : "modelle.guenstig")}
                auswahl={seite.auswahl[art]}
                wahl={wahl[art]}
                aendern={(neu) => {
                  setWahl({ ...wahl, [art]: neu });
                }}
              />
            ))
          : null}
        {seite && seite.festpreise.length > 0 ? (
          <div>
            <h2>{t("modelle.festpreise.titel")}</h2>
            <p className="leise">{t("modelle.festpreise.einleitung")}</p>
            <ul>
              {seite.festpreise.map((f) => (
                <li key={f.modell}>
                  {t("modelle.festpreise.eintrag", {
                    aufgabe: t(`modelle.festpreise.${f.aufgabe}`),
                    modell: f.modell,
                    eingabe: String(f.eingabe),
                  })}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {ladefehler ? <p className="fehler">{t("fehler.allgemein")}</p> : null}
        {meldung ? <p className={meldung.fehler ? "fehler" : "leise"}>{meldung.text}</p> : null}
        <button type="submit" className="haupt" disabled={!wahl || laeuft}>
          {t("modelle.speichern")}
        </button>
      </form>
      <Meldungen />
    </div>
  );
}

/** Die Felder des Kontexts in der Reihenfolge der Anzeige. */
const KONTEXTFELDER = ["wortlaut", "schrittArt", "modell", "promptFassung", "ansicht", "fehlertext", "fehlercode"] as const satisfies (keyof Meldekontext)[];

/**
 * Ticket 72: die Meldungen aus dem Feedback-Fenster, neueste zuerst, mit Tag, Ort, Kategorien, Freitext und Kontext.
 * Anonym: Nichts hier führt zur Person. Innerhalb eines Tages gibt es keine Reihenfolge, die Uhrzeit fehlt mit Absicht.
 */
function Meldungen() {
  const t = useT();
  const [meldungen, setMeldungen] = useState<Meldung[] | null>(null);
  useEffect(() => {
    void meldungenLaden().then((ergebnis) => {
      if (ergebnis.ok) setMeldungen(ergebnis.wert);
    });
  }, []);
  if (!meldungen) return null;
  return (
    <section className="karte breit meldungen" aria-label={t("meldungen.titel")}>
      <h2>{t("meldungen.titel")}</h2>
      {meldungen.length === 0 && <p className="leise">{t("meldungen.leer")}</p>}
      {meldungen.map((m) => (
        <article key={m.id} className="meldungen-eintrag">
          <div className="leise klein">
            {`${m.tag} · ${t(`meldungen.ort.${m.ort}`)}`}
            {m.kategorien.length > 0 && ` · ${m.kategorien.map((k) => t(`melden.kategorie.${k}`)).join(", ")}`}
          </div>
          {m.freitext && <p>{m.freitext}</p>}
          {m.kontext ? (
            <dl className="meldungen-kontext">
              {KONTEXTFELDER.filter((feld) => m.kontext?.[feld] !== undefined).map((feld) => (
                <div key={feld}>
                  <dt>{t(`meldungen.feld.${feld}`)}</dt>
                  <dd>{m.kontext?.[feld]}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="leise klein">{t("meldungen.ohne_kontext")}</p>
          )}
        </article>
      ))}
    </section>
  );
}

function Gruppe(props: {
  titel: string;
  auswahl: Seite["auswahl"]["gut"];
  wahl: ModellWahl;
  aendern: (wahl: ModellWahl) => void;
}) {
  const t = useT();
  const modelle = props.auswahl.find((a) => a.anbieter === props.wahl.anbieter)?.modelle ?? [];
  return (
    <fieldset className="feld">
      <legend className="feldname">{props.titel}</legend>
      <label className="feld">
        {t("modelle.anbieter")}
        <select
          value={props.wahl.anbieter}
          onChange={(e) => {
            const anbieter = e.target.value;
            const erstes = props.auswahl.find((a) => a.anbieter === anbieter)?.modelle[0]?.id ?? "";
            props.aendern({ anbieter, modell: erstes });
          }}
        >
          {props.auswahl.map((a) => (
            <option key={a.anbieter} value={a.anbieter}>
              {a.anbieter}
            </option>
          ))}
        </select>
      </label>
      <label className="feld">
        {t("modelle.modell")}
        <select
          value={props.wahl.modell}
          onChange={(e) => {
            props.aendern({ ...props.wahl, modell: e.target.value });
          }}
        >
          {modelle.map((m) => (
            <option key={m.id} value={m.id}>
              {t("modelle.eintrag", { name: m.name, eingabe: String(m.eingabe), ausgabe: String(m.ausgabe) })}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}

/**
 * Die API-Schlüssel von turned je Anbieter (Ticket 70). Die Seite bekommt vom Server nur die letzten vier Zeichen.
 * Steht für einen Anbieter auch einer in der Umgebung, sagt die Zeile, welcher gilt.
 */
function Schluessel(props: { eintraege: Anbieterschluessel[]; neueSeite: (ergebnis: Ergebnis<Seite>) => boolean }) {
  const t = useT();
  const [eingabe, setEingabe] = useState<Partial<Record<string, string>>>({});
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean } | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  function stand(e: Anbieterschluessel): string {
    if (e.umgebung && e.gespeichert) {
      return t("modelle.schluessel.beide", { umgebung: e.umgebung.endung || "????", gespeichert: e.gespeichert.endung || "????" });
    }
    if (e.umgebung) return t("modelle.schluessel.umgebung", { endung: e.umgebung.endung || "????" });
    if (e.gespeichert && !e.gespeichert.lesbar) return t("modelle.schluessel.unlesbar");
    if (e.gespeichert) return t("modelle.schluessel.gespeichert", { endung: e.gespeichert.endung || "????" });
    return t("modelle.schluessel.keiner");
  }

  async function ausfuehren(arbeit: () => Promise<Ergebnis<Seite>>, erfolg: string) {
    setLaeuft(true);
    setMeldung(null);
    const ok = props.neueSeite(await arbeit());
    setLaeuft(false);
    setMeldung(ok ? { text: erfolg, fehler: false } : { text: t("fehler.allgemein"), fehler: true });
  }

  async function speichern(e: SyntheticEvent, anbieter: string) {
    e.preventDefault();
    const schluessel = (eingabe[anbieter] ?? "").trim();
    if (schluessel === "") return;
    await ausfuehren(() => anbieterschluesselSpeichern(anbieter, schluessel), t("modelle.schluessel.fertig", { anbieter }));
    setEingabe((alt) => ({ ...alt, [anbieter]: "" }));
  }

  async function loeschen(anbieter: string) {
    if (!window.confirm(t("modelle.schluessel.loeschen_frage", { anbieter }))) return;
    await ausfuehren(() => anbieterschluesselLoeschen(anbieter), t("modelle.schluessel.geloescht", { anbieter }));
  }

  return (
    <section className="karte breit" aria-labelledby="modelle-schluessel">
      <h2 id="modelle-schluessel">{t("modelle.schluessel.titel")}</h2>
      <p className="leise">{t("modelle.schluessel.einleitung")}</p>
      {props.eintraege.map((e) => (
        <form key={e.anbieter} className="feld" aria-label={e.anbieter} onSubmit={(ereignis) => void speichern(ereignis, e.anbieter)}>
          <span className="feldname">{e.anbieter}</span>
          <span className="leise">{stand(e)}</span>
          <label className="feld">
            {t("modelle.schluessel.neu", { anbieter: e.anbieter })}
            <input
              type="password"
              autoComplete="off"
              value={eingabe[e.anbieter] ?? ""}
              onChange={(ereignis) => {
                setEingabe((alt) => ({ ...alt, [e.anbieter]: ereignis.target.value }));
              }}
            />
          </label>
          <div>
            <button type="submit" disabled={laeuft || (eingabe[e.anbieter] ?? "").trim() === ""}>
              {t("modelle.schluessel.speichern")}
            </button>{" "}
            {e.gespeichert ? (
              <button type="button" disabled={laeuft} onClick={() => void loeschen(e.anbieter)}>
                {t("modelle.schluessel.loeschen")}
              </button>
            ) : null}
          </div>
        </form>
      ))}
      {meldung ? <p className={meldung.fehler ? "fehler" : "leise"}>{meldung.text}</p> : null}
    </section>
  );
}
