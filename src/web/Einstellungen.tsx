import { alleOriginalseiten } from "../shared/seitenbereich";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  COUNTDOWN_SEKUNDEN_MAX,
  COUNTDOWN_SEKUNDEN_MIN,
  BEISPIELSEITEN_MAX,
  BILDKRITERIUM_MAX,
  LEITLINIEN_WEBSITES_MAX,
  POMODORO_PAUSE_MAX,
  POMODORO_PAUSE_MIN,
  spracheSchema,
  TURNY_EIGENER_TEXT_MAX,
  ZEITFAKTOR_MAX,
  ZEITFAKTOR_MIN,
  ZEITFAKTOR_SCHRITT,
  ZUSAMMENFASSEN_AB_MAX,
  ZUSAMMENFASSEN_AB_MIN,
  ZWISCHENFRAGE_SEKUNDEN_MAX,
  ZWISCHENFRAGE_SEKUNDEN_MIN,
  websiteNormalisieren,
  type Beispieldokument,
  type Beispielseite,
  type Ich,
  type DienstschluesselStand,
  type Modellzugang,
  type Modus,
  type Profil,
} from "../shared/schemas";
import { UHRZEIT, type Erinnerung, type ErinnerungZugang } from "../shared/erinnerung";
import type { Schluessel } from "../shared/woerterbuch";
import { beispieldokumenteLaden, bildkriteriumVorschlagen, blockierteLaden, DATEN_EXPORT, dienstschluesselLaden, einstellungenAendern, entblocken, kontoLoeschen, modellzugangLaden, turnedZuruecksetzen, type Ergebnis } from "./api";
import { browserZuruecksetzen } from "./zuruecksetzen";
import { Anweisungen } from "./Anweisungen";
import { SCHAUFENSTER } from "./Einrichten";
import { Dienstschluesselbereich, Modellbereich, turnyVerbunden } from "./Modellzugang";
import { Hilfebereich } from "./Hilfe";
import { useEscape } from "./escape";
import { GUTTUN_ANKER, Guttunliste } from "./Guttun";
import { VORLAGEN_ANKER } from "./Filterwahl";
import { Sicherungsbereich } from "./Sicherung";
import { Vorlagenzeile, type Verlassen } from "./Vorlagen";
import { useSprache, useT } from "./sprache";
import { Icon, type IconName } from "./Icon";
import { angepassteMinuten, minutenText } from "./themenstand";
import { signaltonSpielen } from "./signalton";

declare global {
  interface Window {
    turnedErinnerung?: ErinnerungZugang;
  }
}

/** Was die Person im Fenster "Einstellungen" wählt und was Ansichten tief unten lesen, etwa die Zwischenfrage. */
export type Einstellungen = Pick<
  Ich,
  | "ablenkungsHinweis"
  | "pomodoroPause"
  | "pausenton"
  | "countdown"
  | "countdownSekunden"
  | "mitschriftAutomatisch"
  | "zwischenfrage"
  | "zwischenfrageSekunden"
  | "zusammenfassenAb"
  | "karteikartenAlleThemen"
  | "zahlenImZusammenhang"
  | "xpAnzeigen"
  | "streakAnzeigen"
  | "verwaltungAnzeigen"
  | "kontextGetrennt"
  | "stricken"
  | "nachfrageBeiStille"
  | "turnyBegeistert"
  | "turnyErmutigend"
  | "turnyEigenerText"
  | "uebersichtAusgeblendet"
  | "leitlinienWebsites"
  | "bildkriterium"
  | "mistralOcr"
  | "tagEndetUm"
  | "zeitfaktor"
  | "ressourcen"
  | "feiern"
>;

/** Startwerte wie auf dem Server, nur für Ansichten ausserhalb von `Start`, etwa in Tests einzelner Teile. */
const STANDARD: Einstellungen = {
  ablenkungsHinweis: true,
  pomodoroPause: 5,
  pausenton: true,
  countdown: false,
  countdownSekunden: 90,
  mitschriftAutomatisch: true,
  zwischenfrage: true,
  zwischenfrageSekunden: 5,
  zusammenfassenAb: ZUSAMMENFASSEN_AB_MAX,
  karteikartenAlleThemen: false,
  zahlenImZusammenhang: true,
  xpAnzeigen: true,
  streakAnzeigen: true,
  verwaltungAnzeigen: true,
  kontextGetrennt: false,
  stricken: true,
  nachfrageBeiStille: true,
  turnyBegeistert: false,
  turnyErmutigend: false,
  turnyEigenerText: "",
  uebersichtAusgeblendet: [],
  leitlinienWebsites: [],
  bildkriterium: "",
  mistralOcr: true,
  tagEndetUm: "00:00",
  zeitfaktor: 1,
  ressourcen: [],
  feiern: [],
};

export const EinstellungenKontext = createContext<Einstellungen>(STANDARD);

/** Die aktuellen Einstellungen der Person. `Start` hält sie und gibt sie über `EinstellungenKontext` weiter. */
export function useEinstellungen(): Einstellungen {
  return useContext(EinstellungenKontext);
}

