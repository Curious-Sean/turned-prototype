import { useEffect, useState, type SyntheticEvent } from "react";
import { type Abrufantwort, type Sicherheit } from "../shared/schemas";
import { gespraechLaden, skizzeBildAdresse } from "./api";
import { anhaengen, Mikrofon } from "./Mikrofon";
import { Sicherheitsregler, sicherheitAus } from "./Sicherheitsregler";
import { Skizzeneditor } from "./Skizzeneditor";
import { FotoVomHandy } from "./FotoVomHandy";
import { anhangText, bilderAnhaengen, bildEinfuegen, Bildkarte, bilderSpeichern, bildstandNachModell, OHNE_BILDER, type Bildstand } from "./Bildanhang";
import { Fehlermeldung } from "./Meldefenster";
import { Zwischenfragekarte } from "./Zwischenfrage";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/** Ticket 356: die Antwort, die die Person während der Planerstellung vormerkt. */
export type { Abrufantwort };

/**
 * Ticket 356, 03-lernablauf.md, "Abruf während der Planerstellung" (entschieden am 22.12.2026 vom Gründer): Sofort nach
 * "Plan erstellen" stellt Turny die Frage zum Zusammenhang mit festem Wortlaut. Die Person antwortet im gewohnten
 * Eingabefeld mit Skizze, Mikrofon und Sicherheit, ohne Überspringen. Die Antwort steht danach mit der Marke "Vorgemerkt"
 * da; der Stift öffnet sie zum Bearbeiten, Enter speichert, Escape bricht ab. Erst nach dem Vormerken erscheint die
 * Zwischenfrage. Ist der Plan fertig, während die Person schreibt oder bearbeitet, meldet eine Zeile "Plan ist bereit".
 * `beschaeftigt`: Die Person schreibt, nimmt auf, zeichnet oder bearbeitet gerade. Dann wartet die Bewertung.
 */
