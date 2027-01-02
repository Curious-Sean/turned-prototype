import { Suspense, lazy, useContext, useEffect, useRef, useState } from "react";
import type { Skizze, SkizzeKurz, SkizzeSzene } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { skizzeBildAdresse, skizzeLaden, skizzeSpeichern, wiederherstellen, type SkizzenAblage } from "./api";
import { useSprache, useT } from "./sprache";
import { VerlinktKontext } from "./Verlinkt";
import type { Zeichnung } from "./Zeichenflaeche";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

const Zeichenflaeche = lazy(() => import("./Zeichenflaeche"));

/** Die Skizze, die der Editor weiter bearbeitet. null: eine neue. */
export interface Vorlage {
  titel: string;
  szene: SkizzeSzene;
  /** Ticket 105: die Dokumentseite, deren Bild die Skizze trägt. Der Editor zeigt dann einen Link auf sie. */
  seite?: Skizze["seite"];
}

/**
 * Der Dialog "Skizze" aus dem Mockup (Ticket 24): Name, Zeichenfläche, "Abbrechen" und "Als Bild senden". "Als Bild
 * senden" speichert die Skizze als neue, auch beim Bearbeiten, und gibt ihre ID an `gesendet`. Die gesendete Fassung
 * bleibt so unverändert an ihrer Antwort. "Speichern" und den Hinweis auf die Seitenleiste bringt Ticket 36. In einer
 * Notiz (Ticket 102) heisst der Knopf "Speichern" wie im Mockup bei eigenen Skizzen. Ticket 131: Dort überschreibt das
 * Bearbeiten die Skizze, siehe `ablage`.
 */