/** Ticket 283: die Bereiche im Menü links, in dieser Reihenfolge. Jede Einstellung steht in genau einem. */
const BEREICHE = ["konto", "lernen", "anweisungen", "schluessel", "darstellung", "daten", "hilfe"] as const;
export type Bereich = (typeof BEREICHE)[number];

/** Ticket 305: Wohin das Fenster beim Öffnen springt, ein Bereich und darin eine Überschrift mit dieser id. */
export interface EinstellungenZiel {
  bereich: Bereich;
  anker?: string;
}

/** Ticket 305: öffnet die Einstellungen an einer Stelle, wo kein Knopf der Seitenleiste in der Nähe ist. */
export const EinstellungenOeffnenKontext = createContext<((ziel: EinstellungenZiel) => void) | null>(null);
/** Ticket 433: das Icon vor dem Namen im Menü links, je Bereich ein eigenes. "person" für das Konto wie im Mockup. */
const BEREICHSICON: Record<Bereich, IconName> = {
  konto: "person",
  lernen: "school",
  anweisungen: "edit_note",
  schluessel: "key",
  darstellung: "visibility",
  daten: "folder",
  hilfe: "help",
};
const BEREICHSNAME: Record<Bereich, Schluessel> = {
  konto: "einstellungen.konto",
  lernen: "einstellungen.bereich_lernen",
  anweisungen: "anweisungen.titel",
  schluessel: "einstellungen.bereich_schluessel",
  darstellung: "einstellungen.bereich_darstellung",
  daten: "einstellungen.bereich_daten",
  hilfe: "hilfe.titel",
};

/**
 * Die Einstellungen im Vollbild (Ticket 283, entschieden am 20.12.2026 vom Gründer, ersetzt das schmale Fenster des
 * Mockups aus Ticket 40): links das Menü der Bereiche, rechts der gewählte Bereich. Jede Änderung gilt sofort und wird
 * gespeichert. Im Konto stehen Benutzername, Hintergrund, Blockierte, Kosten und Energie dieses Monats mit dem Rest des
 * Kostenlimits dieser Woche (Ticket 38) und "Abmelden" (Ticket 248); die Energie ist eine Schätzung ohne Quelle,
 * siehe `KWH_PRO_MILLION_TOKENS` in src/server/profil.ts. Der Benutzername ist nur zu sehen, ihn vergibt der Gründer.
 * "Konto löschen" im Bereich "Daten" fragt einmal nach, weist dabei auf "Meine Daten herunterladen" hin und verlangt
 * das Passwort (Ticket 165); erst dann löscht der Server alles sofort und endgültig. "Turned zurücksetzen" darüber fragt
 * ebenso (Ticket 623).
 */
