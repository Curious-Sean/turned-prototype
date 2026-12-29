import { useEffect, useState, type ReactNode } from "react";
import { aenderungMelden, useStand } from "./aenderungen";
import type { Dokument, Lernziel, Lernzielplan, ThemaKurz, Thema, ThemenSession, Themenkarte, WiederholSession } from "../shared/schemas";
import { lernzielplanLaden, themaAendern, themaLaden, themenSessionsLaden } from "./api";
import { Dokumentansicht } from "./Dokumentansicht";
import { Dokumente } from "./Dokumente";
import { Lernziele } from "./Lernziele";
import type { Reiter } from "./Listenkopf";
import { lernbareZiele } from "./naechsterSchritt";
import { NeueFassung } from "./NeueFassung";
import { Karteikarten, KartenErstellen } from "./Karteikarten";
import { Rahmenkasten } from "./Rahmenkasten";
import { Sicherheitsgrafik } from "./Sicherheitsgrafik";
import { StartkastenImThema } from "./Startkasten";
import { angepassteMinuten, lernzeitFaktor, minutenBisAllesSitzt, minutenText } from "./themenstand";
import { TermineAbschnitt } from "./Termine";
import { useT } from "./sprache";
import { Standbalken } from "./Standbalken";
import { useEinstellungen } from "./Einstellungen";
import { Fehlermeldung } from "./Meldefenster";
import { ThemaLoeschen } from "./ThemaLoeschen";
import { ArtWahl, type Art, type Durchgangsplan } from "./Wiederholen";
import { Icon } from "./Icon";
import { SESSION_SYMBOL, THEMA_SYMBOL } from "./inhalt-symbole";
import { Zurueck } from "./Zurueck";

type Zustand = { art: "laedt" } | { art: "da"; thema: Thema } | { art: "fehlt" } | { art: "fehler" };

/** Ticket 341: höchstens 100 Stunden. Mit mindestens 6 geschätzten Minuten bleibt der Faktor unter der Grenze der API. */
const MINUTEN_MAX = 6000;
/** Grenze von `lernzeitFaktor` in der API (schemas.ts). */
const FAKTOR_MAX = 1000;

/**
 * Themenseite, Aufbau wie die Übersicht (Ticket 570, entschieden am 27.12.2026 vom Gründer): oben die Suche und das
 * Glücksrad, darunter links der Startkasten mit den Sessions und Karten des Themas und die Lernziele, rechts Rahmen,
 * Termine, Dokumente und die Grafik "Sicherheit gegen Ergebnis" (Ticket 35). Im Kopf Name, Kurzbeschreibung und die
 * geschätzten Minuten, bis alles sitzt. "Gross öffnen" im Startkasten zeigt alle Sessions oder Karten des Themas über die
 * ganze Breite, mit Umschalter (Ticket 167).
 */
export function Themenseite(props: Parameters<typeof Seite>[0]) {
  // Ticket 221: Zieht eine Session um oder ändert sich das Thema in der Seitenleiste, baut sich die Seite neu auf.
  return <Seite key={useStand("sessions", "themen")} {...props} />;
}