export function Skizzeneditor(props: {
  vorlage: Vorlage | null;
  gesendet: (skizzeId: string) => void;
  abbrechen: () => void;
  /** Ticket 102: Wo die Skizze liegt. In einer Notiz unter Skizzen; beim Bearbeiten dort überschreibt sie die alte. */
  ablage?: SkizzenAblage;
  /** Aufschrift des Knopfs, der speichert. Ohne: "Als Bild senden" wie im Gespräch. */
  knopf?: Schluessel;
  /**
   * Ticket 135: die Skizzen, die die Person in dieser Session als Antwort schickte, für den Knopf "Frühere Skizzen" auf
   * der leeren Zeichenfläche. `waehlen` lädt die gewählte als Vorlage. Ohne oder leer: kein Knopf.
   */
  fruehere?: { skizzen: SkizzeKurz[]; waehlen: (skizzeId: string) => void };
  /** Ticket 105: Die Vorlage ist der Anfang einer neuen Skizze, etwa eine Seite aus "Seite skizzieren". */
  neu?: boolean;
  /**
   * Ticket 142: Die Skizze bleibt im Browser. Der Knopf gibt ihr PNG hierhin und speichert nichts auf dem Server, wie
   * die Skizze als Antwort beim Wiederholen im Mockup. `gesendet` kommt dann nicht.
   */
  lokal?: (bild: Blob) => void;
  /** Öffnet im Vollbild, so im Hauptchat der Session (entschieden am 01.01.2027 vom Gründer). */
  gross?: boolean;
}) {
  const t = useT();
  const { seiteOeffnen } = useContext(VerlinktKontext);
  // Ticket 197: Liegt das Dokument im Papierkorb, zeigt der Link "Im Papierkorb" und holt es mit "Wiederherstellen" zurück.
  const [seite, setSeite] = useState(props.vorlage?.seite);
  const { sprache } = useSprache();
  const [titel, setTitel] = useState(props.vorlage?.titel ?? "");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [wahlOffen, setWahlOffen] = useState(false);
  const fruehere = props.vorlage === null && props.fruehere && props.fruehere.skizzen.length > 0 ? props.fruehere : null;
  /** Ticket 764: Der Editor füllt das ganze Fenster. */
  const [vollbild, setVollbild] = useState(props.gross ?? false);
  const holen = useRef<(() => Promise<Zeichnung>) | null>(null);

  async function senden() {
    if (!holen.current || laeuft) return;
    setLaeuft(true);
    setMeldung(null);
    const zeichnung = await holen.current().catch(() => null);
    if (!zeichnung) {
      setMeldung(t("skizze.leer"));
      setLaeuft(false);
      return;
    }
    if (props.lokal) {
      setLaeuft(false);
      props.lokal(zeichnung.bild);
      return;
    }
    const ergebnis = await skizzeSpeichern({ titel: titel.trim(), ...zeichnung }, props.ablage);
    setLaeuft(false);
    if (!ergebnis.ok) {
      setMeldung(t("skizze.fehler"));
      return;
    }
    props.gesendet(ergebnis.wert.id);
  }

  return (
    <DialogHintergrund>
      <div className={`dialog skizze-dialog${vollbild ? " vollbild" : ""}`} role="dialog" aria-modal="true" aria-labelledby="skizze-titel">
        <div className="dialog-kopf">
          <h3 id="skizze-titel">{t(props.vorlage && !props.neu ? "skizze.titel_bearbeiten" : "skizze.titel")}</h3>
          <button
            type="button"
            className="symbol"
            title={t(vollbild ? "viewer.vollbild_verlassen" : "viewer.vollbild")}
            aria-label={t(vollbild ? "viewer.vollbild_verlassen" : "viewer.vollbild")}
            onClick={() => {
              setVollbild(!vollbild);
            }}
          >
            <Icon name={vollbild ? "close_fullscreen" : "open_in_full"} groesse={18} />
          </button>
          <button type="button" className="symbol" onClick={props.abbrechen} aria-label={t("skizze.abbrechen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <label className="feld">
          <span className="feldname">{t("skizze.name")}</span>
          <input
            value={titel}
            maxLength={300}
            placeholder={t("skizze.name_platzhalter")}
            onChange={(e) => {
              setTitel(e.target.value);
            }}
          />
        </label>
        <div className="skizze-flaeche">
          <Suspense fallback={<p className="leise">{t("skizze.laedt")}</p>}>
            <Zeichenflaeche
              anfang={props.vorlage?.szene ?? null}
              sprache={sprache}
              bereit={(h) => {
                holen.current = h;
              }}
            />
          </Suspense>
        </div>
        <div className="dialog-fuss rechts">
          {seite?.imPapierkorb && (
            <span className="neben skizze-seite notiz-link im-papierkorb">
              {t("skizze.seite_link", { name: seite.dateiname, n: String(seite.seite) })} · {t("link.im_papierkorb")}{" "}
              <button
                type="button"
                className="link"
                onClick={() => {
                  void wiederherstellen("dokument", seite.dokumentId).then((ergebnis) => {
                    if (ergebnis.ok) setSeite({ dokumentId: seite.dokumentId, dateiname: seite.dateiname, seite: seite.seite });
                  });
                }}
              >
                {t("papierkorb.wiederherstellen")}
              </button>
            </span>
          )}
          {seite && !seite.imPapierkorb && (
            <button
              type="button"
              className="neben skizze-seite"
              title={t("skizze.seite_oeffnen")}
              onClick={() => {
                props.abbrechen();
                seiteOeffnen(seite);
              }}
            >
              {t("skizze.seite_link", { name: seite.dateiname, n: String(seite.seite) })}
            </button>
          )}
          {fruehere && (
            <button
              type="button"
              className="neben skizze-fruehere"
              onClick={() => {
                setWahlOffen(true);
              }}
            >
              {t("skizze.fruehere")}
            </button>
          )}
          {meldung && (
            <span className="wachsen" role="alert">
              {meldung}
            </span>
          )}
          <button type="button" className="neben" onClick={props.abbrechen}>
            {t("skizze.abbrechen")}
          </button>
          <button type="button" className="haupt" disabled={laeuft} onClick={() => void senden()}>
            {t(props.knopf ?? "skizze.senden")}
          </button>
        </div>
      </div>
      {fruehere && wahlOffen && (
        <FruehereSkizzen
          skizzen={fruehere.skizzen}
          waehlen={fruehere.waehlen}
          schliessen={() => {
            setWahlOffen(false);
          }}
        />
      )}
    </DialogHintergrund>
  );
}

/**
 * Ticket 135: Auswahl "Frühere Skizzen" über der Zeichenfläche, Vorschaubilder wie bei der Skizzenwahl in der Notiz
 * (Ticket 102). Schliessen lässt die Zeichenfläche, wie sie war.
 */
function FruehereSkizzen(props: { skizzen: SkizzeKurz[]; waehlen: (skizzeId: string) => void; schliessen: () => void }) {
  const t = useT();
  return (
    <DialogHintergrund>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="fruehere-skizzen-titel">
        <div className="dialog-kopf">
          <h3 id="fruehere-skizzen-titel">{t("skizze.fruehere")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("skizze.abbrechen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <section className="skizzenwahl">
          <ul>
            {props.skizzen.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="skizzenwahl-karte"
                  onClick={() => {
                    props.waehlen(s.id);
                  }}
                >
                  <span className="skizzenwahl-name">{s.titel || t("skizze.unbenannt")}</span>
                  <img src={skizzeBildAdresse(s.id)} alt="" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </DialogHintergrund>
  );
}

/**
 * Ticket 105: öffnet eine gespeicherte Skizze unter Skizzen zum Bearbeiten, wie "Bearbeiten" an ihrer Karte. Für
 * "Verlinkt von" bei einer Seite und die Zeile der Skizze im Ordnerbaum. Speichern überschreibt sie.
 */
export function GespeicherteSkizze(props: { id: string; schliessen: () => void; gespeichert?: () => void }) {
  const [vorlage, setVorlage] = useState<Vorlage | null>(null);
  const { id, schliessen } = props;
  useEffect(() => {
    let aktuell = true;
    void skizzeLaden(id).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setVorlage(ergebnis.wert);
      else schliessen();
    });
    return () => {
      aktuell = false;
    };
  }, [id, schliessen]);
  if (!vorlage) return null;
  return (
    <Skizzeneditor
      vorlage={vorlage}
      ablage={{ unterSkizzen: true, ueberschreibt: id }}
      knopf="skizze.speichern"
      gesendet={() => {
        schliessen();
        props.gespeichert?.();
      }}
      abbrechen={schliessen}
    />
  );
}