export function Einstellungsfenster(props: {
  /** Ticket 38: Verbrauch für die Kacheln im Konto, `null` solange er lädt. */
  profil: Profil | null;
  benutzername: string;
  /** Ticket 649: Nur Administratoren sehen den Schalter für das Symbol "Verwaltung". */
  administrator: boolean;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  einstellungen: Einstellungen;
  aendern: (neu: Partial<Einstellungen>) => void;
  /** Ticket 248: Abmelden steht hier im Konto, nicht mehr im Kopf. */
  abmelden: () => void;
  /** Das Konto ist gelöscht, die Person damit abgemeldet. */
  kontoGeloescht: () => void;
  /** Ticket 41: öffnet die Seite "Transparenz und Datenschutz" und schliesst das Fenster. */
  datenschutzOeffnen: () => void;
  /** Ticket 41: öffnet das Impressum und schliesst das Fenster. */
  impressumOeffnen: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  schliessen: () => void;
  /** Ticket 305: Ohne Ziel öffnet das Fenster beim Konto. */
  ziel?: EinstellungenZiel;
}) {
  const t = useT();
  // Escape trifft nichts unter diesem Fenster, etwa Turnys laufende Antwort.
  useEscape(true, () => undefined);
  const { sprache, aendern: spracheAendern } = useSprache();
  // Ticket 484: Mit offenen Änderungen an einer Vorlage fragt deren Formular, bevor Bereich oder Fenster wechseln.
  const vorlageVerlassen = useRef<Verlassen | null>(null);
  const nachRueckfrage: Verlassen = (weiter) => { (vorlageVerlassen.current ?? ((w) => { w(); }))(weiter); };
  const [bereich, setBereich] = useState<Bereich>(props.ziel?.bereich ?? "konto");
  const anker = props.ziel?.anker;
  useEffect(() => {
    if (anker) document.getElementById(anker)?.scrollIntoView({ block: "start" });
  }, [anker]);
  // Ticket 623: "Auch Einstellungen zurücksetzen", vorgewählt.
  const [auchEinstellungen, setAuchEinstellungen] = useState(true);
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
  const modus = zugang?.stand.modus ?? "turned";

  async function hintergrundSichern() {
    const neu = hintergrund.trim();
    if (neu === props.hintergrund) return;
    setGescheitert(!(await props.hintergrundSpeichern(neu)));
  }

  return (
    <div className="einstellungen" role="dialog" aria-modal="true" aria-label={t("einstellungen.titel")}>
      <div className="einstellungen-kopf">
        <span className="einstellungen-titel">{t("einstellungen.titel")}</span>
        <button type="button" className="symbol" onClick={() => { nachRueckfrage(props.schliessen); }} title={t("einstellungen.schliessen")} aria-label={t("einstellungen.schliessen")}>
          <Icon name="close" groesse={18} />
        </button>
      </div>
      <div className="einstellungen-rumpf">
        <nav className="einstellungen-menue" aria-label={t("einstellungen.menue")}>
          {BEREICHE.map((b) => (
            <button
              key={b}
              type="button"
              className={b === bereich ? "an" : ""}
              aria-current={b === bereich ? "page" : undefined}
              onClick={() => {
                nachRueckfrage(() => { setBereich(b); });
              }}
            >
              <Icon name={BEREICHSICON[b]} groesse={20} />
              <span>{t(BEREICHSNAME[b])}</span>
            </button>
          ))}
        </nav>
        <section className="einstellungen-inhalt" aria-label={t(BEREICHSNAME[bereich])}>
          <h2 className="einstellungen-ueberschrift">{t(BEREICHSNAME[bereich])}</h2>
          {bereich === "konto" && (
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
              {v && <Wochenverbrauch verbrauch={v} modus={modus} />}
              {props.administrator && (
                <Schalterzeile
                  name="einstellungen.verwaltung"
                  hilfe="einstellungen.verwaltung_hilfe"
                  an={e.verwaltungAnzeigen}
                  umschalten={(an) => {
                    props.aendern({ verwaltungAnzeigen: an });
                  }}
                />
              )}
              <button type="button" className="einstellungen-abmelden" onClick={props.abmelden}>
                {t("start.abmelden")}
              </button>
            </div>
          )}
          {bereich === "lernen" && (
            <>
              <span className="einstellungen-bereich">{t("vorlagen.gruppe")}</span>
              <Vorlagenzeile offen={anker === VORLAGEN_ANKER} verlassen={vorlageVerlassen} melden={props.melden} />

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
                  name="einstellungen.kontext_getrennt"
                  hilfe="einstellungen.kontext_getrennt_hilfe"
                  an={e.kontextGetrennt}
                  umschalten={(an) => {
                    props.aendern({ kontextGetrennt: an });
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
                  name="einstellungen.zahlen"
                  hilfe="einstellungen.zahlen_hilfe"
                  an={e.zahlenImZusammenhang}
                  umschalten={(an) => {
                    props.aendern({ zahlenImZusammenhang: an });
                  }}
                />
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
                <Schalterzeile
                  name="einstellungen.pausenton"
                  hilfe="einstellungen.pausenton_hilfe"
                  an={e.pausenton}
                  umschalten={(an) => {
                    if (an) void signaltonSpielen("pause");
                    props.aendern({ pausenton: an });
                  }}
                />
                <Erinnerungszeilen melden={props.melden} />
                <Uhrzeitzeile
                  name="einstellungen.tag_endet_um"
                  hilfe="einstellungen.tag_endet_um_hilfe"
                  wert={e.tagEndetUm}
                  aendern={(uhrzeit) => {
                    props.aendern({ tagEndetUm: uhrzeit });
                  }}
                />
                <Zeitfaktor
                  wert={e.zeitfaktor}
                  aendern={(n) => {
                    props.aendern({ zeitfaktor: n });
                  }}
                />
              </div>

              <span className="einstellungen-bereich" id={GUTTUN_ANKER}>
                {t("guttun.bereich")}
              </span>
              <Guttunliste
                liste="ressourcen"
                eintraege={e.ressourcen}
                aendern={(ressourcen) => {
                  props.aendern({ ressourcen });
                }}
              />
              <Guttunliste
                liste="feiern"
                eintraege={e.feiern}
                aendern={(feiern) => {
                  props.aendern({ feiern });
                }}
              />

              <span className="einstellungen-bereich" id="einstellungen-evidenz">
                {t("einstellungen.bereich_evidenz")}
              </span>
              <LeitlinienWebsites
                websites={e.leitlinienWebsites}
                aendern={(neu) => {
                  props.aendern({ leitlinienWebsites: neu });
                }}
              />

              <Bildkriterium
                satz={e.bildkriterium}
                aendern={(neu) => {
                  props.aendern({ bildkriterium: neu });
                }}
              />
            </>
          )}
          {bereich === "anweisungen" && (
            <Anweisungen melden={props.melden}>
              <Turnysart einstellungen={e} aendern={props.aendern} />
            </Anweisungen>
          )}
          {bereich === "schluessel" && (
            <>
              {/* Ticket 332: dieselbe Übersicht wie in der Verwaltung, Mistral OCR steht nicht im Weg. */}
              {zugang && dienste && <Modellbereich zugang={zugang} geaendert={setZugang} dienste={dienste} diensteGeaendert={setDienste} />}
              <Zahlzeile
                name="einstellungen.zusammenfassen_ab"
                hilfe="einstellungen.zusammenfassen_ab_hilfe"
                einheit="einstellungen.tokens"
                wert={e.zusammenfassenAb}
                min={ZUSAMMENFASSEN_AB_MIN}
                max={ZUSAMMENFASSEN_AB_MAX}
                schritt={1000}
                aendern={(n) => {
                  props.aendern({ zusammenfassenAb: n });
                }}
              />
              {dienste && (
                <Dienstschluesselbereich
                  dienst="mistral"
                  stand={dienste}
                  geaendert={setDienste}
                  schalter={{
                    an: e.mistralOcr,
                    zeile: <Schalterzeile name="mistralschluessel.verwenden" an={e.mistralOcr} umschalten={(an) => { props.aendern({ mistralOcr: an }); }} />,
                  }}
                />
              )}
            </>
          )}
          {bereich === "darstellung" && (
            <>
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
                  name="einstellungen.streak"
                  hilfe="einstellungen.streak_hilfe"
                  an={e.streakAnzeigen}
                  umschalten={(an) => {
                    props.aendern({ streakAnzeigen: an });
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
            </>
          )}
          {bereich === "daten" && (
            <div className="einstellungen-konto-inhalt">
              <a className="einstellungen-herunterladen" href={DATEN_EXPORT} download>
                <Icon name="download" groesse={17} />
                {t("einstellungen.herunterladen")}
              </a>
              <Sicherungsbereich />
              <Loeschfrage
                name="einstellungen.zuruecksetzen"
                frage="einstellungen.zuruecksetzen_frage"
                passwortName="einstellungen.zuruecksetzen_passwort"
                falsch="einstellungen.zuruecksetzen_falsch"
                ja="einstellungen.zuruecksetzen_ja"
                loeschen={(passwort) => turnedZuruecksetzen({ passwort, einstellungen: auchEinstellungen })}
                geloescht={async () => {
                  await browserZuruecksetzen(auchEinstellungen);
                  // Neu laden statt den Zustand leeren: Keine Ansicht darf noch Gelöschtes halten.
                  window.location.assign("/");
                }}
                abgebrochen={() => {
                  setAuchEinstellungen(true);
                }}
                melden={props.melden}
              >
                <label className="einstellungen-zeile einstellungen-zuruecksetzen-wahl">
                  <input
                    type="checkbox"
                    checked={auchEinstellungen}
                    onChange={(ereignis) => {
                      setAuchEinstellungen(ereignis.target.checked);
                    }}
                  />
                  <span>
                    {t("einstellungen.zuruecksetzen_auch")}
                    <span className="klein leise">{t("einstellungen.zuruecksetzen_auch_hilfe")}</span>
                  </span>
                </label>
              </Loeschfrage>
              <Loeschfrage
                name="einstellungen.loeschen"
                frage="einstellungen.loeschen_frage"
                passwortName="einstellungen.loeschen_passwort"
                falsch="einstellungen.falsches_passwort"
                ja="einstellungen.loeschen_bestaetigen"
                loeschen={kontoLoeschen}
                geloescht={props.kontoGeloescht}
                melden={props.melden}
              />
            </div>
          )}
          {bereich === "hilfe" && <Hilfebereich ohneTitel demoGeht={SCHAUFENSTER || (zugang && turnyVerbunden(zugang))} verbinden={() => { setBereich("schluessel"); }} datenschutzOeffnen={props.datenschutzOeffnen} impressumOeffnen={props.impressumOeffnen} />}
        </section>
      </div>
    </div>
  );
}

/**
 * Ein Knopf, der erst nach einer Rückfrage löscht: Warnung, Hinweis auf "Meine Daten herunterladen" und Passwort. Für
 * "Konto löschen" (Ticket 165) und "Turned zurücksetzen" (Ticket 623), das unter der Warnung noch ein Häkchen hat.
 */
function Loeschfrage(props: {
  name: Schluessel;
  frage: Schluessel;
  passwortName: Schluessel;
  falsch: Schluessel;
  ja: Schluessel;
  loeschen: (passwort: string) => Promise<Ergebnis<null>>;
  geloescht: () => void | Promise<void>;
  abgebrochen?: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const [loescht, setLoescht] = useState(false);
  const [passwort, setPasswort] = useState("");
  const [passwortFalsch, setPasswortFalsch] = useState(false);

  async function loeschen() {
    setLoescht(true);
    setPasswortFalsch(false);
    const ergebnis = await props.loeschen(passwort);
    if (ergebnis.ok) await props.geloescht();
    else if (ergebnis.code === "falsches_passwort") setPasswortFalsch(true);
    else props.melden(t("fehler.allgemein"), true);
    setLoescht(false);
  }

  if (!offen) {
    return (
      <button
        type="button"
        className="einstellungen-loeschen"
        onClick={() => {
          setOffen(true);
        }}
      >
        {t(props.name)}
      </button>
    );
  }
  return (
    <form
      className="einstellungen-loeschen-frage"
      role="group"
      aria-label={t(props.name)}
      onSubmit={(ereignis) => {
        ereignis.preventDefault();
        void loeschen();
      }}
    >
      <span>{t(props.frage)}</span>
      {props.children}
      <span>
        {t("einstellungen.loeschen_export")}{" "}
        <a href={DATEN_EXPORT} download>
          {t("einstellungen.herunterladen")}
        </a>
      </span>
      <label>
        {t(props.passwortName)}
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
      {passwortFalsch && <span className="klein fehler">{t(props.falsch)}</span>}
      <div className="einstellungen-loeschen-knoepfe">
        <button
          type="button"
          className="einstellungen-abbrechen"
          onClick={() => {
            setOffen(false);
            setPasswort("");
            setPasswortFalsch(false);
            props.abgebrochen?.();
          }}
        >
          {t("einstellungen.abbrechen")}
        </button>
        <button type="submit" className="einstellungen-loeschen-ja" disabled={loescht || passwort === ""}>
          {t(props.ja)}
        </button>
      </div>
    </form>
  );
}

/**
 * Ticket 90: "Turnys Art", fehlt im Mockup (Ausnahme in 00-ueberblick.md). Zwei Häkchen, frei kombinierbar, und ein
 * eigener Text "Ton" (Name seit Ticket 531), der wie "Hintergrund" beim Verlassen des Felds gespeichert wird. Das ⓘ sagt, dass nur der Ton sich ändert.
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
            <button type="button" aria-label={`${t("einstellungen.blockieren_zuruecknehmen")} ${name}`} onClick={() => void zuruecknehmen(name)}>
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

/**
 * Ticket 345: der Satz, welche Bilder für die Person Lerninhalt sind (01-architektur.md, "Pipeline zum Einlesen", Punkt
 * 4). Sie schreibt ihn selbst oder wählt bis zu 3 Beispielseiten aus ihren PDFs, und das günstige Modell schlägt ihn vor.
 * Den Vorschlag übernimmt sie mit einem Klick und kann ihn danach ändern. Gespeichert wird erst beim Verlassen des Felds
 * oder beim Übernehmen. Die Beispielseiten bleiben nicht gespeichert, sie sind nur Eingabe für den Vorschlag.
 */
function Bildkriterium(props: { satz: string; aendern: (neu: string) => void }) {
  const t = useT();
  const [text, setText] = useState(props.satz);
  const [dokumente, setDokumente] = useState<Beispieldokument[] | null>(null);
  const [seiten, setSeiten] = useState<Beispielseite[]>([]);
  const [vorschlag, setVorschlag] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    setText(props.satz);
  }, [props.satz]);
  useEffect(() => {
    void beispieldokumenteLaden().then((ergebnis) => {
      setDokumente(ergebnis.ok ? ergebnis.wert : []);
    });
  }, []);

  function setzen(stelle: number, neu: Partial<Beispielseite>) {
    setSeiten((alt) => alt.map((s, i) => (i === stelle ? { ...s, ...neu } : s)));
  }

  async function vorschlagen() {
    setLaeuft(true);
    setFehler(null);
    setVorschlag(null);
    const ergebnis = await bildkriteriumVorschlagen(seiten);
    setLaeuft(false);
    if (ergebnis.ok) setVorschlag(ergebnis.wert.satz);
    else
      setFehler(
        t(
          ergebnis.code === "kostenlimit_erreicht"
            ? "einstellungen.bilder_kostenlimit"
            : ergebnis.code === "modell_ohne_bilder"
              ? "einstellungen.bilder_ohne_bilder"
              : "einstellungen.bilder_fehler",
        ),
      );
  }

  const erstes = dokumente?.[0];
  return (
    <>
      <span className="einstellungen-bereich" id="einstellungen-bilder">
        {t("einstellungen.bereich_bilder")}
      </span>
      <div className="einstellungen-karte einstellungen-bildkriterium">
        <span className="klein leise">{t("einstellungen.bilder_hilfe")}</span>
        <label className="einstellungen-art-text">
          {t("einstellungen.bilder_satz")}
          <textarea
            value={text}
            maxLength={BILDKRITERIUM_MAX}
            placeholder={t("einstellungen.bilder_platzhalter")}
            onChange={(ereignis) => {
              setText(ereignis.target.value);
            }}
            onBlur={() => {
              const neu = text.trim();
              if (neu !== props.satz) props.aendern(neu);
            }}
          />
        </label>

        <span>{t("einstellungen.bilder_beispiele")}</span>
        <span className="klein leise">{t("einstellungen.bilder_beispiele_hilfe")}</span>
        {dokumente !== null && dokumente.length === 0 && <span className="klein leise">{t("einstellungen.bilder_keine_pdfs")}</span>}
        <ul aria-label={t("einstellungen.bilder_beispiele")}>
          {seiten.map((s, i) => {
            const d = dokumente?.find((x) => x.id === s.dokumentId);
            return (
              <li key={i} className="einstellungen-zeile">
                <select
                  className="wachsen"
                  aria-label={t("einstellungen.bilder_dokument")}
                  value={s.dokumentId}
                  onChange={(ereignis) => {
                    const neu = dokumente?.find((x) => x.id === ereignis.target.value);
                    if (neu) setzen(i, { dokumentId: neu.id, seite: neu.ersteSeite });
                  }}
                >
                  {dokumente?.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.dateiname}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t("einstellungen.bilder_seite")}
                  value={s.seite}
                  onChange={(ereignis) => {
                    setzen(i, { seite: Number(ereignis.target.value) });
                  }}
                >
                  {d && alleOriginalseiten(d).map((n) => <option key={n}>{n}</option>)}
                </select>
                <button
                  type="button"
                  className="symbol"
                  title={t("einstellungen.bilder_seite_entfernen")}
                  aria-label={t("einstellungen.bilder_seite_entfernen")}
                  onClick={() => {
                    setSeiten((alt) => alt.filter((_, j) => j !== i));
                  }}
                >
                  <Icon name="close" groesse={16} />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="einstellungen-zeile">
          {erstes && seiten.length < BEISPIELSEITEN_MAX && (
            <button
              type="button"
              className="neben"
              onClick={() => {
                setSeiten((alt) => [...alt, { dokumentId: erstes.id, seite: erstes.ersteSeite }]);
              }}
            >
              <Icon name="add" groesse={16} /> {t("einstellungen.bilder_seite_hinzufuegen")}
            </button>
          )}
          <button
            type="button"
            className="haupt"
            disabled={seiten.length === 0 || laeuft}
            onClick={() => {
              void vorschlagen();
            }}
          >
            {laeuft ? t("einstellungen.bilder_schlaegt_vor") : t("einstellungen.bilder_vorschlagen")}
          </button>
        </div>
        {vorschlag !== null && (
          <div className="einstellungen-vorschlag" role="status">
            <span className="klein leise">{t("einstellungen.bilder_vorschlag")}</span>
            <span>{vorschlag}</span>
            <div className="einstellungen-zeile">
              <button
                type="button"
                className="haupt"
                onClick={() => {
                  setText(vorschlag);
                  props.aendern(vorschlag);
                  setVorschlag(null);
                }}
              >
                {t("einstellungen.bilder_uebernehmen")}
              </button>
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setVorschlag(null);
                }}
              >
                {t("einstellungen.bilder_verwerfen")}
              </button>
            </div>
          </div>
        )}
        {fehler !== null && (
          <span className="klein fehler" role="alert">
            {fehler}
          </span>
        )}
      </div>
    </>
  );
}

/** Eine Zeile mit Umschalter wie im Mockup. `hilfe` erscheint wie dort beim Zeigen auf das ⓘ. */
/**
 * Ticket 305: die Websites für die Quellenart "Leitlinien & Behörden" der externen Evidenz (entschieden am 21.12.2026 vom
 * Gründer). turned gibt keine vor. Jede Zeile lässt sich ändern und mit dem Kreuz entfernen, das leere Feld darunter
 * nimmt eine neue auf. Eine Adresse wird zum Hostnamen, wie der Server sie speichert.
 */
function LeitlinienWebsites(props: { websites: string[]; aendern: (neu: string[]) => void }) {
  const t = useT();
  const { websites } = props;
  const [neu, setNeu] = useState("");
  const [falsch, setFalsch] = useState<string | null>(null);

  /** Setzt die Website an `stelle`, hinter der letzten heisst neu. Leer entfernt sie. Falsch: bleibt, wie sie war. */
  function setzen(stelle: number, eingabe: string) {
    const ohne = websites.filter((_, i) => i !== stelle);
    if (eingabe.trim() === "") {
      setFalsch(null);
      if (stelle < websites.length) props.aendern(ohne);
      return true;
    }
    const host = websiteNormalisieren(eingabe);
    if (host === null) {
      setFalsch(eingabe.trim());
      return false;
    }
    setFalsch(null);
    const liste = [...websites];
    liste.splice(stelle, stelle < websites.length ? 1 : 0, host);
    const einmal = [...new Set(liste)];
    if (einmal.join() !== websites.join()) props.aendern(einmal);
    return true;
  }

  return (
    <div className="einstellungen-karte einstellungen-websites">
      <span className="klein leise">{t("einstellungen.leitlinien_hilfe")}</span>
      <ul aria-label={t("einstellungen.leitlinien")}>
        {websites.map((w, i) => (
          <li key={w} className="einstellungen-zeile">
            <input
              className="wachsen"
              defaultValue={w}
              aria-label={t("einstellungen.leitlinien_website", { website: w })}
              onBlur={(e) => {
                if (!setzen(i, e.currentTarget.value)) e.currentTarget.value = w;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <button
              type="button"
              className="symbol"
              title={t("einstellungen.leitlinien_entfernen", { website: w })}
              aria-label={t("einstellungen.leitlinien_entfernen", { website: w })}
              onClick={() => {
                props.aendern(websites.filter((x) => x !== w));
              }}
            >
              <Icon name="close" groesse={16} />
            </button>
          </li>
        ))}
      </ul>
      {websites.length < LEITLINIEN_WEBSITES_MAX && (
        <form
          className="einstellungen-zeile"
          onSubmit={(e) => {
            e.preventDefault();
            if (setzen(websites.length, neu)) setNeu("");
          }}
        >
          <input
            className="wachsen"
            value={neu}
            placeholder={t("einstellungen.leitlinien_platzhalter")}
            aria-label={t("einstellungen.leitlinien_neu")}
            onChange={(e) => {
              setNeu(e.target.value);
            }}
          />
          <button type="submit" className="symbol" title={t("einstellungen.leitlinien_neu")} aria-label={t("einstellungen.leitlinien_neu")}>
            <Icon name="add" groesse={16} />
          </button>
        </form>
      )}
      {falsch !== null && (
        <span className="klein fehler" role="alert">
          {t("einstellungen.leitlinien_falsch", { eingabe: falsch })}
        </span>
      )}
    </div>
  );
}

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
 * Ticket 611: "Ans Lernen erinnern", nur in der Desktop-App. Dort gibt desktop/fenster/preload-turned.cjs den Zugang, im
 * Browser und im Schaufenster fehlt er, und die Zeilen erscheinen nicht. Die Wahl gilt für diesen Computer, nicht für das Konto.
 */
function Erinnerungszeilen(props: { melden: (text: string, fehler?: boolean) => void }) {
  const t = useT();
  const zugang = window.turnedErinnerung;
  const [stand, setStand] = useState<Erinnerung | null>(null);
  useEffect(() => {
    void zugang?.lesen().then(setStand);
  }, [zugang]);
  if (!zugang || !stand) return null;
  const setzen = async (an: boolean, uhrzeit: string) => {
    const neu = await zugang.setzen(an, uhrzeit);
    if (neu) setStand(neu);
    else props.melden(t("einstellungen.erinnern_fehler"), true);
  };
  return (
    <>
      <Schalterzeile name="einstellungen.erinnern" hilfe="einstellungen.erinnern_hilfe" an={stand.an} umschalten={(an) => void setzen(an, stand.uhrzeit)} />
      {stand.an && <Uhrzeitzeile name="einstellungen.erinnern_uhrzeit" wert={stand.uhrzeit} unter aendern={(uhrzeit) => void setzen(true, uhrzeit)} />}
    </>
  );
}

/**
 * Eine beliebige Uhrzeit, etwa "Tag endet um" (Ticket 359, entschieden am 22.12.2026 vom Gründer). Eine gültige Uhrzeit
 * gilt sofort, ein leeres Feld springt beim Verlassen auf den letzten Wert zurück.
 */
function Uhrzeitzeile(props: { name: Schluessel; hilfe?: Schluessel; wert: string; unter?: boolean; aendern: (uhrzeit: string) => void }) {
  const t = useT();
  const [text, setText] = useState(props.wert);
  useEffect(() => {
    setText(props.wert);
  }, [props.wert]);
  return (
    <div className={props.unter ? "einstellungen-zeile einstellungen-unter" : "einstellungen-zeile"}>
      <span className="wachsen">
        {t(props.name)}
        {props.hilfe && (
          <span className="einstellungen-info" title={t(props.hilfe)} aria-label={t(props.hilfe)}>
            {" "}
            <Icon name="info" groesse={15} />
          </span>
        )}
      </span>
      <input
        type="time"
        aria-label={t(props.name)}
        value={text}
        onChange={(ereignis) => {
          setText(ereignis.target.value);
          if (UHRZEIT.test(ereignis.target.value)) props.aendern(ereignis.target.value);
        }}
        onBlur={() => {
          setText(props.wert);
        }}
      />
    </div>
  );
}

/**
 * Ticket 431, entschieden am 23.12.2026 vom Gründer: Faktor für jede geschätzte Lernzeit des Kontos. Das Beispiel
 * darunter zeigt, was er mit 30 Minuten macht. Ein Wert ausserhalb von 0,5 bis 3 oder mit mehr als einer
 * Dezimalstelle gilt nicht, das Feld springt beim Verlassen zurück.
 */
function Zeitfaktor(props: { wert: number; aendern: (n: number) => void }) {
  const t = useT();
  const [text, setText] = useState(String(props.wert));
  useEffect(() => {
    setText(String(props.wert));
  }, [props.wert]);
  const n = Number(text);
  const gueltig = text.trim() !== "" && n >= ZEITFAKTOR_MIN && n <= ZEITFAKTOR_MAX && Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;
  const beispiel = 30;
  return (
    <>
      <div className="einstellungen-zeile">
        <span className="wachsen">
          {t("einstellungen.zeitfaktor")}
          <span className="einstellungen-info" title={t("einstellungen.zeitfaktor_hilfe")} aria-label={t("einstellungen.zeitfaktor_hilfe")}>
            {" "}
            <Icon name="info" groesse={15} />
          </span>
        </span>
        <input
          type="number"
          min={ZEITFAKTOR_MIN}
          max={ZEITFAKTOR_MAX}
          step={ZEITFAKTOR_SCHRITT}
          aria-label={t("einstellungen.zeitfaktor")}
          value={text}
          onChange={(ereignis) => {
            setText(ereignis.target.value);
            const neu = Number(ereignis.target.value);
            if (ereignis.target.value.trim() !== "" && neu >= ZEITFAKTOR_MIN && neu <= ZEITFAKTOR_MAX && Math.abs(neu * 10 - Math.round(neu * 10)) < 1e-9) props.aendern(neu);
          }}
          onBlur={() => {
            setText(String(props.wert));
          }}
        />
      </div>
      <span className="leise klein" data-testid="zeitfaktor-beispiel">
        {t("einstellungen.zeitfaktor_beispiel", {
          von: minutenText(beispiel),
          zu: minutenText(angepassteMinuten(beispiel, null, gueltig ? n : props.wert)),
        })}
      </span>
    </>
  );
}

/**
 * Eine Zeile mit Zahlfeld. Ein Wert innerhalb der Grenzen gilt beim Tippen; ein Wert ausserhalb oder ein leeres Feld
 * springt beim Verlassen auf den letzten gültigen Wert zurück. `unter`: eingerückt unter dem Schalter davor, wie im Mockup.
 */
function Zahlzeile(props: {
  name: Schluessel;
  hilfe?: Schluessel;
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
      <span className="wachsen">
        {t(props.name)}
        {props.hilfe && (
          <span className="einstellungen-info" title={t(props.hilfe)} aria-label={t(props.hilfe)}>
            {" "}
            <Icon name="info" groesse={15} />
          </span>
        )}
      </span>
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
    pausenton: ich.pausenton,
    countdown: ich.countdown,
    countdownSekunden: ich.countdownSekunden,
    mitschriftAutomatisch: ich.mitschriftAutomatisch,
    zwischenfrage: ich.zwischenfrage,
    zwischenfrageSekunden: ich.zwischenfrageSekunden,
    zusammenfassenAb: ich.zusammenfassenAb,
    karteikartenAlleThemen: ich.karteikartenAlleThemen,
    zahlenImZusammenhang: ich.zahlenImZusammenhang,
    xpAnzeigen: ich.xpAnzeigen,
    streakAnzeigen: ich.streakAnzeigen,
    verwaltungAnzeigen: ich.verwaltungAnzeigen,
    kontextGetrennt: ich.kontextGetrennt,
    stricken: ich.stricken,
    nachfrageBeiStille: ich.nachfrageBeiStille,
    turnyBegeistert: ich.turnyBegeistert,
    turnyErmutigend: ich.turnyErmutigend,
    turnyEigenerText: ich.turnyEigenerText,
    uebersichtAusgeblendet: ich.uebersichtAusgeblendet,
    leitlinienWebsites: ich.leitlinienWebsites,
    bildkriterium: ich.bildkriterium,
    mistralOcr: ich.mistralOcr,
    tagEndetUm: ich.tagEndetUm,
    zeitfaktor: ich.zeitfaktor,
    ressourcen: ich.ressourcen,
    feiern: ich.feiern,
  };
}

const WOCHE_MS = 7 * 24 * 60 * 60 * 1000;

/** Wo die Person ihren Verbrauch sieht, wenn das Kostenlimit nicht gilt. */
const VERBRAUCHSTEXT = {
  eigenerSchluessel: "einstellungen.verbrauch_beim_anbieter",
  claudeCode: "einstellungen.verbrauch_im_abo",
  chatgpt: "einstellungen.verbrauch_im_chatgpt",
  lokal: "einstellungen.verbrauch_lokal",
} as const;

/**
 * Ticket 319: Verbrauch der Woche als Balken wie auf der Nutzungsseite von Claude, nach der Vorlage
 * `work/prototyp-verbrauch-suche-nebenfenster.html`. Der Strich zeigt, wie viel der Woche vergangen ist. Mit eigenem
 * Schlüssel und über Claude Code (Ticket 466) oder ChatGPT (Ticket 584) gilt kein Kostenlimit: Die Zeile ist ausgegraut, ohne Prozent und Strich.
 */
function Wochenverbrauch({ verbrauch, modus }: { verbrauch: Profil["verbrauch"]; modus: Modus }) {
  const ohneLimit = modus !== "turned";
  const t = useT();
  const { sprache } = useSprache();
  const bis = new Date(verbrauch.bisWoche);
  const vergangen = Math.min(1, Math.max(0, 1 - (bis.getTime() - Date.now()) / WOCHE_MS));
  const tag = Math.min(7, Math.floor(vergangen * 7) + 1);
  const genutzt = verbrauch.limitWoche > 0 ? Math.min(1, Math.max(0, 1 - verbrauch.restWoche / verbrauch.limitWoche)) : 1;
  const prozent = Math.round(genutzt * 100);
  const zuruecksetzung = `${new Intl.DateTimeFormat(sprache, { weekday: "short" }).format(bis)}, ${new Intl.DateTimeFormat(sprache, { hour: "2-digit", minute: "2-digit" }).format(bis)}`;
  return (
    <div className={ohneLimit ? "wochenverbrauch aus" : "wochenverbrauch"} data-testid="wochenverbrauch">
      <div className="wochenverbrauch-zeile">
        <div>
          <div className="wochenverbrauch-titel">{t("einstellungen.diese_woche")}</div>
          <div className="wochenverbrauch-zeit">{t("einstellungen.zuruecksetzung", { zeit: zuruecksetzung })}</div>
        </div>
        <div className="wochenverbrauch-spur">
          <div
            className="wochenverbrauch-balken"
            role="progressbar"
            aria-label={t("einstellungen.diese_woche")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={ohneLimit ? undefined : prozent}
          >
            <i style={{ width: `${prozent}%` }} />
          </div>
          {!ohneLimit && (
            <>
              <b className="wochenverbrauch-jetzt" style={{ left: `${vergangen * 100}%` }} />
              <div className="wochenverbrauch-zeit">{t("einstellungen.jetzt_tag", { tag: String(tag) })}</div>
            </>
          )}
        </div>
        <span className="wochenverbrauch-prozent">{ohneLimit ? "" : `${prozent} %`}</span>
      </div>
      {modus !== "turned" && <div className="wochenverbrauch-zeit">{t(VERBRAUCHSTEXT[modus])}</div>}
    </div>
  );
}
