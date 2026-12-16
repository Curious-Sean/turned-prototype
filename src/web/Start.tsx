import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  InhaltArt,
  InhaltEintrag,
  Profil,
  SessionStarten,
  ThemenUebersicht,
  Weitermachen as WeitermachenListe,
} from "../shared/schemas";
import { Ablenkungen } from "./Ablenkungen";
import { useLernzeit } from "./aktiveMinuten";
import {
  Dokumentansicht,
  type Fundstelle,
  type Gezeigt,
} from "./Dokumentansicht";
import {
  einstellungenAendern,
  hintergrundAendern,
  notizAnlegen,
  profilLaden,
  sessionStarten,
  sessionUnterbrechen,
  themenLaden,
  weitermachenLaden,
} from "./api";
import { Gespraech } from "./Gespraech";
import { Icon } from "./Icon";
import { Inhaltsseite } from "./Inhaltsseite";
import { Kalender } from "./Kalender";
import { LeistensucheKontext, type ZurSession } from "./Leistensuche";
import { NeueSession } from "./NeueSession";
import { NeuesThema } from "./NeuesThema";
import { Diagrammansicht } from "./Diagrammansicht";
import { MeldenAnbieter, MeldenKnopf } from "./Meldefenster";
import { Notizansicht } from "./Notizansicht";
import { Pomodoro } from "./Pomodoro";
import {
  EinstellungenKontext,
  einstellungenAus,
  Einstellungsfenster,
  type Einstellungen,
} from "./Einstellungen";
import { Profilseite, StreakKnopf } from "./Profil";
import { Gemeinsam } from "./Gemeinsam";
import { VerlinktKontext } from "./Verlinkt";
import { GespeicherteSkizze } from "./Skizzeneditor";
import type { ZielLink } from "../shared/notiz-links";
import type { LinkZiele } from "../shared/schemas";
import { SessionAnsicht } from "./SessionAnsicht";
import { Papierkorb } from "./Papierkorb";
import { MitschriftSeite } from "./Mitschrift";
import { Seitenleiste } from "./Seitenleiste";
import { MeineFehler } from "./Fehler";
import { Transparenzseite } from "./Transparenz";
import { Impressum } from "./Impressum";
import { useT } from "./sprache";
import { TermineAnbieter, TermineHeute } from "./Termine";
import { Themenseite } from "./Themenseite";
import {
  Auswahlseite,
  Durchgang,
  SessionNacherzaehlen,
  WiederholenHeute,
  type Durchgangsplan,
} from "./Wiederholen";
import type { WiederholSession } from "../shared/schemas";

type Ansicht =
  | { art: "heute" }
  | { art: "thema"; id: string; lernzielId?: string }
  | { art: "session"; id: string; nachrichtId?: string; mitschrift?: true }
  /** Ticket 198: eine Mitschrift, deren Session im Papierkorb liegt. */
  | { art: "mitschrift"; sessionId: string; titel: string }
  | {
      art: "dokument";
      dokument: Gezeigt;
      fundstelle?: Fundstelle;
      seite?: number;
    }
  | { art: "notiz"; id: string; ueberschriftId?: string }
  | { art: "diagramm"; id: string }
  | { art: "inhalte"; was: InhaltArt; anfrage?: string }
  | { art: "auswahl" }
  | { art: "durchgang"; plan: Durchgangsplan; zurueck: Ansicht }
  | { art: "streak" }
  /** Ticket 39: "Gemeinsam lernen" mit der Challenge. */
  | { art: "gemeinsam" }
  | { art: "nacherzaehlen"; session: WiederholSession; zurueck: Ansicht }
  /** Ticket 164: `aufgeklappt`, der Fehler aus der Seitenleiste, steht mit Lösung aufgeklappt da. */
  | { art: "fehler"; aufgeklappt?: string }
  | { art: "transparenz" }
  /** Ticket 99. */
  | { art: "papierkorb" }
  | { art: "impressum" };

/**
 * Oberfläche nach dem Login, wie im Mockup: obere Leiste mit ☰, Turned, geöffneten Themen als Reiter und +.
 * Das + öffnet ein Menü mit "Neue Session" und "Neues Thema". Nach "Plan erstellen" in "Neue Session" kommt der
 * Ablenkungs-Hinweis, falls die Person ihn nicht abgeschaltet hat. Erst danach startet die Session, und ihre Ansicht
 * öffnet sich mit dem Plan.
 * Die Übersicht zeigt vorerst den Gruss und das Gespräch mit Turny. Weitere Inhalte kommen in späteren Tickets.
 * "Dein Hintergrund" liegt hier, weil "Neues Thema" und jede Themenseite ihn zeigen und ändern.
 * Rechts im Kopf öffnet das Kalendersymbol den Kalender mit den Terminen aller Themen.
 * Ein Dokument unter "Nicht zugeordnet" öffnet die Seitenleiste im Viewer, "Zurück" führt zur Übersicht (Ticket 81).
 * Ebenso ein Treffer der Suche in der Seitenleiste, dann an seiner Stelle (Ticket 14).
 * Der Reiter "Alle Dokumente" im Viewer öffnet die Seitenleiste mit seiner Anfrage (Ticket 124).
 * Eine eigene Notiz öffnet sie zum Schreiben, wie die Ansicht "Notiz" im Mockup; "Turned" führt zurück (Ticket 96).
 */
