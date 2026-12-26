import { useCallback, useEffect, useState, type ReactNode } from "react";
import { zweckSchema, type Dokument, type Lernziel, type RahmenImThema, type Stand, type Thema, type ThemenSession, type WiederholSession } from "../shared/schemas";
import { themaAendern, themaLaden, themenSessionsLaden } from "./api";
import { DeinHintergrund } from "./DeinHintergrund";
import { Dokumentansicht } from "./Dokumentansicht";
import { Dokumente } from "./Dokumente";
import { Lernziele } from "./Lernziele";
import { NeueFassung } from "./NeueFassung";
import { ZWECK } from "./NeuesThema";
import { Info, Rahmenfelder } from "./Rahmenfelder";
import { ExaktVorschlaege } from "./ExaktVorschlaege";
import { Karteikarten, KartenErstellen } from "./Karteikarten";
import { Kontextschalter } from "./Kontextschalter";
import { Sicherheitsgrafik } from "./Sicherheitsgrafik";
import { angepassteMinuten, lernzeitFaktor, minutenBisAllesSitzt, minutenText } from "./themenstand";
import { TermineAbschnitt } from "./Termine";
import { useT } from "./sprache";
import { useEinstellungen } from "./Einstellungen";
import { Fehlermeldung } from "./Meldefenster";
import { ThemaLoeschen } from "./ThemaLoeschen";
import { ArtWahl, type Art } from "./Wiederholen";
import { Icon } from "./Icon";

type Zustand = { art: "laedt" } | { art: "da"; thema: Thema } | { art: "fehlt" } | { art: "fehler" };

/** Die Felder von `teil`, deren Wert von `rahmen` abweicht. Leerzeichen am Rand zählen nicht, der Server entfernt sie. */
/** Ticket 341: höchstens 100 Stunden. Mit mindestens 6 geschätzten Minuten bleibt der Faktor unter der Grenze der API. */
const MINUTEN_MAX = 6000;
/** Grenze von `lernzeitFaktor` in der API (schemas.ts). */
const FAKTOR_MAX = 1000;

function abweichend(teil: Partial<RahmenImThema>, rahmen: RahmenImThema): Partial<RahmenImThema> {
  return Object.fromEntries(
    Object.entries(teil).filter(([feld, wert]) => rahmen[feld as keyof RahmenImThema] !== wert.trim()),
  );
}

/** `felder` ohne die in `weg`. Gibt dieselbe Menge zurück, wenn sich nichts ändert. */
function ohne<T>(felder: ReadonlySet<T>, weg: T[]): ReadonlySet<T> {
  if (!weg.some((f) => felder.has(f))) return felder;
  return new Set([...felder].filter((f) => !weg.includes(f)));
}

/**
 * Themenseite: Name, Kurzbeschreibung und Rahmen wie im Mockup. Der Rahmen klappt über den Knopf "Rahmen" auf. Unter
 * dem Namen die geschätzten Minuten, bis alles sitzt. Darunter Lernziele mit Plan, Karten, Dokumente, Termine und die
 * Grafik "Sicherheit gegen Ergebnis" (Ticket 35). Sessions und Karten stehen in einem Abschnitt mit Umschalter (Ticket 167).
 *
 * Der gespeicherte Rahmen steht nur in `zustand.thema`. `entwurf` hält allein, was die Person geändert und noch nicht
 * gespeichert hat. Jedes Feld speichert, sobald die Person es verlässt. Scheitert das, bleibt der Wert im Entwurf und
 * das Feld ist als nicht gespeichert markiert. Beim nächsten Verlassen versucht die Seite es erneut.
 */
