import { createContext, useContext, useEffect, useState } from "react";
import {
  COUNTDOWN_SEKUNDEN_MAX,
  COUNTDOWN_SEKUNDEN_MIN,
  POMODORO_PAUSE_MAX,
  POMODORO_PAUSE_MIN,
  spracheSchema,
  TURNY_EIGENER_TEXT_MAX,
  ZWISCHENFRAGE_SEKUNDEN_MAX,
  ZWISCHENFRAGE_SEKUNDEN_MIN,
  type Ich,
  type DienstschluesselStand,
  type Modellzugang,
  type Profil,
} from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { blockierteLaden, DATEN_EXPORT, dienstschluesselLaden, einstellungenAendern, entblocken, kontoLoeschen, modellzugangLaden } from "./api";
import { Dienstschluesselbereich, Modellzugangbereich } from "./Modellzugang";
import { Hilfebereich } from "./Hilfe";
import { useSprache, useT } from "./sprache";
import { Icon } from "./Icon";

/** Was die Person im Fenster "Einstellungen" wählt und was Ansichten tief unten lesen, etwa die Zwischenfrage. */
export type Einstellungen = Pick<
  Ich,
  | "ablenkungsHinweis"
  | "pomodoroPause"
  | "countdown"
  | "countdownSekunden"
  | "mitschriftAutomatisch"
  | "zwischenfrage"
  | "zwischenfrageSekunden"
  | "karteikartenAlleThemen"
  | "xpAnzeigen"
  | "stricken"
  | "nachfrageBeiStille"
  | "turnyBegeistert"
  | "turnyErmutigend"
  | "turnyEigenerText"
>;

/** Startwerte wie auf dem Server, nur für Ansichten ausserhalb von `Start`, etwa in Tests einzelner Teile. */
const STANDARD: Einstellungen = {
  ablenkungsHinweis: true,
  pomodoroPause: 5,
  countdown: false,
  countdownSekunden: 90,
  mitschriftAutomatisch: false,
  zwischenfrage: true,
  zwischenfrageSekunden: 5,
  karteikartenAlleThemen: false,
  xpAnzeigen: true,
  stricken: true,
  nachfrageBeiStille: true,
  turnyBegeistert: false,
  turnyErmutigend: false,
  turnyEigenerText: "",
};

export const EinstellungenKontext = createContext<Einstellungen>(STANDARD);

/** Die aktuellen Einstellungen der Person. `Start` hält sie und gibt sie über `EinstellungenKontext` weiter. */
export function useEinstellungen(): Einstellungen {
  return useContext(EinstellungenKontext);
}

/**
 * Das Fenster "Einstellungen", Ticket 40, wie im Mockup: unten links über der Seitenleiste, mit den Bereichen Konto,
 * Modell (Ticket 51), Sprache, In der Session, Anzeige und Hilfe (Ticket 41). Jede Änderung gilt sofort und wird gespeichert. Im Konto stehen dazu Kosten und
 * Energie dieses Monats und der Rest des Kostenlimits dieser Woche (Ticket 38); die Energie ist eine Schätzung ohne Quelle,
 * siehe `KWH_PRO_MILLION_TOKENS` in src/server/profil.ts. Der Benutzername ist nur zu sehen:
 * Ihn vergibt der Gründer, und ob die Person ihn ändern darf, entscheidet er (Vorlage im Ticket). "Konto löschen" fragt
 * wie im Mockup einmal nach, weist dabei auf "Meine Daten herunterladen" hin und verlangt das Passwort (Ticket 165,
 * Ausnahme vom Mockup); erst dann löscht der Server alles sofort und endgültig.
 */