function Seite(props: {
  id: string;
  /** Ticket 681: öffnet "Lernziele ergänzen", einmal. */
  ergaenzen: boolean;
  ergaenzenGeoeffnet: () => void;
  zurueck: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  /** Ticket 164: "Nacherzählen" je abgeschlossene Session des Themas. */
  nacherzaehlen: (s: WiederholSession) => void;
  /** Ticket 167: öffnet eine Session des Themas, mit `mitschrift` im Reiter "Mitschrift". */
  sessionOeffnen: (id: string, mitschrift: boolean) => void;
  /** Öffnet "Neue Session" zu diesem Thema, mit `lernzielId` nur dieses Lernziel vorgewählt (Ticket 570). */
  neueSession: (lernzielId?: string) => void;
  themen: ThemaKurz[];
  /** Beginnt einen Durchgang mit Karten. */
  starten: (plan: Durchgangsplan) => void;
  /** Der Reiter der Liste im Startkasten, derselbe wie auf der Übersicht. */
  reiter: Reiter;
  setReiter: (r: Reiter) => void;
  /** Das Suchfeld, auf dieses Thema begrenzt. */
  suche: ReactNode;
  /** Der Knopf des Glücksrads, fehlt ohne "Turny strickt". */
  rad: ReactNode;
  /** Ticket 101: Ein Link auf dieses Lernziel öffnete die Seite; sie scrollt dorthin. */
  lernzielId?: string;
  /** Ticket 190: Das Thema liegt jetzt im Papierkorb. */
  geloescht: (name: string) => void;
  /** Ticket 236: Der Name hat sich geändert; Seitenleiste und Reiter laden neu. */
  umbenannt?: () => void;
}) {
  const t = useT();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });
  const [offenesDokument, setOffenesDokument] = useState<Dokument | null>(null);
  // Ticket 431: der Faktor des Kontos (Einstellungen) wirkt auf jede geschätzte Zeit.
  const { zeitfaktor } = useEinstellungen();
  const [ziele, setZiele] = useState<Lernziel[] | null>(null);
  /** `undefined` bis geladen, `null` wenn das Laden scheiterte: Dann gelten die Grundlagen der Lernziele. */
  const [plan, setPlan] = useState<Lernzielplan | null | undefined>(undefined);
  const minuten = ziele && ziele.length > 0 ? minutenBisAllesSitzt(ziele) : null;
  /** Ticket 570: "Gross öffnen" im Startkasten, alle Sessions oder Karten statt der Kästen. */
  const [gross, setGross] = useState(false);
  const [ansichtArt, setAnsichtArt] = useState<Art>("sessions");
  const [kartenDialog, setKartenDialog] = useState(false);
  // Ticket 155: zählt nach dem Übernehmen einer neuen Fassung hoch, damit Lernziele, Karten und Dokumente neu laden.
  const [fassungStand, setFassungStand] = useState(0);
  // Ticket 236: der Name, solange die Person ihn ändert, sonst null.
  const [neuerName, setNeuerName] = useState<string | null>(null);
  // Ticket 341: die Minuten im Feld, solange die Person die Zeit bis alles sitzt anpasst, sonst null.
  const [neueMinuten, setNeueMinuten] = useState<string | null>(null);
  const anzahlZiele = ziele?.length;

  useEffect(() => {
    let aktuell = true;
    void themaLaden(props.id).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setZustand({ art: "da", thema: ergebnis.wert });
      else setZustand(ergebnis.status === 404 ? { art: "fehlt" } : { art: "fehler" });
    });
    return () => {
      aktuell = false;
    };
  }, [props.id]);

  // Neue Lernziele bringen neue Grundlagen mit, darum lädt der Plan mit ihnen neu.
  useEffect(() => {
    if (!anzahlZiele) return;
    let aktuell = true;
    void lernzielplanLaden(props.id).then((ergebnis) => {
      if (aktuell) setPlan(ergebnis.ok ? ergebnis.wert : null);
    });
    return () => {
      aktuell = false;
    };
  }, [props.id, anzahlZiele]);

  /** Ticket 236: den Namen aus "Neues Thema" nachträglich ändern. */
  async function themaSetzen(aenderung: { name: string } | { lernzeitFaktor: number | null }) {
    const ergebnis = await themaAendern(props.id, aenderung);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setZustand({ art: "da", thema: ergebnis.wert });
    props.melden(t("rahmen.gespeichert"));
    if ("name" in aenderung) props.umbenannt?.();
  }

  function nameFertig() {
    const neu = neuerName?.trim() ?? "";
    setNeuerName(null);
    if (zustand.art === "da" && neu !== "" && neu !== zustand.thema.name) void themaSetzen({ name: neu });
  }

  /** Ticket 341: Die eingetragenen Minuten werden zum Verhältnis der angepassten zur geschätzten Zeit. */
  function minutenFertig() {
    const eingabe = Number(neueMinuten);
    setNeueMinuten(null);
    if (zustand.art !== "da" || minuten === null || minuten <= 0) return;
    if (neueMinuten?.trim() === "" || !Number.isInteger(eingabe) || eingabe < 1) return;
    if (eingabe === angepassteMinuten(minuten, zustand.thema.lernzeitFaktor, zeitfaktor)) return;
    // Ticket 431: Bei Konto-Faktor unter 1 kann der Faktor des Themas über der Grenze der API liegen, dann gilt die Grenze.
    const faktor = lernzeitFaktor(Math.min(eingabe, MINUTEN_MAX), minuten, zeitfaktor);
    void themaSetzen({ lernzeitFaktor: faktor === null ? null : Math.min(faktor, FAKTOR_MAX) });
  }

  if (zustand.art === "laedt") return <main className="seite" />;
  if (zustand.art !== "da") {
    return (
      <main className="seite">
        <Fehlermeldung text={t(zustand.art === "fehlt" ? "thema.nicht_gefunden" : "fehler.allgemein")} meldbar={zustand.art !== "fehlt"} />
      </main>
    );
  }

  if (offenesDokument) {
    return (
      <Dokumentansicht
        dokument={offenesDokument}
        zurueck={() => {
          setOffenesDokument(null);
        }}
      />
    );
  }

  const kartenErstellen = () => {
    setKartenDialog(true);
  };
  const naechstes = ziele ? (lernbareZiele(ziele, plan ?? null)[0] ?? null) : null;
  /** In der grossen Ansicht steht das Plus aus Ticket 569 neben dem Umschalter und ist immer sichtbar. */
  const neu = ansichtArt === "karten" ? t("karten.erstellen") : t("kopf.neu.session");
  const umschalter = (
    <>
      <button
        type="button"
        className="reiter-plus"
        title={neu}
        aria-label={neu}
        onClick={() => {
          if (ansichtArt === "karten") kartenErstellen();
          else props.neueSession(naechstes?.id);
        }}
      >
        <Icon name="add" groesse={18} />
      </button>
      <ArtWahl art={ansichtArt} setArt={setAnsichtArt} name={t("thema.umschalter")} />
      <button
        type="button"
        className="liste-symbol"
        title={t("leiste.suche.klein")}
        aria-label={t("leiste.suche.klein")}
        onClick={() => {
          setGross(false);
        }}
      >
        <Icon name="close_fullscreen" groesse={19} />
      </button>
    </>
  );

  const loeschen = (
    <ThemaLoeschen
      id={props.id}
      geloescht={() => {
        props.geloescht(zustand.thema.name);
      }}
    />
  );

  return (
    <main className="start themenseite" data-tour="themenseite">
      <div className="seiten-kopf thema-kopf">
        <div className="titel-mit-pfeil">
          <Zurueck ziel="thema.zurueck" zurueck={props.zurueck} />
          <div className="seiten-titel">
            {neuerName === null ? (
              <h1>
                <Icon name={THEMA_SYMBOL} className="titel-symbol leise-symbol" />
                {zustand.thema.name}
                <button
                  type="button"
                  className="thema-umbenennen"
                  title={t("thema.umbenennen")}
                  aria-label={t("thema.umbenennen")}
                  onClick={() => {
                    setNeuerName(zustand.thema.name);
                  }}
                >
                  <Icon name="edit" groesse={18} />
                </button>
              </h1>
            ) : (
              <input
                className="thema-name-feld"
                value={neuerName}
                maxLength={120}
                aria-label={t("thema.name")}
                autoFocus
                onChange={(e) => {
                  setNeuerName(e.target.value);
                }}
                onBlur={nameFertig}
                onKeyDown={(e) => {
                  if (e.key === "Enter") nameFertig();
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  setNeuerName(null);
                }}
              />
            )}
            {zustand.thema.kurzbeschreibung !== "" && <p className="kurzbeschreibung">{zustand.thema.kurzbeschreibung}</p>}
            {minuten !== null && minuten <= 0 && (
              <span className="bis-alles-sitzt" title={t("thema.alles_sitzt")}>
                <Icon name="hourglass_bottom" groesse={16} />
                {minutenText(minuten)}
              </span>
            )}
            {/* Ticket 341, entschieden am 21.12.2026 vom Gründer: Ein Klick auf die Zeit passt sie an. */}
            {minuten !== null && minuten > 0 && neueMinuten === null && (
              <button
                type="button"
                className="bis-alles-sitzt"
                title={`${t("thema.bis_alles_sitzt", { zeit: minutenText(angepassteMinuten(minuten, zustand.thema.lernzeitFaktor, zeitfaktor)) })}. ${t("thema.lernzeit.anpassen")}`}
                onClick={() => {
                  setNeueMinuten(String(angepassteMinuten(minuten, zustand.thema.lernzeitFaktor, zeitfaktor)));
                }}
              >
                <Icon name="hourglass_bottom" groesse={16} />
                {minutenText(angepassteMinuten(minuten, zustand.thema.lernzeitFaktor, zeitfaktor))}
              </button>
            )}
            {minuten !== null && minuten > 0 && neueMinuten !== null && (
              <span className="bis-alles-sitzt lernzeit-feld">
                <Icon name="hourglass_bottom" groesse={16} />
                <input
                  type="number"
                  min={1}
                  max={MINUTEN_MAX}
                  step={1}
                  value={neueMinuten}
                  aria-label={t("thema.lernzeit.minuten")}
                  autoFocus
                  onChange={(e) => {
                    setNeueMinuten(e.target.value);
                  }}
                  onBlur={minutenFertig}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") minutenFertig();
                    if (e.key !== "Escape") return;
                    e.stopPropagation();
                    setNeueMinuten(null);
                  }}
                />
                {t("thema.lernzeit.einheit")}
                {zustand.thema.lernzeitFaktor !== null && (
                  <button
                    type="button"
                    className="link"
                    title={t("thema.lernzeit.schaetzung", { zeit: minutenText(angepassteMinuten(minuten, null, zeitfaktor)) })}
                    // Sonst speichert das Verlassen des Felds zuerst die getippten Minuten.
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => {
                      setNeueMinuten(null);
                      void themaSetzen({ lernzeitFaktor: null });
                    }}
                  >
                    {t("thema.lernzeit.zuruecksetzen")}
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
        {gross && loeschen}
      </div>
      <NeueFassung
        key={`fassung-${props.id}`}
        themaId={props.id}
        melden={props.melden}
        uebernommen={() => {
          setFassungStand((n) => n + 1);
          props.umbenannt?.();
        }}
      />
      {gross ? (
        ansichtArt === "sessions" ? (
          <Sessionsabschnitt
            themaId={props.id}
            thema={zustand.thema.name}
            umschalter={umschalter}
            nacherzaehlen={props.nacherzaehlen}
            sessionOeffnen={props.sessionOeffnen}
            neueSession={() => {
              props.neueSession(naechstes?.id);
            }}
          />
        ) : (
          <Karteikarten
            key={`karten-${String(fassungStand)}`}
            themaId={props.id}
            melden={props.melden}
            erstellen={kartenErstellen}
            umschalter={umschalter}
          />
        )
      ) : (
        <div className="start-spalten">
          {props.suche}
          {/* Ticket 597: Der Papierkorb steht neben dem Glücksrad. Gross fehlt diese Zeile, dort steht er im Kopf. */}
          <div className="start-kopfzeile">
            {props.rad}
            {loeschen}
          </div>
          <div className="start-spalte">
            <StartkastenImThema
              key={`start-${String(fassungStand)}`}
              themaId={props.id}
              thema={
                ziele === null || (ziele.length > 0 && plan === undefined) ? null : {
                  id: props.id,
                  name: zustand.thema.name,
                  staende: ziele.reduce<Themenkarte["staende"]>((n, z) => ({ ...n, [z.stand]: (n[z.stand] ?? 0) + 1 }), {}),
                  lernzeitFaktor: zustand.thema.lernzeitFaktor,
                }
              }
              naechstes={naechstes}
              themen={props.themen}
              melden={props.melden}
              sessionOeffnen={(id) => {
                props.sessionOeffnen(id, false);
              }}
              starten={props.starten}
              nacherzaehlen={props.nacherzaehlen}
              neueSession={(_, lernzielId) => {
                props.neueSession(lernzielId);
              }}
              reiter={props.reiter}
              setReiter={props.setReiter}
              vergroessern={() => {
                setAnsichtArt(props.reiter === "karten" ? "karten" : "sessions");
                setGross(true);
              }}
              neueKarte={kartenErstellen}
            />
            <Lernziele
              key={`ziele-${String(fassungStand)}`}
              themaId={props.id}
              geaendert={setZiele}
              planGeaendert={setPlan}
              naechstes={naechstes?.id}
              melden={props.melden}
              {...(props.lernzielId ? { gezeigt: props.lernzielId } : {})}
              ergaenzen={props.ergaenzen}
              ergaenzenGeoeffnet={props.ergaenzenGeoeffnet}
            />
          </div>
          <div className="start-spalte">
            <Rahmenkasten
              thema={zustand.thema}
              geaendert={(thema) => {
                setZustand({ art: "da", thema });
              }}
              hintergrund={props.hintergrund}
              hintergrundSpeichern={props.hintergrundSpeichern}
              melden={props.melden}
            />
            <TermineAbschnitt themaId={props.id} zweck={zustand.thema.zweck} melden={props.melden} />
            <Dokumente key={`dokumente-${String(fassungStand)}`} themaId={props.id} melden={props.melden} oeffnen={setOffenesDokument} />
            <Sicherheitsgrafik themaId={props.id} />
          </div>
        </div>
      )}
      {kartenDialog && (
        <KartenErstellen
          themaId={props.id}
          schliessen={() => {
            setKartenDialog(false);
          }}
          erstellt={(neu) => {
            setKartenDialog(false);
            aenderungMelden("karten");
            setAnsichtArt("karten");
            setGross(true);
            props.melden(t("karten.erstellt", { anzahl: String(neu.length) }));
          }}
        />
      )}
    </main>
  );
}