export function Planabruf(props: {
  sessionId: string;
  /** Der Wortlaut der Frage, siehe `abruffrageText`. */
  frage: string;
  planFertig: boolean;
  /** Turny erstellt den Plan gerade. Danach wartet die Person auf nichts mehr. */
  plant: boolean;
  antwort: Abrufantwort | null;
  vormerken: (antwort: Abrufantwort) => void;
  beschaeftigt: (ja: boolean) => void;
}) {
  const t = useT();
  const [eingabe, setEingabe] = useState("");
  const [stufe, setStufe] = useState<number | null>(null);
  const [stufeFehlt, setStufeFehlt] = useState(false);
  /**
   * Tickets 502 und 504: Angehängte Skizzen und eingefügte Bilder liegen über dem Feld und gehen mit "Senden" ab, wie im
   * Gespräch.
   */
  const [bild, setBild] = useState<Bildstand>(OHNE_BILDER);
  /** Ticket 264: Das Modell der Person liest keine Bilder. Das Gespräch der Session sagt es. */
  const [ohneBilder, setOhneBilder] = useState(false);
  const [fehler, setFehler] = useState(false);
  const [speichert, setSpeichert] = useState(false);
  const [zeichnet, setZeichnet] = useState(false);
  /** Ticket 505: Der QR-Code für ein Foto vom Handy ist offen. */
  const [handyfoto, setHandyfoto] = useState(false);
  const [nimmtAuf, setNimmtAuf] = useState(false);
  /** Der Text der vorgemerkten Antwort im Bearbeiten, null ausserhalb. */
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);

  /**
   * Ticket 366, entschieden am 22.12.2026 vom Gründer: Hat die Person etwas begonnen, also getippt, gesprochen oder die
   * Skizze geöffnet, bleibt die Frage mit ihrem Text stehen, bis sie absendet, auch wenn das Feld inzwischen leer ist.
   */
  const [begonnen, setBegonnen] = useState(false);
  const jetztBegonnen = eingabe.trim() !== "" || zeichnet || handyfoto || nimmtAuf || bild.bilder.length > 0;
  useEffect(() => {
    if (jetztBegonnen) setBegonnen(true);
  }, [jetztBegonnen]);
  const beschaeftigt = props.beschaeftigt;
  const ja = props.antwort === null ? jetztBegonnen || begonnen : bearbeitet !== null;
  useEffect(() => {
    beschaeftigt(ja);
  }, [beschaeftigt, ja]);

  const sessionId = props.sessionId;
  useEffect(() => {
    void gespraechLaden(sessionId).then((ergebnis) => {
      if (ergebnis.ok) setOhneBilder(ergebnis.wert.ohneBilder === true);
    });
  }, [sessionId]);
  const anhaenge = bildstandNachModell(bild, ohneBilder);

  /** Eingefügte Bilder werden erst hier Skizzen der Person. Misslingt das, bleiben Text und Anhänge stehen. */
  async function senden(text: string, sicherheit: Sicherheit | null) {
    if (text === "" || speichert) return;
    setFehler(false);
    setSpeichert(true);
    const ids = await bilderSpeichern(anhaenge.bilder, t("bild.karte"));
    setSpeichert(false);
    if (!ids) {
      setFehler(true);
      return;
    }
    const [skizzeId = null, ...weitereSkizzen] = ids;
    setBild(OHNE_BILDER);
    setEingabe("");
    setStufe(null);
    setStufeFehlt(false);
    props.vormerken({ text, sicherheit, skizzeId, weitereSkizzen });
  }

  // Ticket 412: aria-disabled statt disabled, damit der Knopf Tastaturfokus und Klick bekommt und den Hinweis zeigen kann.
  const eingabeText = eingabe.trim() || anhangText(anhaenge.bilder, t);
  const nurStufeFehlt = stufe === null && eingabeText !== "";

  function absenden(e: SyntheticEvent) {
    e.preventDefault();
    if (stufe === null) {
      // Ticket 412: Bei leerer Antwort ist Senden aus anderem Grund gesperrt, dann gibt es keinen Hinweis.
      if (eingabeText !== "") setStufeFehlt(true);
      return;
    }
    void senden(eingabeText, sicherheitAus(stufe));
  }

  function speichern() {
    if (props.antwort && bearbeitet !== null && bearbeitet.trim() !== "") props.vormerken({ ...props.antwort, text: bearbeitet.trim() });
    setBearbeitet(null);
  }

  const antwort = props.antwort;
  return (
    <div className="planabruf">
      {/* Erst nach dem Vormerken gelten die Regeln der Zwischenfrage (03-lernablauf.md, "Zwischenfrage"). */}
      {antwort !== null && <Zwischenfragekarte sessionId={props.sessionId} wartet={props.plant} />}
      {/* Ticket 511: dieselbe Karte wie der Antwortbereich der Session, nur in einer Spalte. */}
      <div className="schritt-seite">
        <div className="zug">
          <p className="zug-frage">{props.frage}</p>
          {antwort && (
            <div className="schritt-du">
              <div className="schritt-du-kopf">
                <span className="wer">{t("schritt.du")}</span>
                <span className="plakette">{t("abruf.vorgemerkt")}</span>
                <span className="wachsen" />
                {antwort.sicherheit !== null && <span className="sicher">{t("schritt.sicher", { n: String(antwort.sicherheit) })}</span>}
                {!props.planFertig && bearbeitet === null && (
                  <button
                    type="button"
                    className="planabruf-stift"
                    title={t("abruf.bearbeiten")}
                    aria-label={t("abruf.bearbeiten")}
                    onClick={() => {
                      setBearbeitet(antwort.text);
                    }}
                  >
                    <Icon name="edit" groesse={15} />
                  </button>
                )}
              </div>
              {[antwort.skizzeId, ...antwort.weitereSkizzen].map(
                (id) =>
                  id && (
                    <span key={id} className="skizze-bild">
                      <img src={skizzeBildAdresse(id)} alt={t("skizze.bild")} />
                    </span>
                  ),
              )}
              {bearbeitet === null ? (
                <p>{antwort.text}</p>
              ) : (
                <textarea
                  aria-label={t("abruf.bearbeiten")}
                  rows={3}
                  autoFocus
                  value={bearbeitet}
                  onChange={(e) => {
                    setBearbeitet(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      speichern();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setBearbeitet(null);
                    }
                  }}
                />
              )}
            </div>
          )}
          {props.planFertig && ja && (
            <p className="schritt-zeile" role="status">
              {t("abruf.plan_bereit")}
            </p>
          )}
          {antwort === null && (
            <form className="zug-form" onSubmit={absenden}>
              <Sicherheitsregler
                stufe={stufe}
                hinweis={stufeFehlt}
                waehlen={(s) => {
                  setStufe(s);
                  setStufeFehlt(false);
                }}
                weissNicht={() => {
                  void senden(eingabe.trim() || t("schritt.weiss_nicht"), null);
                }}
              />
              <Bildkarte
                stand={anhaenge}
                entfernen={(stelle) => {
                  setBild((alt) => ({ ...alt, bilder: alt.bilder.filter((_, i) => i !== stelle) }));
                }}
                grundSchliessen={() => {
                  setBild((alt) => ({ ...alt, grund: null }));
                }}
              />
              <div className="eingabe-rahmen">
                <textarea
                  aria-label={t("schritt.eingabe")}
                  placeholder={t("schritt.eingabe")}
                  rows={4}
                  value={eingabe}
                  onChange={(e) => {
                    setEingabe(e.target.value);
                  }}
                  onPaste={(e) => {
                    bildEinfuegen(e, ohneBilder, setBild);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) absenden(e);
                  }}
                />
                <div className="zug-knoepfe">
                  <button
                    type="button"
                    className="zug-rund"
                    title={t("skizze.zeichnen")}
                    aria-label={t("skizze.zeichnen")}
                    onClick={() => {
                      setZeichnet(true);
                    }}
                  >
                    <Icon name="draw" groesse={20} />
                  </button>
                  <button
                    type="button"
                    className="zug-rund"
                    title={t("handyfoto.titel")}
                    aria-label={t("handyfoto.titel")}
                    onClick={() => {
                      if (ohneBilder) setBild((alt) => ({ ...alt, grund: "ohne_modell" }));
                      else setHandyfoto(true);
                    }}
                  >
                    <Icon name="mobile_camera" groesse={20} />
                  </button>
                  <Mikrofon
                    beschaeftigt={setNimmtAuf}
                    beiText={(text) => {
                      setEingabe((bisher) => anhaengen(bisher, text));
                    }}
                  />
                  <span className="wachsen" />
                  <button
                    className="senden-knopf einzeln"
                    type="submit"
                    title={t(nurStufeFehlt ? "schritt.sicherheit_hinweis" : "schritt.senden")}
                    aria-label={t("schritt.senden")}
                    disabled={eingabeText === "" || speichert}
                    aria-disabled={nurStufeFehlt || undefined}
                  >
                    <Icon name="arrow_upward" groesse={20} />
                  </button>
                </div>
              </div>
              {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
            </form>
          )}
        </div>
      </div>
      {handyfoto && (
        <FotoVomHandy
          sessionId={props.sessionId}
          angekommen={(fotos) => void bilderAnhaengen(fotos, setBild)}
          schliessen={() => {
            setHandyfoto(false);
          }}
        />
      )}
      {zeichnet && (
        <Skizzeneditor
          vorlage={null}
          gesendet={(id) => {
            setZeichnet(false);
            setBild((alt) => ({ ...alt, bilder: [...alt.bilder, { skizzeId: id, ergaenzt: false }] }));
          }}
          abbrechen={() => {
            setZeichnet(false);
          }}
        />
      )}
    </div>
  );
}