export function Themenseite(props: {
  id: string;
  zurueck: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  /** Ticket 164: "Nacherzählen" je abgeschlossene Session des Themas. */
  nacherzaehlen: (s: WiederholSession) => void;
  /** Ticket 167: öffnet eine Session des Themas, mit `mitschrift` im Reiter "Mitschrift". */
  sessionOeffnen: (id: string, mitschrift: boolean) => void;
  /** Ticket 167: "Erste Session starten" und "Neue Session" im Kopf (Ticket 249) öffnen "Neue Session" zu diesem Thema. */
  neueSession: () => void;
  /** Ticket 101: Ein Link auf dieses Lernziel öffnete die Seite; sie scrollt dorthin. */
  lernzielId?: string;
  /** Ticket 190: Das Thema liegt jetzt im Papierkorb. */
  geloescht: (name: string) => void;
  /** Ticket 236: Der Name hat sich geändert; Seitenleiste und Reiter laden neu. */
  umbenannt?: () => void;
}) {
  const t = useT();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });
  const [entwurf, setEntwurf] = useState<Partial<RahmenImThema>>({});
  const [gescheitert, setGescheitert] = useState<ReadonlySet<keyof RahmenImThema>>(new Set());
  const [rahmenOffen, setRahmenOffen] = useState(false);
  const [offenesDokument, setOffenesDokument] = useState<Dokument | null>(null);
  // Ticket 431: der Faktor des Kontos (Einstellungen) wirkt auf jede geschätzte Zeit.
  const { zeitfaktor } = useEinstellungen();
  const [minuten, setMinuten] = useState<number | null>(null);
  const [ansichtArt, setAnsichtArt] = useState<Art>("sessions");
  const [kartenDialog, setKartenDialog] = useState(false);
  // Zählt nach jedem "Karten erstellen" hoch, damit die Liste der Karten neu lädt. Ticket 490: auch die der Lernziele, denn
  // mit einer eigenen Karte kann ein Lernziel entstanden sein.
  const [kartenStand, setKartenStand] = useState(0);
  // Ticket 155: zählt nach dem Übernehmen einer neuen Fassung hoch, damit Lernziele, Karten und Dokumente neu laden.
  const [fassungStand, setFassungStand] = useState(0);
  // Ticket 236: der Name, solange die Person ihn ändert, sonst null.
  const [neuerName, setNeuerName] = useState<string | null>(null);
  // Ticket 341: die Minuten im Feld, solange die Person die Zeit bis alles sitzt anpasst, sonst null.
  const [neueMinuten, setNeueMinuten] = useState<string | null>(null);
  const zieleGeaendert = useCallback((ziele: Lernziel[]) => {
    setMinuten(ziele.length > 0 ? minutenBisAllesSitzt(ziele) : null);
  }, []);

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

  async function speichern(teil: Partial<RahmenImThema>) {
    if (zustand.art !== "da") return;
    const aenderung = abweichend(teil, zustand.thema.rahmen);
    const geaendert = Object.keys(aenderung) as (keyof RahmenImThema)[];
    if (geaendert.length === 0) {
      // Wieder der gespeicherte Wert: nichts zu speichern, ein alter Fehler gilt nicht mehr.
      setGescheitert((g) => ohne(g, Object.keys(teil) as (keyof RahmenImThema)[]));
      return;
    }
    const ergebnis = await themaAendern(props.id, { rahmen: aenderung });
    if (!ergebnis.ok) {
      setGescheitert((g) => new Set([...g, ...geaendert]));
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setZustand({ art: "da", thema: ergebnis.wert });
    setGescheitert((g) => ohne(g, geaendert));
    // Was die Person seit dem Absenden weitergetippt hat, bleibt im Entwurf.
    setEntwurf((e) => abweichend(e, ergebnis.wert.rahmen));
    props.melden(t("rahmen.gespeichert"));
  }

  /** Ticket 236: Name oder Zweck aus "Neues Thema" nachträglich ändern. */
  async function themaSetzen(aenderung: { name: string } | { zweck: Thema["zweck"] } | { lernzeitFaktor: number | null }) {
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

  const umschalter = <ArtWahl art={ansichtArt} setArt={setAnsichtArt} name={t("thema.umschalter")} />;

  return (
    <main className="seite" data-tour="themenseite">
      <div className="seiten-kopf thema-kopf">
        <div className="seiten-titel">
          <button type="button" className="zurueck" onClick={props.zurueck}>
            <Icon name="chevron_left" groesse={16} />
            {t("thema.zurueck")}
          </button>
          {neuerName === null ? (
            <h1>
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
        <button
          type="button"
          className="neben"
          aria-expanded={rahmenOffen}
          onClick={() => {
            setRahmenOffen(!rahmenOffen);
          }}
        >
          <Icon name="tune" groesse={17} />
          {t("rahmen.titel")}
        </button>
        {/* Ticket 249: wie im Mockup. Löschen fehlt dort und steht mit Abstand zum dunklen Knopf. */}
        <button
          type="button"
          className="neben"
          onClick={() => {
            setKartenDialog(true);
          }}
        >
          <Icon name="style" groesse={17} />
          {t("karten.erstellen")}
        </button>
        <button type="button" className="haupt" data-tour="neue-session" onClick={props.neueSession}>
          <Icon name="add" groesse={18} />
          {t("neue_session.titel")}
        </button>
        <ThemaLoeschen
          id={props.id}
          geloescht={() => {
            props.geloescht(zustand.thema.name);
          }}
        />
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
      {rahmenOffen && (
        <section className="flaeche">
          <div className="flaeche-titel">
            <h2>{t("rahmen.titel")}</h2>
            <Info text={t("neues_thema.rahmen_hilfe")} />
            <span className="klein leise">{t("rahmen.gilt")}</span>
            <span className="wachsen" />
            {/* Ticket 174: Der Schalter nimmt den Rahmen als Ganzes aus allen Sessions des Themas, ab dem nächsten Turn. */}
            <div className="rahmen-halten klein">
              {t("rahmen.halten")}
              <Kontextschalter
                an={zustand.thema.rahmenAn}
                name={t("rahmen.titel")}
                grund={t("kontext.warnung.rahmen")}
                setzen={(an) =>
                  void themaAendern(props.id, { rahmenAn: an }).then((e) => {
                    if (e.ok) setZustand({ art: "da", thema: e.wert });
                  })
                }
              />
            </div>
          </div>
          {/* Ticket 236: der Zweck aus "Neues Thema", ein Klick speichert. Er wirkt auf neue Vorschläge und das Wiederholen. */}
          <div className="feld">
            <span className="feldname">
              {t("neues_thema.zweck")} <Info text={t("neues_thema.zweck_hilfe")} />
            </span>
            <div className="wahl" role="radiogroup" aria-label={t("neues_thema.zweck")}>
              {zweckSchema.options.map((w) => (
                <button
                  key={w}
                  type="button"
                  role="radio"
                  aria-checked={zustand.thema.zweck === w}
                  className={zustand.thema.zweck === w ? "an" : ""}
                  onClick={() => {
                    if (zustand.thema.zweck !== w) void themaSetzen({ zweck: w });
                  }}
                >
                  {t(ZWECK[w])}
                </button>
              ))}
            </div>
          </div>
          <DeinHintergrund wert={props.hintergrund} speichern={props.hintergrundSpeichern} form="zeile" />
          <Rahmenfelder
            rahmen={{ ...zustand.thema.rahmen, ...entwurf }}
            ungespeichert={gescheitert}
            aendern={(teil) => {
              setEntwurf((e) => ({ ...e, ...teil }));
            }}
            fertig={(teil) => void speichern(teil)}
          />
          <ExaktVorschlaege
            thema={zustand.thema}
            umschreibung={entwurf.exaktWerte ?? zustand.thema.rahmen.exaktWerte}
            vorher={() => (entwurf.exaktWerte === undefined ? Promise.resolve() : speichern({ exaktWerte: entwurf.exaktWerte }))}
            geaendert={(neu) => {
              setZustand({ art: "da", thema: neu });
            }}
          />
        </section>
      )}
      <Lernziele
        key={`ziele-${String(fassungStand)}-${String(kartenStand)}`}
        themaId={props.id}
        geaendert={zieleGeaendert}
        melden={props.melden}
        {...(props.lernzielId ? { gezeigt: props.lernzielId } : {})}
      />
      {/* Ticket 167: Sessions und Karten teilen sich einen Abschnitt mit dem Umschalter, Sessions zuerst wie im Mockup. */}
      {ansichtArt === "sessions" ? (
        <Sessionsabschnitt
          themaId={props.id}
          thema={zustand.thema.name}
          umschalter={umschalter}
          nacherzaehlen={props.nacherzaehlen}
          sessionOeffnen={props.sessionOeffnen}
          neueSession={props.neueSession}
        />
      ) : (
        <Karteikarten
          key={`karten-${String(kartenStand)}-${String(fassungStand)}`}
          themaId={props.id}
          melden={props.melden}
          erstellen={() => {
            setKartenDialog(true);
          }}
          umschalter={umschalter}
        />
      )}
      <Dokumente key={`dokumente-${String(fassungStand)}`} themaId={props.id} melden={props.melden} oeffnen={setOffenesDokument} />
      <TermineAbschnitt themaId={props.id} zweck={zustand.thema.zweck} melden={props.melden} />
      <Sicherheitsgrafik themaId={props.id} />
      {kartenDialog && (
        <KartenErstellen
          themaId={props.id}
          schliessen={() => {
            setKartenDialog(false);
          }}
          erstellt={(neu) => {
            setKartenDialog(false);
            setKartenStand((n) => n + 1);
            setAnsichtArt("karten");
            props.melden(t("karten.erstellt", { anzahl: String(neu.length) }));
          }}
        />
      )}
    </main>
  );
}

/** Reihenfolge der Stände in der Leiste: wie im Mockup von "sitzt" bis "offen", die Stände ohne Vorbild daneben. */
const LEISTE: Stand[] = ["retained", "unaided", "selbst", "unaided_now", "hinted", "told", "wrong", "open"];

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
            const gesamt = LEISTE.reduce((summe, stand) => summe + (s.staende[stand] ?? 0), 0);
            const teile = LEISTE.filter((stand) => (s.staende[stand] ?? 0) > 0);
            return (
              <li key={s.id} className="themen-session">
                <div className="themen-session-kopf">
                  <span className="themen-session-name session-name-kurz" title={s.name}>{s.name}</span>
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
                  <span
                    className="themen-session-leiste"
                    role="img"
                    aria-label={teile.map((stand) => `${String(s.staende[stand] ?? 0)} ${t(`stand.${stand}`)}`).join(", ")}
                  >
                    {teile.map((stand) => (
                      <span
                        key={stand}
                        className={`leiste-${stand}`}
                        style={{ width: `${String(((s.staende[stand] ?? 0) / gesamt) * 100)}%` }}
                      />
                    ))}
                  </span>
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