export function Einstellungsfenster(props: {
  /** Ticket 38: Verbrauch für die Kacheln im Konto, `null` solange er lädt. */
  profil: Profil | null;
  benutzername: string;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  einstellungen: Einstellungen;
  aendern: (neu: Partial<Einstellungen>) => void;
  /** Das Konto ist gelöscht, die Person damit abgemeldet. */
  kontoGeloescht: () => void;
  /** Ticket 41: öffnet die Seite "Transparenz und Datenschutz" und schliesst das Fenster. */
  datenschutzOeffnen: () => void;
  /** Ticket 41: öffnet das Impressum und schliesst das Fenster. */
  impressumOeffnen: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const { sprache, aendern: spracheAendern } = useSprache();
  const [kontoOffen, setKontoOffen] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);
  const [loescht, setLoescht] = useState(false);
  const [passwort, setPasswort] = useState("");
  const [passwortFalsch, setPasswortFalsch] = useState(false);
  const [hintergrund, setHintergrund] = useState(props.hintergrund);
  const [gescheitert, setGescheitert] = useState(false);
  const e = props.einstellungen;
  const v = props.profil?.verbrauch;
  // Ticket 51: Modellzugang der Person. Mit eigenem Schlüssel gilt kein Kostenlimit.
  const [zugang, setZugang] = useState<Modellzugang | null>(null);
  useEffect(() => {
    void modellzugangLaden().then((ergebnis) => {
      if (ergebnis.ok) setZugang(ergebnis.wert);
    });
  }, []);
  // Ticket 202: eigener Schlüssel für Jev, unabhängig vom Modus.
  const [dienste, setDienste] = useState<DienstschluesselStand | null>(null);
  useEffect(() => {
    void dienstschluesselLaden().then((ergebnis) => {
      if (ergebnis.ok) setDienste(ergebnis.wert);
    });
  }, []);
  const eigenerSchluessel = zugang?.stand.modus === "eigenerSchluessel";

  async function hintergrundSichern() {
    const neu = hintergrund.trim();
    if (neu === props.hintergrund) return;
    setGescheitert(!(await props.hintergrundSpeichern(neu)));
  }

  async function loeschen() {
    setLoescht(true);
    setPasswortFalsch(false);
    const ergebnis = await kontoLoeschen(passwort);
    setLoescht(false);
    if (ergebnis.ok) props.kontoGeloescht();
    else if (ergebnis.code === "falsches_passwort") setPasswortFalsch(true);
    else props.melden(t("fehler.allgemein"), true);
  }

  function loeschenAbbrechen() {
    setLoeschenFragen(false);
    setPasswort("");
    setPasswortFalsch(false);
  }

  return (
    <>
      <div className="einstellungen-hintergrund" onClick={props.schliessen} />
      <div className="einstellungen" role="dialog" aria-label={t("einstellungen.titel")}>
        <div className="einstellungen-kopf">
          <span className="einstellungen-titel">{t("einstellungen.titel")}</span>
          <button type="button" className="symbol" onClick={props.schliessen} title={t("einstellungen.schliessen")} aria-label={t("einstellungen.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>

        <span className="einstellungen-bereich">{t("einstellungen.bereich_konto")}</span>
        <div className="einstellungen-konto">
          <button
            type="button"
            className="einstellungen-aufklappen"
            aria-expanded={kontoOffen}
            onClick={() => {
              setKontoOffen(!kontoOffen);
            }}
          >
            <span className="wachsen">{t("einstellungen.konto")}</span>
            <Icon name={kontoOffen ? "expand_less" : "expand_more"} groesse={20} className="leise-symbol" />
          </button>
          {kontoOffen && (
            <div className="einstellungen-konto-inhalt">
              <label>
                {t("einstellungen.benutzername")}
                <input value={props.benutzername} readOnly />
              </label>
              <label>
                {t("einstellungen.hintergrund")}
                <textarea
                  value={hintergrund}
                  placeholder={t("einstellungen.hintergrund_beispiel")}
                  onChange={(ereignis) => {
                    setHintergrund(ereignis.target.value);
                  }}
                  className={gescheitert ? "ungespeichert" : ""}
                  onBlur={() => void hintergrundSichern()}
                />
              </label>
              {gescheitert && <span className="klein fehler">{t("einstellungen.ungespeichert")}</span>}
              <Blockierte melden={props.melden} />
              {v && (
                <>
                  <div className="verbrauch-kacheln">
                    <div title={t("einstellungen.kosten_monat")}>{v.dollarMonat === null ? t("einstellungen.kosten_unbekannt") : t("einstellungen.dollar", { dollar: v.dollarMonat.toFixed(2) })}</div>
                    <div title={t("einstellungen.energie")}>{t("einstellungen.kwh", { kwh: v.kwhMonat.toFixed(1) })}</div>
                  </div>
                  <span className="klein leise">
                    {eigenerSchluessel
                      ? t("einstellungen.ohne_limit")
                      : t("einstellungen.rest_woche", { rest: v.restWoche.toFixed(2), limit: v.limitWoche.toFixed(2) })}
                  </span>
                </>
              )}
              <a className="einstellungen-herunterladen" href={DATEN_EXPORT} download>
                <Icon name="download" groesse={17} />
                {t("einstellungen.herunterladen")}
              </a>
              {loeschenFragen ? (
                <form
                  className="einstellungen-loeschen-frage"
                  role="group"
                  aria-label={t("einstellungen.loeschen")}
                  onSubmit={(ereignis) => {
                    ereignis.preventDefault();
                    void loeschen();
                  }}
                >
                  <span>{t("einstellungen.loeschen_frage")}</span>
                  <span>
                    {t("einstellungen.loeschen_export")}{" "}
                    <a href={DATEN_EXPORT} download>
                      {t("einstellungen.herunterladen")}
                    </a>
                  </span>
                  <label>
                    {t("einstellungen.loeschen_passwort")}
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={passwort}
                      onChange={(ereignis) => {
                        setPasswort(ereignis.target.value);
                        setPasswortFalsch(false);
                      }}
                    />
                  </label>
                  {passwortFalsch && <span className="klein fehler">{t("einstellungen.falsches_passwort")}</span>}
                  <div className="einstellungen-loeschen-knoepfe">
                    <button type="button" className="einstellungen-abbrechen" onClick={loeschenAbbrechen}>
                      {t("einstellungen.abbrechen")}
                    </button>
                    <button type="submit" className="einstellungen-loeschen-ja" disabled={loescht || passwort === ""}>
                      {t("einstellungen.loeschen_bestaetigen")}
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="einstellungen-loeschen"
                  onClick={() => {
                    setLoeschenFragen(true);
                  }}
                >
                  {t("einstellungen.loeschen")}
                </button>
              )}
            </div>
          )}
        </div>

        {zugang && <Modellzugangbereich zugang={zugang} geaendert={setZugang} />}
        {dienste && <Dienstschluesselbereich dienst="typesafe" stand={dienste} geaendert={setDienste} />}
        {dienste && <Dienstschluesselbereich dienst="deepgram" stand={dienste} geaendert={setDienste} />}

        <div className="einstellungen-zeile">
          <span className="wachsen">{t("einstellungen.sprache")}</span>
          <div className="einstellungen-sprache" role="group" aria-label={t("einstellungen.sprache")}>
            {spracheSchema.options.map((s) => (
              <button
                key={s}
                type="button"
                className={s === sprache ? "an" : ""}
                aria-pressed={s === sprache}
                onClick={() => {
                  spracheAendern(s);
                  void einstellungenAendern({ sprache: s }).then((ergebnis) => {
                    if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
                  });
                }}
              >
                {t(`sprache.${s}`)}
              </button>
            ))}
          </div>
        </div>

        <span className="einstellungen-bereich">{t("einstellungen.bereich_session")}</span>
        <div className="einstellungen-karte">
          <Schalterzeile
            name="mitschrift.automatisch"
            hilfe="mitschrift.automatisch_hilfe"
            an={e.mitschriftAutomatisch}
            umschalten={(an) => {
              props.aendern({ mitschriftAutomatisch: an });
            }}
          />
          <Schalterzeile
            name="einstellungen.zwischenfrage"
            hilfe="einstellungen.zwischenfrage_hilfe"
            an={e.zwischenfrage}
            umschalten={(an) => {
              props.aendern({ zwischenfrage: an });
            }}
          />
          {e.zwischenfrage && (
            <Zahlzeile
              name="einstellungen.erscheint_nach"
              einheit="einstellungen.sekunden"
              wert={e.zwischenfrageSekunden}
              min={ZWISCHENFRAGE_SEKUNDEN_MIN}
              max={ZWISCHENFRAGE_SEKUNDEN_MAX}
              unter
              aendern={(n) => {
                props.aendern({ zwischenfrageSekunden: n });
              }}
            />
          )}
          {e.zwischenfrage && (
            <Schalterzeile
              name="einstellungen.karteikarten_alle_themen"
              hilfe="einstellungen.karteikarten_alle_themen_hilfe"
              an={e.karteikartenAlleThemen}
              umschalten={(an) => {
                props.aendern({ karteikartenAlleThemen: an });
              }}
            />
          )}
          <Schalterzeile
            name="einstellungen.countdown"
            an={e.countdown}
            umschalten={(an) => {
              props.aendern({ countdown: an });
            }}
          />
          {e.countdown && (
            <Zahlzeile
              name="einstellungen.zeitlimite"
              einheit="einstellungen.sekunden"
              wert={e.countdownSekunden}
              min={COUNTDOWN_SEKUNDEN_MIN}
              max={COUNTDOWN_SEKUNDEN_MAX}
              schritt={10}
              unter
              aendern={(n) => {
                props.aendern({ countdownSekunden: n });
              }}
            />
          )}
          <Schalterzeile
            name="einstellungen.nachfrage"
            hilfe="einstellungen.nachfrage_hilfe"
            an={e.nachfrageBeiStille}
            umschalten={(an) => {
              props.aendern({ nachfrageBeiStille: an });
            }}
          />
          <Schalterzeile
            name="einstellungen.ablenkung"
            hilfe="einstellungen.ablenkung_hilfe"
            an={e.ablenkungsHinweis}
            umschalten={(an) => {
              props.aendern({ ablenkungsHinweis: an });
            }}
          />
          <Zahlzeile
            name="einstellungen.pause"
            einheit="einstellungen.minuten"
            wert={e.pomodoroPause}
            min={POMODORO_PAUSE_MIN}
            max={POMODORO_PAUSE_MAX}
            aendern={(n) => {
              props.aendern({ pomodoroPause: n });
            }}
          />
        </div>

        <Turnysart einstellungen={e} aendern={props.aendern} />

        <span className="einstellungen-bereich">{t("einstellungen.bereich_anzeige")}</span>
        <div className="einstellungen-karte">
          <Schalterzeile
            name="einstellungen.xp"
            hilfe="einstellungen.xp_hilfe"
            an={e.xpAnzeigen}
            umschalten={(an) => {
              props.aendern({ xpAnzeigen: an });
            }}
          />
          <Schalterzeile
            name="einstellungen.stricken"
            hilfe="einstellungen.stricken_hilfe"
            an={e.stricken}
            umschalten={(an) => {
              props.aendern({ stricken: an });
            }}
          />
        </div>

        <Hilfebereich datenschutzOeffnen={props.datenschutzOeffnen} impressumOeffnen={props.impressumOeffnen} />
      </div>
    </>
  );
}

/**
 * Ticket 90: "Turnys Art", fehlt im Mockup (Ausnahme in 00-ueberblick.md). Zwei Häkchen, frei kombinierbar, und ein
 * eigener Text, der wie "Hintergrund" beim Verlassen des Felds gespeichert wird. Das ⓘ sagt, dass nur der Ton sich ändert.
 */
/**
 * Ticket 182: wen die Person blockiert hat, mit "Zurücknehmen". Nur wer blockiert hat, sieht den Eintrag. Die Freundschaft
 * kommt nicht zurück (04-oberflaeche.md, "Freunde"). Ohne Blockierte steht hier nichts.
 */
function Blockierte(props: { melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const [namen, setNamen] = useState<string[]>([]);
  useEffect(() => {
    void blockierteLaden().then((ergebnis) => {
      if (ergebnis.ok) setNamen(ergebnis.wert);
    });
  }, []);

  async function zuruecknehmen(name: string) {
    const ergebnis = await entblocken(name);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setNamen((alt) => alt.filter((n) => n !== name));
    props.melden(t("einstellungen.entblockt", { name }));
  }

  if (namen.length === 0) return null;
  return (
    <div className="einstellungen-blockiert">
      <span className="klein leise" id="einstellungen-blockiert">
        {t("einstellungen.blockiert")}
      </span>
      <ul aria-labelledby="einstellungen-blockiert">
        {namen.map((name) => (
          <li key={name}>
            <span className="wachsen">{name}</span>
            <button
              type="button"
              aria-label={`${t("einstellungen.blockieren_zuruecknehmen")} ${name}`}
              onClick={() => void zuruecknehmen(name)}
            >
              {t("einstellungen.blockieren_zuruecknehmen")}
            </button>
          </li>
        ))}
      </ul>
      <span className="klein leise">{t("einstellungen.blockiert_hinweis")}</span>
    </div>
  );
}

function Turnysart(props: { einstellungen: Einstellungen; aendern: (neu: Partial<Einstellungen>) => void }) {
  const t = useT();
  const e = props.einstellungen;
  const [text, setText] = useState(e.turnyEigenerText);
  useEffect(() => {
    setText(e.turnyEigenerText);
  }, [e.turnyEigenerText]);
  const haekchen = (name: Schluessel, an: boolean, feld: "turnyBegeistert" | "turnyErmutigend") => (
    <label className="einstellungen-zeile">
      <span className="wachsen">{t(name)}</span>
      <input
        type="checkbox"
        checked={an}
        onChange={(ereignis) => {
          props.aendern({ [feld]: ereignis.target.checked });
        }}
      />
    </label>
  );
  return (
    <>
      <span className="einstellungen-bereich">
        {t("einstellungen.bereich_art")}
        <span className="einstellungen-info" title={t("einstellungen.art_hilfe")} aria-label={t("einstellungen.art_hilfe")}>
          {" "}
          <Icon name="info" groesse={15} />
        </span>
      </span>
      <div className="einstellungen-karte">
        {haekchen("einstellungen.art_begeistert", e.turnyBegeistert, "turnyBegeistert")}
        {haekchen("einstellungen.art_ermutigend", e.turnyErmutigend, "turnyErmutigend")}
        <label className="einstellungen-art-text">
          {t("einstellungen.art_eigener_text")}
          <textarea
            value={text}
            maxLength={TURNY_EIGENER_TEXT_MAX}
            placeholder={t("einstellungen.art_beispiel")}
            onChange={(ereignis) => {
              setText(ereignis.target.value);
            }}
            onBlur={() => {
              const neu = text.trim();
              if (neu !== e.turnyEigenerText) props.aendern({ turnyEigenerText: neu });
            }}
          />
        </label>
      </div>
    </>
  );
}

/** Eine Zeile mit Umschalter wie im Mockup. `hilfe` erscheint wie dort beim Zeigen auf das ⓘ. */
function Schalterzeile(props: { name: Schluessel; hilfe?: Schluessel; an: boolean; umschalten: (an: boolean) => void }) {
  const t = useT();
  return (
    <div className="einstellungen-zeile">
      <span className="wachsen">
        {t(props.name)}
        {props.hilfe && (
          <span className="einstellungen-info" title={t(props.hilfe)} aria-label={t(props.hilfe)}>
            {" "}
            <Icon name="info" groesse={15} />
          </span>
        )}
      </span>
      <button
        type="button"
        role="switch"
        className={props.an ? "schalter an" : "schalter"}
        aria-checked={props.an}
        aria-label={t(props.name)}
        onClick={() => {
          props.umschalten(!props.an);
        }}
      >
        <span />
      </button>
    </div>
  );
}

/**
 * Eine Zeile mit Zahlfeld. Ein Wert innerhalb der Grenzen gilt beim Tippen; ein Wert ausserhalb oder ein leeres Feld
 * springt beim Verlassen auf den letzten gültigen Wert zurück. `unter`: eingerückt unter dem Schalter davor, wie im Mockup.
 */
function Zahlzeile(props: {
  name: Schluessel;
  einheit: Schluessel;
  wert: number;
  min: number;
  max: number;
  schritt?: number;
  unter?: boolean;
  aendern: (n: number) => void;
}) {
  const t = useT();
  const [text, setText] = useState(String(props.wert));
  useEffect(() => {
    setText(String(props.wert));
  }, [props.wert]);
  return (
    <div className={props.unter ? "einstellungen-zeile einstellungen-unter" : "einstellungen-zeile"}>
      <span className="wachsen">{t(props.name)}</span>
      <input
        type="number"
        min={props.min}
        max={props.max}
        step={props.schritt ?? 1}
        aria-label={t(props.name)}
        value={text}
        onChange={(ereignis) => {
          setText(ereignis.target.value);
          const n = Number(ereignis.target.value);
          if (ereignis.target.value !== "" && Number.isInteger(n) && n >= props.min && n <= props.max) props.aendern(n);
        }}
        onBlur={() => {
          setText(String(props.wert));
        }}
      />
      <span className="einstellungen-einheit">{t(props.einheit)}</span>
    </div>
  );
}

/** Die Einstellungen aus der Antwort des Servers. */
export function einstellungenAus(ich: Ich): Einstellungen {
  return {
    ablenkungsHinweis: ich.ablenkungsHinweis,
    pomodoroPause: ich.pomodoroPause,
    countdown: ich.countdown,
    countdownSekunden: ich.countdownSekunden,
    mitschriftAutomatisch: ich.mitschriftAutomatisch,
    zwischenfrage: ich.zwischenfrage,
    zwischenfrageSekunden: ich.zwischenfrageSekunden,
    karteikartenAlleThemen: ich.karteikartenAlleThemen,
    xpAnzeigen: ich.xpAnzeigen,
    stricken: ich.stricken,
    nachfrageBeiStille: ich.nachfrageBeiStille,
    turnyBegeistert: ich.turnyBegeistert,
    turnyErmutigend: ich.turnyErmutigend,
    turnyEigenerText: ich.turnyEigenerText,
  };
}