/** "TT.MM." wie im Mockup, heute als "heute". `datum` als YYYY-MM-DD. */
function tagText(datum: string, t: ReturnType<typeof useT>): string {
  const [jahr, monat, tag] = datum.split("-");
  const jetzt = new Date();
  const heute = `${String(jetzt.getFullYear())}-${String(jetzt.getMonth() + 1).padStart(2, "0")}-${String(jetzt.getDate()).padStart(2, "0")}`;
  if (datum === heute) return t("thema.sessions.heute");
  return jahr && monat && tag ? `${tag}.${monat}.` : datum;
}

/**
 * Ticket 167: Abschnitt "Sessions" der Themenseite wie im Mockup. Je Session Name, Leiste mit den Ständen ihrer
 * Lernziele, Datum, Minuten und erledigte Schritte. "Mitschrift" öffnet die Session im Reiter "Mitschrift", "Fortsetzen"
 * eine offene Session, "Nacherzählen" (Ticket 164) eine abgeschlossene. Ohne Session der grüne Hinweis mit "Erste
 * Session starten". Ohne gezählte Minute fehlt die Angabe der Minuten, etwa bei Sessions von vor Ticket 167.
 */
function Sessionsabschnitt(props: {
  themaId: string;
  thema: string;
  umschalter: ReactNode;
  nacherzaehlen: (s: WiederholSession) => void;
  sessionOeffnen: (id: string, mitschrift: boolean) => void;
  neueSession: () => void;
}) {
  const t = useT();
  const [sessions, setSessions] = useState<ThemenSession[] | null>(null);
  useEffect(() => {
    let aktuell = true;
    void themenSessionsLaden(props.themaId).then((ergebnis) => {
      if (aktuell) setSessions(ergebnis.ok ? ergebnis.wert : []);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);
  return (
    <section className="flaeche" aria-labelledby="sessions-titel">
      <div className="flaeche-titel">
        <h2 id="sessions-titel" className="wachsen">
          {t("thema.sessions")}
        </h2>
        {props.umschalter}
      </div>
      {sessions?.length === 0 && (
        <div className="karten-leer">
          <span>{t("thema.sessions.keine")}</span>
          <button type="button" className="haupt" onClick={props.neueSession}>
            {t("thema.sessions.erste")}
          </button>
        </div>
      )}
      {sessions && sessions.length > 0 && (
        <ul className="themen-sessions">
          {sessions.map((s) => {
            return (
              <li key={s.id} className="themen-session">
                <div className="themen-session-kopf">
                  <span className="themen-session-name session-name-kurz" title={s.name}>
                    <Icon name={SESSION_SYMBOL} groesse={17} className="titel-symbol" />
                    {s.name}
                  </span>
                  {s.nacherzaehlungOffen && (
                    <span className="stand stand-hinted">{t("wiederholen.session.offen_nacherzaehlung")}</span>
                  )}
                  <span className="themen-session-knoepfe">
                    <button
                      type="button"
                      className="neben klein-knopf"
                      onClick={() => {
                        props.sessionOeffnen(s.id, true);
                      }}
                    >
                      <Icon name="description" groesse={16} />
                      {t("thema.mitschrift")}
                    </button>
                    {!s.offen && (
                      <button
                        type="button"
                        className="neben klein-knopf"
                        title={t(s.nacherzaehlungOffen ? "thema.nacherzaehlen.offen" : "thema.nacherzaehlen.nochmal")}
                        onClick={() => {
                          props.nacherzaehlen({
                            id: s.id,
                            name: s.name,
                            themaId: props.themaId,
                            thema: props.thema,
                            datum: s.datum,
                            schritte: s.schritte,
                            nacherzaehlungOffen: s.nacherzaehlungOffen,
                          });
                        }}
                      >
                        <Icon name="edit_note" groesse={16} />
                        {t("thema.nacherzaehlen")}
                      </button>
                    )}
                    {s.offen && (
                      <button
                        type="button"
                        className="haupt klein-knopf"
                        onClick={() => {
                          props.sessionOeffnen(s.id, false);
                        }}
                      >
                        {t("thema.fortsetzen")}
                      </button>
                    )}
                  </span>
                </div>
                <div className="themen-session-fuss">
                  <Standbalken staende={s.staende} />
                  <span className="themen-session-meta">
                    {`${tagText(s.datum, t)} · `}
                    {s.minuten > 0 && (
                      <>
                        <Icon name="hourglass_bottom" groesse={14} />
                        {`${t("thema.sessions.minuten", { n: String(s.minuten) })} · `}
                      </>
                    )}
                    {t("thema.sessions.schritte", { erledigt: String(s.schritteErledigt), gesamt: String(s.schritte.length) })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