export function Start(props: {
  benutzername: string;
  hintergrund: string;
  /** Nur der Administrator sieht im Kopf den Weg zur Seite "Modelle" (Ticket 50). */
  administrator: boolean;
  /** Ticket 39: gleich die Seite "Streak" öffnen, etwa nach dem Bestätigen einer Einladung. */
  zuFreunden?: boolean;
  /** Die Einstellungen der Person beim Laden (Ticket 40). */
  einstellungen: Einstellungen;
  /** "Konto löschen" ist durch, die Person ist abgemeldet (Ticket 40). */
  kontoGeloescht: () => void;
  abmelden: () => void;
}) {
  const t = useT();
  const [uebersicht, setUebersicht] = useState<ThemenUebersicht>({
    ordner: [],
    themen: [],
  });
  const [ansicht, setAnsicht] = useState<Ansicht>(
    props.zuFreunden ? { art: "streak" } : { art: "heute" },
  );
  /** Ticket 27: Die offene Session ist unterbrochen oder fertig, der Pomodoro steht still wie im Mockup. */
  const [sessionRuht, setSessionRuht] = useState(false);
  /** Ticket 172: Der Pomodoro steht in der Pause. Dann fragt Turny bei Stille nicht nach, und die Minuten zählen nicht. */
  const [pomodoroPause, setPomodoroPause] = useState(false);
  /**
   * Ticket 227: Abbrüche der Person in einer Session, "Unterbrechen", "Abschliessen" und Verlassen. Jeder kostet Turny
   * sein angefangenes Strickstück, ausser die Batterie ist tief.
   */
  const [abbrueche, setAbbrueche] = useState(0);
  const abbrechen = useCallback(() => {
    setAbbrueche((n) => n + 1);
  }, []);
  const offeneSession = ansicht.art === "session" ? ansicht.id : null;
  const sessionVorher = useRef(offeneSession);
  useEffect(() => {
    if (sessionVorher.current !== null && sessionVorher.current !== offeneSession) abbrechen();
    sessionVorher.current = offeneSession;
  }, [offeneSession, abbrechen]);
  useLernzeit(
    (ansicht.art === "session" && !sessionRuht && !pomodoroPause) || ansicht.art === "durchgang",
    ansicht.art === "durchgang",
    ansicht.art === "session" ? ansicht.id : null,
  );
  const [reiter, setReiter] = useState<string[]>([]);
  const [leisteOffen, setLeisteOffen] = useState(false);
  /** Die Anfrage, mit der die Seitenleiste öffnet. Leer über ☰, gefüllt aus dem Viewer. */
  const [leisteAnfrage, setLeisteAnfrage] = useState("");
  /** Ticket 200: Die Leiste öffnet aus dieser Session, mit der Suche im Vollbild. */
  const [leisteZurSession, setLeisteZurSession] = useState<ZurSession | null>(null);
  const [neuesMenue, setNeuesMenue] = useState<{
    links: number;
    oben: number;
  } | null>(null);
  const [neuOffen, setNeuOffen] = useState(false);
  const [sessionOffen, setSessionOffen] = useState(false);
  /** Die Felder aus "Neue Session", solange der Ablenkungs-Hinweis offen ist. */
  const [startbereit, setStartbereit] = useState<SessionStarten | null>(null);
  const [kalenderOffen, setKalenderOffen] = useState(false);
  const [hintergrund, setHintergrund] = useState(props.hintergrund);
  const [einstellungen, setEinstellungen] = useState(props.einstellungen);
  /** Die Einblendung unten. `stoerung`: eine Störung mit dem Knopf "Melden" (Ticket 72), sie steht länger. */
  const [meldung, setMeldung] = useState<{
    text: string;
    stoerung: boolean;
  } | null>(null);
  /** Ticket 38: Streak, XP, Ziel und Verbrauch. Neu geladen, wenn die Übersicht, "Streak" oder "Einstellungen" öffnet. */
  const [profil, setProfil] = useState<Profil | null>(null);
  const [einstellungenOffen, setEinstellungenOffen] = useState(false);
  const meldungUhr = useRef<number | undefined>(undefined);

  const neuLaden = useCallback(async () => {
    const ergebnis = await themenLaden();
    if (ergebnis.ok) setUebersicht(ergebnis.wert);
  }, []);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  const profilNeuLaden = useCallback(async () => {
    const ergebnis = await profilLaden();
    if (ergebnis.ok) setProfil(ergebnis.wert);
  }, []);

  useEffect(() => {
    if (
      ansicht.art === "heute" ||
      ansicht.art === "streak" ||
      einstellungenOffen
    )
      void profilNeuLaden();
  }, [ansicht.art, einstellungenOffen, profilNeuLaden]);

  const leisteSuchen = useCallback((anfrage: string, zurSession?: ZurSession) => {
    setLeisteAnfrage(anfrage);
    setLeisteZurSession(zurSession ?? null);
    setLeisteOffen(true);
  }, []);

  const ausblenden = useCallback((nachMs: number) => {
    window.clearTimeout(meldungUhr.current);
    meldungUhr.current = window.setTimeout(() => {
      setMeldung(null);
    }, nachMs);
  }, []);

  // Eine Störung steht 8 Sekunden und läuft nicht ab, solange Maus oder Fokus auf ihr liegen, damit "Melden" erreichbar
  // bleibt (KI-Entscheid, Ticket 72).
  const melden = useCallback(
    (text: string, stoerung = false) => {
      setMeldung({ text, stoerung });
      ausblenden(stoerung ? 8000 : 3000);
    },
    [ausblenden],
  );

  /** Ticket 99: nach "Löschen" einer Notiz oder eines Diagramms die Meldung aus dem Mockup und zurück zu heute. */
  const geloescht = useCallback(() => {
    melden(t("loeschen.geloescht"));
    setAnsicht({ art: "heute" });
    void neuLaden();
  }, [melden, t, neuLaden]);

  const hintergrundSpeichern = useCallback(async (neu: string) => {
    const ergebnis = await hintergrundAendern(neu);
    if (ergebnis.ok) setHintergrund(ergebnis.wert.hintergrund);
    return ergebnis.ok;
  }, []);

  /** Ändert Einstellungen sofort in der Ansicht und speichert sie. Scheitert das Speichern, gilt wieder der Stand davor. */
  function einstellungenSpeichern(neu: Partial<Einstellungen>) {
    setEinstellungen((alt) => ({ ...alt, ...neu }));
    void einstellungenAendern(neu).then((ergebnis) => {
      if (ergebnis.ok) setEinstellungen(einstellungenAus(ergebnis.wert));
      else melden(t("fehler.allgemein"), true);
    });
  }

  async function starten(eingabe: SessionStarten, nichtMehrFragen: boolean) {
    setStartbereit(null);
    if (nichtMehrFragen) {
      const ergebnis = await einstellungenAendern({ ablenkungsHinweis: false });
      if (ergebnis.ok) setEinstellungen(einstellungenAus(ergebnis.wert));
    }
    const ergebnis = await sessionStarten(eingabe);
    if (!ergebnis.ok) {
      melden(t("neue_session.fehler"), true);
      return;
    }
    setAnsicht({ art: "session", id: ergebnis.wert.id });
  }

  async function notizNeu() {
    setLeisteOffen(false);
    const ergebnis = await notizAnlegen();
    if (!ergebnis.ok) {
      melden(t("fehler.allgemein"), true);
      return;
    }
    setAnsicht({ art: "notiz", id: ergebnis.wert.id });
  }

  function oeffnen(id: string) {
    setReiter((r) => (r.includes(id) ? r : [...r, id]));
    setAnsicht({ art: "thema", id });
    setLeisteOffen(false);
  }

  /**
   * Ticket 36: Ein Eintrag unter Inhalte öffnet, wozu er gehört. Ticket 152 wie im Mockup: Eine Mitschrift öffnet ihre
   * Session im Reiter "Mitschrift", ein Lernziel die erste Mitschrift, in der es steht, sonst sein Thema.
   */
  function eintragOeffnen(art: InhaltArt, eintrag: InhaltEintrag) {
    const inMitschrift = eintrag.lernziel?.mitschriften[0]?.sessionId;
    const d = eintrag.diagramm;
    if (art === "notizen") setAnsicht({ art: "notiz", id: eintrag.id });
    else if (eintrag.quelle)
      setAnsicht({
        art: "dokument",
        dokument: {
          id: eintrag.id,
          dateiname: eintrag.titel,
          art: eintrag.quelle.art,
        },
      });
    else if (art === "sessions") setAnsicht({ art: "session", id: eintrag.id });
    else if (d?.gespeichert) setAnsicht({ art: "diagramm", id: eintrag.id });
    else if (d && eintrag.sessionId) {
      // Ein Diagramm in einer Mitschrift öffnet sie, eines aus dem Chat die Antwort im Gespräch.
      setAnsicht(
        d.nachrichtId
          ? {
              art: "session",
              id: eintrag.sessionId,
              nachrichtId: d.nachrichtId,
            }
          : { art: "session", id: eintrag.sessionId, mitschrift: true },
      );
    } else if (
      art === "mitschriften" &&
      eintrag.sessionId &&
      eintrag.mitschrift?.ohneSession
    )
      setAnsicht({
        art: "mitschrift",
        sessionId: eintrag.sessionId,
        titel: eintrag.titel,
      });
    else if (art === "mitschriften" && eintrag.sessionId)
      setAnsicht({ art: "session", id: eintrag.sessionId, mitschrift: true });
    else if (inMitschrift)
      setAnsicht({ art: "session", id: inMitschrift, mitschrift: true });
    else if (eintrag.themaId) oeffnen(eintrag.themaId);
  }

  /**
   * Ticket 101: Ein Link öffnet sein Ziel. Ein Lernziel steht auf der Seite seines Themas, eine Mitschrift im Reiter
   * "Mitschrift" ihrer Session, eine Dokumentseite oder Markierung im Viewer an dieser Seite.
   */
  function zielOeffnen(link: ZielLink, ziele: LinkZiele) {
    if (link.art === "lernziel") {
      const l = ziele.lernziele.find((x) => x.id === link.zielId);
      if (!l) return;
      setReiter((r) => (r.includes(l.themaId) ? r : [...r, l.themaId]));
      setAnsicht({ art: "thema", id: l.themaId, lernzielId: l.id });
    } else if (link.art === "mitschrift") {
      const m = ziele.mitschriften.find((x) => x.id === link.zielId);
      if (m) setAnsicht({ art: "session", id: m.sessionId, mitschrift: true });
    } else if (link.art === "diagramm") {
      // Ticket 220: Ein eingebettetes Diagramm öffnet sich unter Inhalte, Diagramme.
      setAnsicht({ art: "diagramm", id: link.zielId });
    } else {
      const m =
        link.art === "markierung"
          ? ziele.markierungen.find((x) => x.id === link.zielId)
          : undefined;
      const d = ziele.dokumente.find(
        (x) => x.id === (m ? m.dokumentId : link.zielId),
      );
      const seite = m ? m.seite : link.seite;
      if (d && (m || link.art === "dokumentseite"))
        setAnsicht({
          art: "dokument",
          dokument: { id: d.id, dateiname: d.dateiname, art: "pdf" },
          seite,
        });
    }
  }

  /** Ticket 105: die Skizze, die "Verlinkt von" oder der Ordnerbaum gerade zum Bearbeiten offen hat. */
  const [offeneSkizze, setOffeneSkizze] = useState<string | null>(null);
  const skizzeSchliessen = useCallback(() => {
    setOffeneSkizze(null);
  }, []);

  const verlinkt = useMemo(
    () => ({
      notizOeffnen: (id: string) => {
        setAnsicht({ art: "notiz", id });
        setLeisteOffen(false);
      },
      mitschriftOeffnen: (sessionId: string) => {
        setAnsicht({ art: "session", id: sessionId, mitschrift: true });
        setLeisteOffen(false);
      },
      skizzeOeffnen: (id: string) => {
        setOffeneSkizze(id);
        setLeisteOffen(false);
      },
      seiteOeffnen: (s: {
        dokumentId: string;
        dateiname: string;
        seite: number;
      }) => {
        setAnsicht({
          art: "dokument",
          dokument: { id: s.dokumentId, dateiname: s.dateiname, art: "pdf" },
          seite: s.seite,
        });
        setLeisteOffen(false);
      },
    }),
    [],
  );

  function reiterSchliessen(id: string) {
    setReiter((r) => r.filter((x) => x !== id));
    if (ansicht.art === "thema" && ansicht.id === id)
      setAnsicht({ art: "heute" });
  }

  const offeneThemen = reiter.flatMap((id) =>
    uebersicht.themen.filter((th) => th.id === id),
  );

  return (
    <TermineAnbieter>
      <EinstellungenKontext.Provider value={einstellungen}>
        <LeistensucheKontext.Provider value={leisteSuchen}>
          <VerlinktKontext value={verlinkt}>
            <MeldenAnbieter ansicht={ansicht.art} bestaetigen={melden}>
              <header className="kopf">
                <button
                  type="button"
                  className="symbol hell"
                  onClick={() => {
                    leisteSuchen("");
                  }}
                  title={t("kopf.menue")}
                  aria-label={t("kopf.menue")}
                >
                  <Icon name="menu" groesse={22} />
                </button>
                <button
                  type="button"
                  className="marke"
                  onClick={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  title={t("kopf.uebersicht")}
                >
                  {t("app.name")}
                </button>
                {offeneThemen.map((th) => {
                  const aktiv = ansicht.art === "thema" && ansicht.id === th.id;
                  return (
                    <div
                      key={th.id}
                      className={aktiv ? "reiter aktiv" : "reiter"}
                    >
                      <button
                        type="button"
                        className="reiter-name"
                        title={th.name}
                        onClick={() => {
                          oeffnen(th.id);
                        }}
                      >
                        {th.name}
                      </button>
                      <button
                        type="button"
                        className="reiter-zu"
                        title={t("kopf.reiter_schliessen")}
                        aria-label={t("kopf.reiter_schliessen")}
                        onClick={() => {
                          reiterSchliessen(th.id);
                        }}
                      >
                        <Icon name="close" groesse={15} />
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="symbol hell"
                  onClick={(e) => {
                    // Das Menü öffnet unter dem +, wie im Mockup, und bleibt im Fenster.
                    const r = e.currentTarget.getBoundingClientRect();
                    setNeuesMenue(
                      neuesMenue
                        ? null
                        : {
                            links: Math.max(
                              8,
                              Math.min(window.innerWidth - 250, r.left),
                            ),
                            oben: r.bottom + 4,
                          },
                    );
                  }}
                  title={t("kopf.neu")}
                  aria-label={t("kopf.neu")}
                  aria-haspopup="menu"
                  aria-expanded={neuesMenue !== null}
                >
                  <Icon name="add" groesse={20} />
                </button>
                <span className="luecke" />
                <button
                  type="button"
                  className={ansicht.art === "auswahl" ? "symbol hell an" : "symbol hell"}
                  onClick={() => {
                    setAnsicht({ art: "auswahl" });
                  }}
                  title={t("kopf.auswahl_titel")}
                  aria-label={t("kopf.auswahl")}
                >
                  <Icon name="playlist_play" groesse={22} />
                </button>
                <Pomodoro
                  lernt={ansicht.art === "session" && !sessionRuht}
                  sessionId={ansicht.art === "session" ? ansicht.id : null}
                  einstellungen={einstellungen}
                  aendern={einstellungenSpeichern}
                  melden={melden}
                  pause={setPomodoroPause}
                  abbrueche={abbrueche}
                />
                <button
                  type="button"
                  className={kalenderOffen ? "symbol hell an" : "symbol hell"}
                  onClick={() => {
                    setKalenderOffen(!kalenderOffen);
                  }}
                  title={t("kalender.titel")}
                  aria-label={t("kalender.titel")}
                  aria-expanded={kalenderOffen}
                >
                  <Icon name="calendar_month" groesse={20} />
                </button>
                {props.administrator ? (
                  <a href="/admin" className="rand">
                    {t("modelle.link")}
                  </a>
                ) : null}
                <span className="name">{props.benutzername}</span>
                <button type="button" className="rand" onClick={props.abmelden}>
                  {t("start.abmelden")}
                </button>
              </header>

              {ansicht.art === "inhalte" ? (
                <Inhaltsseite
                  key={`${ansicht.was}-${ansicht.anfrage ?? ""}`}
                  art={ansicht.was}
                  anfrage={ansicht.anfrage ?? ""}
                  neueNotiz={() => void notizNeu()}
                  oeffnen={(eintrag) => {
                    eintragOeffnen(ansicht.was, eintrag);
                  }}
                  abfragen={(karte) => {
                    setAnsicht({
                      art: "durchgang",
                      plan: { ansicht: null, karten: [karte] },
                      zurueck: ansicht,
                    });
                  }}
                  zurAuswahl={() => {
                    setAnsicht({ art: "auswahl" });
                  }}
                  diagrammOeffnen={(id) => {
                    setAnsicht({ art: "diagramm", id });
                  }}
                />
              ) : ansicht.art === "papierkorb" ? (
                <Papierkorb melden={melden} />
              ) : ansicht.art === "mitschrift" ? (
                <MitschriftSeite
                  key={ansicht.sessionId}
                  sessionId={ansicht.sessionId}
                  titel={ansicht.titel}
                />
              ) : ansicht.art === "diagramm" ? (
                <Diagrammansicht
                  key={ansicht.id}
                  id={ansicht.id}
                  geloescht={geloescht}
                  herkunftOeffnen={(sessionId, nachrichtId) => {
                    setAnsicht({ art: "session", id: sessionId, nachrichtId });
                  }}
                />
              ) : ansicht.art === "notiz" ? (
                <Notizansicht
                  key={ansicht.id}
                  id={ansicht.id}
                  {...(ansicht.ueberschriftId
                    ? { ueberschriftId: ansicht.ueberschriftId }
                    : {})}
                  melden={melden}
                  geloescht={geloescht}
                  herkunftOeffnen={(sessionId, nachrichtId) => {
                    setAnsicht({ art: "session", id: sessionId, nachrichtId });
                  }}
                  notizOeffnen={(id, ueberschriftId) => {
                    setAnsicht(
                      ueberschriftId === null
                        ? { art: "notiz", id }
                        : { art: "notiz", id, ueberschriftId },
                    );
                  }}
                  zielOeffnen={zielOeffnen}
                />
              ) : ansicht.art === "session" ? (
                <SessionAnsicht
                  key={ansicht.id}
                  id={ansicht.id}
                  {...(ansicht.nachrichtId
                    ? { nachrichtId: ansicht.nachrichtId }
                    : {})}
                  {...(ansicht.mitschrift ? { mitschriftZeigen: true } : {})}
                  themen={uebersicht.themen}
                  melden={melden}
                  countdown={
                    einstellungen.countdown
                      ? einstellungen.countdownSekunden
                      : null
                  }
                  ruht={setSessionRuht}
                  abgebrochen={abbrechen}
                  pomodoroPause={pomodoroPause}
                  einstellungenOeffnen={() => {
                    setEinstellungenOffen(true);
                  }}
                  zurUebersicht={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  geloescht={(name) => {
                    melden(t("session.geloescht", { name }));
                    setAnsicht({ art: "heute" });
                    void neuLaden();
                  }}
                />
              ) : ansicht.art === "dokument" ? (
                <Dokumentansicht
                  key={`${ansicht.dokument.id}-${ansicht.fundstelle ? `${String(ansicht.fundstelle.seite)}:${String(ansicht.fundstelle.von)}` : ""}-${String(ansicht.seite ?? "")}`}
                  dokument={ansicht.dokument}
                  {...(ansicht.fundstelle
                    ? { fundstelle: ansicht.fundstelle }
                    : {})}
                  {...(ansicht.seite !== undefined
                    ? { seite: ansicht.seite }
                    : {})}
                  verlinktZeigen
                  zurueckText="thema.zurueck"
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                />
              ) : ansicht.art === "auswahl" ? (
                <Auswahlseite
                  starten={(plan) => {
                    setAnsicht({
                      art: "durchgang",
                      plan,
                      zurueck: { art: "auswahl" },
                    });
                  }}
                  nacherzaehlen={(session) => {
                    setAnsicht({
                      art: "nacherzaehlen",
                      session,
                      zurueck: { art: "auswahl" },
                    });
                  }}
                  melden={melden}
                />
              ) : ansicht.art === "transparenz" ? (
                <Transparenzseite />
              ) : ansicht.art === "impressum" ? (
                <Impressum />
              ) : ansicht.art === "fehler" ? (
                <MeineFehler
                  key={ansicht.aufgeklappt ?? ""}
                  {...(ansicht.aufgeklappt
                    ? { aufgeklappt: ansicht.aufgeklappt }
                    : {})}
                  ueben={(karte) => {
                    setAnsicht({
                      art: "durchgang",
                      plan: { ansicht: null, karten: [karte] },
                      zurueck: { art: "fehler" },
                    });
                  }}
                  sessionOeffnen={(id) => {
                    setAnsicht({ art: "session", id });
                  }}
                  melden={melden}
                />
              ) : ansicht.art === "nacherzaehlen" ? (
                <SessionNacherzaehlen
                  key={ansicht.session.id}
                  session={ansicht.session}
                  beenden={() => {
                    setAnsicht(ansicht.zurueck);
                  }}
                />
              ) : ansicht.art === "durchgang" ? (
                <Durchgang
                  plan={ansicht.plan}
                  beenden={() => {
                    setAnsicht(ansicht.zurueck);
                  }}
                  melden={melden}
                />
              ) : ansicht.art === "streak" ? (
                <Profilseite
                  profil={profil}
                  themen={uebersicht.themen}
                  geaendert={() => void profilNeuLaden()}
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  melden={melden}
                />
              ) : ansicht.art === "gemeinsam" ? (
                <Gemeinsam
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  melden={melden}
                  themenGeaendert={() => void neuLaden()}
                />
              ) : ansicht.art === "heute" ? (
                <main className="start">
                  <div className="start-kopfzeile">
                    <StreakKnopf
                      profil={profil}
                      oeffnen={() => {
                        setAnsicht({ art: "streak" });
                      }}
                    />
                    <span className="luecke" />
                    <button
                      type="button"
                      className="gemeinsam-knopf"
                      onClick={() => {
                        setAnsicht({ art: "gemeinsam" });
                      }}
                      title={t("gemeinsam.oeffnen")}
                      aria-label={t("gemeinsam.oeffnen")}
                    >
                      <Icon name="groups-fill" groesse={38} />
                    </button>
                  </div>
                  <h1>
                    {t("start.hallo", { benutzername: props.benutzername })}
                  </h1>
                  <p className="leise">{t("start.leer")}</p>
                  <Weitermachen
                    fortsetzen={(id) => {
                      setAnsicht({ art: "session", id });
                    }}
                  />
                  <TermineHeute melden={melden} />
                  <WiederholenHeute
                    starten={(plan) => {
                      setAnsicht({
                        art: "durchgang",
                        plan,
                        zurueck: { art: "heute" },
                      });
                    }}
                    nacherzaehlen={(session) => {
                      setAnsicht({
                        art: "nacherzaehlen",
                        session,
                        zurueck: { art: "heute" },
                      });
                    }}
                    melden={melden}
                  />
                  <Gespraech />
                </main>
              ) : (
                <Themenseite
                  key={ansicht.id}
                  id={ansicht.id}
                  {...(ansicht.lernzielId
                    ? { lernzielId: ansicht.lernzielId }
                    : {})}
                  nacherzaehlen={(session) => {
                    setAnsicht({
                      art: "nacherzaehlen",
                      session,
                      zurueck: { art: "thema", id: ansicht.id },
                    });
                  }}
                  sessionOeffnen={(id, mitschrift) => {
                    setAnsicht(mitschrift ? { art: "session", id, mitschrift: true } : { art: "session", id });
                  }}
                  neueSession={() => {
                    setSessionOffen(true);
                  }}
                  hintergrund={hintergrund}
                  hintergrundSpeichern={hintergrundSpeichern}
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  geloescht={(name) => {
                    setReiter((r) => r.filter((x) => x !== ansicht.id));
                    melden(t("thema.geloescht", { name }));
                    setAnsicht({ art: "heute" });
                    void neuLaden();
                  }}
                  melden={melden}
                />
              )}

              {leisteOffen && (
                <Seitenleiste
                  anfrage={leisteAnfrage}
                  vollbild={leisteZurSession !== null}
                  zurSession={leisteZurSession}
                  uebersicht={uebersicht}
                  geaendert={() => void neuLaden()}
                  oeffnen={oeffnen}
                  dokumentOeffnen={(dokument) => {
                    setAnsicht({ art: "dokument", dokument });
                    setLeisteOffen(false);
                  }}
                  sessionOeffnen={(id, mitschrift) => {
                    setAnsicht(
                      mitschrift
                        ? { art: "session", id, mitschrift: true }
                        : { art: "session", id },
                    );
                    setLeisteOffen(false);
                  }}
                  trefferOeffnen={({
                    dokumentId,
                    dateiname,
                    art,
                    fundort,
                    seite,
                    von,
                    bis,
                  }) => {
                    // Ein Treffer im Dateinamen hat keine Stelle im Text, der Viewer öffnet Seite 1 (Ticket 82).
                    const dokument = { id: dokumentId, dateiname, art };
                    setAnsicht(
                      fundort === "name"
                        ? { art: "dokument", dokument }
                        : {
                            art: "dokument",
                            dokument,
                            fundstelle: { seite, von, bis },
                          },
                    );
                    setLeisteOffen(false);
                  }}
                  notizOeffnen={(id) => {
                    setAnsicht({ art: "notiz", id });
                    setLeisteOffen(false);
                  }}
                  neueNotiz={() => void notizNeu()}
                  eintragOeffnen={(art, eintrag) => {
                    eintragOeffnen(art, eintrag);
                    setLeisteOffen(false);
                  }}
                  inhalteOeffnen={(was, anfrage) => {
                    setAnsicht(
                      anfrage
                        ? { art: "inhalte", was, anfrage }
                        : { art: "inhalte", was },
                    );
                    setLeisteOffen(false);
                  }}
                  fehlerOeffnen={(aufgeklappt) => {
                    setAnsicht(
                      aufgeklappt
                        ? { art: "fehler", aufgeklappt }
                        : { art: "fehler" },
                    );
                    setLeisteOffen(false);
                  }}
                  papierkorbOeffnen={() => {
                    setAnsicht({ art: "papierkorb" });
                    setLeisteOffen(false);
                  }}
                  neuesThema={() => {
                    setLeisteOffen(false);
                    setNeuOffen(true);
                  }}
                  einstellungenOeffnen={() => {
                    setLeisteOffen(false);
                    setEinstellungenOffen(true);
                  }}
                  melden={melden}
                  schliessen={() => {
                    setLeisteOffen(false);
                  }}
                />
              )}
              {neuesMenue && (
                <>
                  <div
                    className="menue-hintergrund"
                    onClick={() => {
                      setNeuesMenue(null);
                    }}
                  />
                  <div
                    className="menue"
                    role="menu"
                    style={{ left: neuesMenue.links, top: neuesMenue.oben }}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNeuesMenue(null);
                        setSessionOffen(true);
                      }}
                    >
                      <Icon name="play_circle" groesse={19} className="menue-symbol" />
                      {t("kopf.neu.session")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNeuesMenue(null);
                        setNeuOffen(true);
                      }}
                    >
                      <Icon name="create_new_folder" groesse={19} className="menue-symbol" />
                      {t("kopf.neu.thema")}
                    </button>
                  </div>
                </>
              )}
              {sessionOffen && (
                <NeueSession
                  themen={uebersicht.themen}
                  themaId={ansicht.art === "thema" ? ansicht.id : null}
                  neuesThema={() => {
                    setSessionOffen(false);
                    setNeuOffen(true);
                  }}
                  schliessen={() => {
                    setSessionOffen(false);
                  }}
                  melden={melden}
                  fertig={(eingabe) => {
                    // Wie im Mockup schliesst der Dialog zuerst. × im Ablenkungs-Hinweis bricht dann ganz ab.
                    setSessionOffen(false);
                    if (einstellungen.ablenkungsHinweis)
                      setStartbereit(eingabe);
                    else void starten(eingabe, false);
                  }}
                />
              )}
              {startbereit && (
                <Ablenkungen
                  starten={(nichtMehrFragen) =>
                    void starten(startbereit, nichtMehrFragen)
                  }
                  abbrechen={() => {
                    setStartbereit(null);
                  }}
                />
              )}
              {neuOffen && (
                <NeuesThema
                  ordner={uebersicht.ordner}
                  hintergrund={hintergrund}
                  hintergrundSpeichern={hintergrundSpeichern}
                  schliessen={() => {
                    setNeuOffen(false);
                  }}
                  angelegt={(thema, hinweis) => {
                    setNeuOffen(false);
                    void neuLaden().then(() => {
                      oeffnen(thema.id);
                    });
                    melden(hinweis ?? t("neues_thema.angelegt"));
                  }}
                />
              )}
              {kalenderOffen && (
                <Kalender
                  themen={uebersicht.themen}
                  themaId={ansicht.art === "thema" ? ansicht.id : null}
                  melden={melden}
                  schliessen={() => {
                    setKalenderOffen(false);
                  }}
                />
              )}
              {einstellungenOffen && (
                <Einstellungsfenster
                  profil={profil}
                  benutzername={props.benutzername}
                  hintergrund={hintergrund}
                  hintergrundSpeichern={hintergrundSpeichern}
                  einstellungen={einstellungen}
                  aendern={einstellungenSpeichern}
                  kontoGeloescht={props.kontoGeloescht}
                  datenschutzOeffnen={() => {
                    setEinstellungenOffen(false);
                    setAnsicht({ art: "transparenz" });
                  }}
                  impressumOeffnen={() => {
                    setEinstellungenOffen(false);
                    setAnsicht({ art: "impressum" });
                  }}
                  melden={melden}
                  schliessen={() => {
                    setEinstellungenOffen(false);
                  }}
                />
              )}
              {meldung && !meldung.stoerung && (
                <div className="meldung" role="status">
                  {meldung.text}
                </div>
              )}
              {meldung?.stoerung && (
                <div
                  className="meldung"
                  role="status"
                  onMouseEnter={() => {
                    window.clearTimeout(meldungUhr.current);
                  }}
                  onMouseLeave={() => {
                    ausblenden(3000);
                  }}
                  onFocus={() => {
                    window.clearTimeout(meldungUhr.current);
                  }}
                  onBlur={() => {
                    ausblenden(3000);
                  }}
                >
                  {meldung.text} <MeldenKnopf fehlertext={meldung.text} />
                </div>
              )}
              {offeneSkizze && (
                <GespeicherteSkizze
                  key={offeneSkizze}
                  id={offeneSkizze}
                  schliessen={skizzeSchliessen}
                />
              )}
            </MeldenAnbieter>
          </VerlinktKontext>
        </LeistensucheKontext.Provider>
      </EinstellungenKontext.Provider>
    </TermineAnbieter>
  );
}

/**
 * Ticket 27: "Weitermachen" auf der Übersicht. Zuerst die Sessions mit übersprungener Nacherzählung, mit dem Etikett
 * "Nacherzählung offen" und dem Knopf "Nacherzählen" wie im Mockup, dann die unterbrochenen mit "Fortsetzen". "Fortsetzen"
 * setzt die Session wieder auf "läuft" und öffnet sie an derselben Stelle.
 */
function Weitermachen(props: { fortsetzen: (id: string) => void }) {
  const t = useT();
  const [sessions, setSessions] = useState<WeitermachenListe>([]);
  useEffect(() => {
    void weitermachenLaden().then((ergebnis) => {
      if (ergebnis.ok) setSessions(ergebnis.wert);
    });
  }, []);
  if (sessions.length === 0) return null;
  return (
    <section className="weitermachen" aria-label={t("start.weitermachen")}>
      <h2>{t("start.weitermachen")}</h2>
      <ul>
        {sessions.map((s) => (
          <li key={s.id}>
            <Icon name="forum" groesse={18} className="gruen-symbol" />
            <span className="wachsen">{s.name}</span>
            {s.art === "nacherzaehlung" && (
              <span className="etikett">{t("start.nacherzaehlung_offen")}</span>
            )}
            <button
              type="button"
              className="haupt"
              title={
                s.art === "nacherzaehlung"
                  ? t("start.nacherzaehlen_hilfe")
                  : undefined
              }
              onClick={() => {
                if (s.art === "nacherzaehlung") {
                  props.fortsetzen(s.id);
                  return;
                }
                void sessionUnterbrechen(s.id, true).then((ergebnis) => {
                  if (ergebnis.ok) props.fortsetzen(s.id);
                });
              }}
            >
              {t(
                s.art === "nacherzaehlung"
                  ? "start.nacherzaehlen"
                  : "start.fortsetzen",
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
