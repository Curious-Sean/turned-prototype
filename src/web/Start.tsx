import { KartenErstellenOhneThema } from "./Karteikarten";
import { Hinweise } from "./Hinweise";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  GespeicherteVorlage,
  InhaltArt,
  InhaltEintrag,
  LernzieleSpeichern,
  Lerntreffer,
  Profil,
  SessionStarten,
  ThemenUebersicht,
} from "../shared/schemas";
import { Ablenkungen } from "./Ablenkungen";
import { aenderungMelden, useBeiAenderung } from "./aenderungen";
import { useLernzeit } from "./aktiveMinuten";
import {
  Dokumentansicht,
  type Fundstelle,
  type Gezeigt,
} from "./Dokumentansicht";
import {
  diagrammAnlegen,
  einstellungenAendern,
  hintergrundAendern,
  lernzieleSpeichern,
  notizAnlegen,
  profilLaden,
  sessionStarten,
  sessionUnterbrechen,
  wiederholenLaden,
  themenLaden,
  dienstschluesselLaden,
  evidenzStandLaden, modellzugangLaden,
} from "./api";
import { useGeoeffnet } from "./TagesTodos";
import { KaestenWahl } from "./Uebersicht";
import { GrosseListe } from "./GrosseListe";
import type { Reiter } from "./Listenkopf";
import { Uebersichtskaesten } from "./Startkasten";
import { Randgriff, Spaltengriff } from "./Uebersichtsgriffe";
import { Erstellen } from "./Erstellen";
import { EinstellungenAendernKontext } from "./Guttun";
import { Icon } from "./Icon";
import { SESSION_SYMBOL, THEMA_SYMBOL } from "./inhalt-symbole";
import { Lernsuche } from "./Lernsuche";
import { Inhaltsseite } from "./Inhaltsseite";
import { Kalender } from "./Kalender";
import { LeistensucheKontext, type ZumELearning, type ZurSession } from "./Leistensuche";
import { NeueSession } from "./NeueSession";
import { NeuesThema } from "./NeuesThema";
import { Demo } from "./Demo";
import { Diagrammansicht } from "./Diagrammansicht";
import { Aktualisierungsfrage } from "./Aktualisierung";
import { Sicherungshinweis } from "./Sicherung";
import { MeldenAnbieter, MeldenKnopf } from "./Meldefenster";
import { Notizansicht } from "./Notizansicht";
import { lernortErstellen } from "./lernort";
import { Pomodoro } from "./Pomodoro";

import {
  EinstellungenKontext,
  EinstellungenOeffnenKontext,
  type EinstellungenZiel,
  einstellungenAus,
  Einstellungsfenster,
  type Einstellungen,
} from "./Einstellungen";
import { Planungsseite } from "./Planung";
import { TagebuchSeite, type TagebuchWahl } from "./Tagebuch";
import { Profilseite, StreakKnopf } from "./Profil";
import { Laden } from "./Laden";
import { themeAnwenden, themeMerken } from "./theme";
import type { ThemeId } from "../shared/themes";
import { VorlagenKontext } from "./Filterwahl";
import { Gluecksrad, heuteEintraegeLaden, themaEintraegeLaden, RadKnopf } from "./Gluecksrad";
import { ELearningErstellen } from "./ELearning";
import { Gemeinsam } from "./Gemeinsam";
import { VerlinktKontext } from "./Verlinkt";
import { GespeicherteSkizze } from "./Skizzeneditor";
import type { ZielLink } from "../shared/notiz-links";
import type { LinkZiele, UebersichtKasten } from "../shared/schemas";
import { SessionAnsicht, type Sessionsteuerung } from "./SessionAnsicht";
import { Papierkorb } from "./Papierkorb";
import { MitschriftSeite } from "./Mitschrift";
import { Seitenleiste, type PlusArt } from "./Seitenleiste";
import { hochgeladen, HochladenDialog, hochladenMeldungen } from "./Dokumente";
import { MeineFehler } from "./Fehler";
import { Transparenzseite } from "./Transparenz";
import { Impressum } from "./Impressum";
import { hintergrundMelder } from "./hintergrund";
import { EvidenzZugangKontext } from "./ExterneEvidenz";
import { turnyVerbunden } from "./Modellzugang";
import { Hintergrundarbeit } from "./Hintergrundarbeit";
import { useT } from "./sprache";
import { TermineAnbieter } from "./Termine";
import { Themenseite } from "./Themenseite";
import {
  Durchgang,
  SessionNacherzaehlen,
  planAus,
  type Durchgangsplan,
} from "./Wiederholen";
import type { WiederholSession, WiederholWahl } from "../shared/schemas";

/** Lädt mit den Schachregeln erst, wenn die Person spielt. */
const Schachseite = lazy(() => import("./Schach"));

/** Was "Neue Session" zum Starten liefert: die Felder der Session und die neuen Lernziele für das Thema (Ticket 237). */
interface Startbereit {
  eingabe: SessionStarten;
  neueLernziele: LernzieleSpeichern["lernziele"];
}

type Ansicht =
  | { art: "heute" }
  | { art: "thema"; id: string; lernzielId?: string }
  | { art: "session"; id: string; nachrichtId?: string; mitschrift?: true; evidenzNr?: number }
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
  /** Ticket 582: ein Rückblick aus Inhalte, Tagebuch. */
  | { art: "tagebuch"; wahl: TagebuchWahl }
  /** Ticket 583: über "Planen" im Kalender. */
  | { art: "planung" }
  /** Ticket 350: `neu` öffnet die Seite gleich mit "+ Neue Skizze" oder "+ Neues Todo", aus dem Plus der Seitenleiste. */
  | { art: "inhalte"; was: InhaltArt; anfrage?: string; neu?: true }
  /** Ticket 498: die Liste der Übersicht gross. */
  | { art: "liste" }
  | { art: "durchgang"; plan: Durchgangsplan; zurueck: Ansicht }
  | { art: "streak" }
  /** Ticket 626. */
  | { art: "schach" }
  /** Ticket 39: "Gemeinsam lernen" mit der Challenge. */
  | { art: "gemeinsam" }
  /** Ticket 42: der Assistent "Neues E-Learning". */
  /** Ticket 155: mit `id` ändert der Assistent dieses E-Learning und speichert eine neue Fassung. */
  | { art: "e_learning_neu"; id?: string }
  | { art: "nacherzaehlen"; session: WiederholSession; zurueck: Ansicht }
  /** Ticket 164: `aufgeklappt`, der Fehler aus der Seitenleiste, steht mit Lösung aufgeklappt da. */
  | { art: "fehler"; aufgeklappt?: string }
  | { art: "transparenz" }
  /** Ticket 99. */
  | { art: "papierkorb" }
  | { art: "impressum" };

/**
 * Wohin es nach einem Durchgang geht, entschieden am 25.12.2026 vom Gründer (Ticket 498): Gehören alle Karten zu einem
 * Thema, auf dessen Seite. Sonst dorthin zurück, wo der Durchgang begann.
 */
function nachDurchgang(plan: Durchgangsplan, beginn: Ansicht): Ansicht {
  const [erste] = plan.karten;
  return erste?.themaId && plan.karten.every((k) => k.themaId === erste.themaId) ? { art: "thema", id: erste.themaId } : beginn;
}

/**
 * Oberfläche nach dem Login, wie im Mockup: obere Leiste mit ☰, Turned, geöffneten Themen als Reiter und +.
 * Das + öffnet ein Menü mit "Neue Session" und "Neues Thema". Nach "Plan erstellen" in "Neue Session" kommt der
 * Ablenkungs-Hinweis, falls die Person ihn nicht abgeschaltet hat. Erst danach startet die Session, und ihre Ansicht
 * öffnet sich mit dem Plan.
 * Die Übersicht zeigt vorerst den Gruss und das Gespräch mit Turny. Weitere Inhalte kommen in späteren Tickets.
 * "Dein Hintergrund" liegt hier, weil "Neues Thema" und jede Themenseite ihn zeigen und ändern.
 * Rechts im Kopf öffnet die Lupe die Suche im Vollbild (Ticket 248). Abmelden steht in den Einstellungen im Konto.
 * Rechts im Kopf öffnet das Kalendersymbol den Kalender mit den Terminen aller Themen.
 * Ein Dokument unter "Nicht zugeordnet" öffnet die Seitenleiste im Viewer, "Zurück" führt zur Übersicht (Ticket 81).
 * Ebenso ein Treffer der Suche in der Seitenleiste, dann an seiner Stelle (Ticket 14).
 * Die Seitenleiste öffnet mit einer Anfrage, etwa für "Dokument hinzufügen" (Ticket 200).
 * Eine eigene Notiz öffnet sie zum Schreiben, wie die Ansicht "Notiz" im Mockup; "Turned" führt zurück (Ticket 96).
 */
export function Start(props: {
  hintergrund: string;
  /** Die Einstellungen der Person beim Laden (Ticket 40). */
  einstellungen: Einstellungen;
  /** Ticket 484: beim Laden, danach hält `Start` sie. */
  /** Ticket 748: das eingeschaltete Theme. */
  theme: ThemeId;
  vorlagen: GespeicherteVorlage[];
  /** "Konto löschen" ist durch, die Person ist abgemeldet (Ticket 40). */
  kontoGeloescht: () => void | Promise<void>;
}) {
  const t = useT();
  const [uebersicht, setUebersicht] = useState<ThemenUebersicht>({
    ordner: [],
    themen: [],
  });
  const [ansicht, setAnsicht] = useState<Ansicht>({ art: "heute" });
  /** Ticket 27: Die offene Session ist unterbrochen oder fertig, der Pomodoro steht still wie im Mockup. */
  const [sessionRuht, setSessionRuht] = useState(false);
  /** Ticket 172: Der Pomodoro steht in der Pause. Dann fragt Turny bei Stille nicht nach, und die Minuten zählen nicht. */
  const [pomodoroPause, setPomodoroPause] = useState(false);
  /** Ticket 252: Pause und Abschliessen der offenen Session, für den Pomodoro. */
  const [sessionsteuerung, setSessionsteuerung] = useState<Sessionsteuerung | null>(null);
  /**
   * Ticket 227: Abbrüche der Person in einer Session, "Abschliessen" und Verlassen. Jeder kostet Turny
   * sein angefangenes Strickstück, ausser die Batterie ist tief.
   */
  const [abbrueche, setAbbrueche] = useState(0);
  const abbrechen = useCallback(() => {
    setAbbrueche((n) => n + 1);
  }, []);
  const offeneSession = ansicht.art === "session" ? ansicht.id : null;
  /** Wohin "Weiter" im Pomodoro führt (Tickets 327, 388 und 631). */
  const [letzter] = useState(() => lernortErstellen());
  const gemerkt = useSyncExternalStore(letzter.abonnieren, letzter.stand);
  const imDurchgang = ansicht.art === "durchgang";
  const kartenLaufen = imDurchgang && gemerkt.karten !== null;
  const lernort = offeneSession ?? (kartenLaufen ? "karten" : null);
  const lernortVorher = useRef(lernort);
  useEffect(() => {
    const vorher = lernortVorher.current;
    lernortVorher.current = lernort;
    // Nach der letzten Karte steht die Statistik da. Der Durchgang ist fertig, nicht abgebrochen.
    if (vorher !== null && vorher !== lernort && !(vorher === "karten" && imDurchgang)) abbrechen();
  }, [lernort, imDurchgang, abbrechen]);
  useEffect(() => {
    if (offeneSession !== null) letzter.sessionGeoeffnet(offeneSession);
  }, [offeneSession, letzter]);
  useEffect(() => {
    if (sessionsteuerung?.abgeschlossen && offeneSession !== null) letzter.sessionVergessen(offeneSession);
  }, [sessionsteuerung?.abgeschlossen]);
  useEffect(() => {
    void letzter.pruefen();
  }, [letzter]);
  // Ticket 327: Mit einem Thema können seine Sessions gehen, "Weiter" soll in keine gelöschte führen.
  useBeiAenderung(["sessions", "themen"], () => void letzter.pruefen());
  useGeoeffnet();
  useLernzeit(
    ((ansicht.art === "session" && !sessionRuht) || imDurchgang) && !pomodoroPause,
    imDurchgang,
    ansicht.art === "session" ? ansicht.id : null,
    // Ticket 661: das Thema der Karte, die gerade dran ist.
    ansicht.art === "durchgang" ? (ansicht.plan.karten.find((k) => k.id === gemerkt.karten?.karten[gemerkt.karten.stelle])?.themaId ?? null) : null,
  );
  const [reiter, setReiter] = useState<string[]>([]);
  const [leisteOffen, setLeisteOffen] = useState(false);
  /** Die Anfrage, mit der die Seitenleiste öffnet. Leer über ☰, gefüllt aus dem Viewer. */
  const [leisteAnfrage, setLeisteAnfrage] = useState("");
  /** Ticket 200: Die Leiste öffnet aus dieser Session, mit der Suche im Vollbild. */
  const [leisteZurSession, setLeisteZurSession] = useState<ZurSession | null>(null);
  /** Ticket 483: Die Leiste öffnet aus "Aus der Suche" im Assistenten zum E-Learning, mit der Suche im Vollbild. */
  const [leisteZumELearning, setLeisteZumELearning] = useState<ZumELearning | null>(null);
  /** Tickets 248 und 267: Die Leiste öffnet über den Suchknopf im Kopf oder "In allem suchen" der Übersicht, mit der Suche im Vollbild. */
  const [leisteVollbild, setLeisteVollbild] = useState(false);
  const [neuesMenue, setNeuesMenue] = useState<{
    links: number;
    oben: number;
  } | null>(null);
  const [neuOffen, setNeuOffen] = useState(false);
  /** Ticket 309: Das Plus an einem Thema der Seitenleiste legt das neue Thema in dessen Ordner. */
  const [neuesThemaOrdner, setNeuesThemaOrdner] = useState<string | null>(null);
  /** Ticket 503: "Neues Thema" aus einer Session heraus. Das Thema geht dann an sie, und ihre Ansicht bleibt offen. */
  const themaFuerSession = useRef<((thema: { id: string; name: string }) => void) | null>(null);
  /** Ticket 309: Das Plus an einer Session der Seitenleiste wählt ihr Thema vor, null "Keine". Sonst gilt die Ansicht. Ticket 570: Die Themenseite wählt ein Lernziel vor. */
  const [sessionVorwahl, setSessionVorwahl] = useState<{ themaId: string | null; lernzielId?: string | undefined } | null>(null);
  const [sessionOffen, setSessionOffen] = useState(false);
  /** Ticket 385: die Karte mit dem Glücksrad über Heute. */
  const [radOffen, setRadOffen] = useState(false);
  /** Ticket 314: "Neue Karteikarte" aus der grossen Ansicht der Liste. */
  const [karteOhneThema, setKarteOhneThema] = useState(false);
  /** Ticket 498: Der Reiter bleibt beim Wechsel zwischen Übersicht und grosser Ansicht. */
  const [listenreiter, setListenreiter] = useState<Reiter>("alles");
  /**
   * Ticket 350: "Dokument hinzufügen" aus dem Plus an "Quellen" in der Seitenleiste, ohne Thema. Ticket 709: oder aus der
   * Kopfleiste zurück zur Suche im Web, mit dem Thema, in dem sie begann.
   */
  const [hochladenOffen, setHochladenOffen] = useState<{ themaId: string | null } | null>(null);
  /** Ticket 709: Ob ein Zugang im Web suchen kann. Neu gefragt, wenn "Einstellungen" schliesst. */
  const [evidenzZugang, setEvidenzZugang] = useState(false);
  const evidenzNr = useRef(0);
  // Ticket 309: Die Vorwahl aus der Seitenleiste gilt nur für dieses eine Öffnen der Dialoge.
  useEffect(() => {
    if (!sessionOffen) setSessionVorwahl(null);
  }, [sessionOffen]);
  useEffect(() => {
    if (neuOffen) return;
    setNeuesThemaOrdner(null);
    themaFuerSession.current = null;
  }, [neuOffen]);
  /** Die Felder aus "Neue Session", solange der Ablenkungs-Hinweis offen ist. */
  const [startbereit, setStartbereit] = useState<Startbereit | null>(null);
  const [kalenderOffen, setKalenderOffen] = useState(false);
  const [hintergrund, setHintergrund] = useState(props.hintergrund);
  const [einstellungen, setEinstellungen] = useState(props.einstellungen);
  /** Ticket 484: die eigenen und geänderten Vorlagen der Übersicht. */
  const [vorlagen, setVorlagen] = useState(props.vorlagen);
  const vorlagenKontext = useMemo(() => ({ gespeichert: vorlagen, setGespeichert: setVorlagen }), [vorlagen]);
  /**
   * Die Einblendung unten. `stoerung`: eine Störung mit dem Knopf "Melden" (Ticket 72). `zurueck`: nimmt den gemeldeten
   * Schritt zurück, mit dem Knopf "Rückgängig" (Ticket 251). Mit einem Knopf steht sie länger.
   */
  const [meldung, setMeldung] = useState<{
    text: string;
    stoerung: boolean;
    zurueck?: () => void;
  } | null>(null);
  /** Ticket 38: Streak, XP, Ziel und Verbrauch. Neu geladen, wenn die Übersicht, "Streak" oder "Einstellungen" öffnet. */
  const [profil, setProfil] = useState<Profil | null>(null);
  const [theme, setTheme] = useState(props.theme);
  useEffect(() => {
    themeAnwenden(theme);
    themeMerken(theme);
  }, [theme]);
  const [ladenOffen, setLadenOffen] = useState(false);
  const [einstellungenOffen, setEinstellungenOffen] = useState(false);
  /** Ticket 305: die Stelle, an der das Fenster aufgeht, wenn nicht die Seitenleiste es öffnet. */
  const [einstellungenZiel, setEinstellungenZiel] = useState<EinstellungenZiel | undefined>(undefined);
  const einstellungenAn = useCallback((ziel: EinstellungenZiel) => {
    setEinstellungenZiel(ziel);
    setEinstellungenOffen(true);
  }, []);
  // Geschlossen gilt das Ziel nicht mehr: Die Seitenleiste öffnet wieder beim Konto.
  useEffect(() => {
    if (!einstellungenOffen) setEinstellungenZiel(undefined);
  }, [einstellungenOffen]);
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
      ansicht.art === "thema" ||
      ansicht.art === "streak" ||
      einstellungenOffen
    )
      void profilNeuLaden();
  }, [ansicht.art, einstellungenOffen, profilNeuLaden]);
  /** Ticket 697: ob Cohere eingerichtet ist. Neu gefragt, wenn "Einstellungen" schliesst: Dort trägt die Person den Schlüssel ein. */
  const [nachBedeutung, setNachBedeutung] = useState(false);
  /** Ticket 786: Mit einem Sprachmodell sucht auf der Übersicht und der Themenseite Turny. */
  const [mitTurny, setMitTurny] = useState(false);
  useEffect(() => {
    if (einstellungenOffen) return;
    void dienstschluesselLaden().then((antwort) => {
      if (antwort.ok) setNachBedeutung(antwort.wert.cohere !== null);
    });
    void modellzugangLaden().then((antwort) => {
      if (antwort.ok) setMitTurny(turnyVerbunden(antwort.wert));
    });
    void evidenzStandLaden().then((antwort) => {
      if (antwort.ok) setEvidenzZugang(antwort.wert.weg !== null);
    });
  }, [einstellungenOffen]);

  const leisteSuchen = useCallback((anfrage: string, zurSession?: ZurSession) => {
    setLeisteAnfrage(anfrage);
    setLeisteZurSession(zurSession ?? null);
    setLeisteZumELearning(null);
    setLeisteVollbild(zurSession !== undefined);
    setLeisteOffen(true);
  }, []);

  const eLearningMaterialSuchen = useCallback((zumELearning: ZumELearning) => {
    setLeisteAnfrage("");
    setLeisteZurSession(null);
    setLeisteZumELearning(zumELearning);
    setLeisteVollbild(true);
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
    (text: string, stoerung = false, zurueck?: () => void) => {
      // Ticket 777: Ein gelungenes Hochladen hat keinen Text.
      if (text === "") return;
      setMeldung({ text, stoerung, zurueck });
      ausblenden(stoerung || zurueck ? 8000 : 3000);
    },
    [ausblenden],
  );
  // Ticket 650: Was nach dem Schliessen eines Fensters fertig wird oder scheitert. `t` ist bei jedem Zeichnen neu.
  const tJetzt = useRef(t);
  useEffect(() => {
    tJetzt.current = t;
  });
  useEffect(
    () =>
      hintergrundMelder((text, stoerung) => {
        melden(tJetzt.current(text), stoerung);
      }),
    [melden],
  );

  /** Ticket 681: Zu diesem Thema soll "Lernziele ergänzen" aufgehen, sobald seine Seite steht. */
  const [ergaenzenIn, setErgaenzenIn] = useState<string | null>(null);
  const ergaenzenGeoeffnet = useCallback(() => {
    setErgaenzenIn(null);
  }, []);

  /**
   * Ticket 258: Ein Treffer der Lernsuche. Eine Session geht auf, eine pausierte läuft dabei weiter wie über
   * "Fortsetzen". Ein Kartendeck startet die Abfrage all seiner Karten in der Ansicht "Breit", die auch zeigt, was sitzt.
   */
  const trefferOeffnen = useCallback(
    async (treffer: Lerntreffer, zurueck: Ansicht) => {
      if (treffer.art === "session") {
        if (treffer.status === "unterbrochen" && !(await sessionUnterbrechen(treffer.id, true)).ok) {
          melden(t("fehler.allgemein"), true);
          return;
        }
        setAnsicht({ art: "session", id: treffer.id });
        return;
      }
      // Alle Karten des Decks, die schon einmal beantwortet sind, wie zuvor die Ansicht "Breit".
      const alles: WiederholWahl = { tiefe: null, fokus: null, folge: "faellig", markiert: false };
      const ergebnis = await wiederholenLaden(alles, null, false, { sets: [treffer.id] });
      if (!ergebnis.ok) {
        melden(t("fehler.allgemein"), true);
        return;
      }
      const plan = planAus(ergebnis.wert, alles);
      if (plan.karten.length === 0) {
        melden(t("lernsuche.deck_leer"));
        return;
      }
      setAnsicht({ art: "durchgang", plan, zurueck: nachDurchgang(plan, zurueck) });
    },
    [melden, t],
  );

  /** Ticket 631: "Weiter" im Pomodoro führt zu den Karten oder in die Session, je nachdem, was zuletzt offen war. */
  async function weiterlernen() {
    const ziel = await letzter.ziel();
    if (ziel === "fehler") melden(t("fehler.allgemein"), true);
    else if (ziel?.art === "durchgang") setAnsicht({ ...ziel, zurueck: nachDurchgang(ziel.plan, { art: "heute" }) });
    else if (ziel) setAnsicht(ziel);
  }
  const kartensteuerung: Sessionsteuerung | null =
    kartenLaufen
      ? {
          laeuft: true,
          abschliessbar: false,
          abgeschlossen: false,
          karten: true,
          pausieren: () => {
            setAnsicht(ansicht.zurueck);
          },
          abschliessen: () => undefined,
        }
      : null;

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
    // Ticket 324: Bis dahin blieb ein ungespeicherter Wert stehen, bis ein späteres Speichern ihn still zurücksetzte.
    const davor = Object.fromEntries(Object.keys(neu).map((k) => [k, einstellungen[k as keyof Einstellungen]])) as Partial<Einstellungen>;
    setEinstellungen((alt) => ({ ...alt, ...neu }));
    void einstellungenAendern(neu).then((ergebnis) => {
      if (ergebnis.ok) setEinstellungen(einstellungenAus(ergebnis.wert));
      else {
        setEinstellungen((alt) => ({ ...alt, ...davor }));
        melden(t("fehler.allgemein"), true);
      }
    });
  }

  /** Ticket 290: ob ein Kasten der Übersicht eingeblendet ist. */
  const sichtbar = (k: UebersichtKasten) => !einstellungen.uebersichtAusgeblendet.includes(k);

  /** Ticket 237: Im Dialog eingetragene Lernziele kommen zuerst ins Thema und in seinen Plan, dann startet die Session mit ihnen. */
  async function starten({ eingabe, neueLernziele }: Startbereit, nichtMehrFragen: boolean) {
    setStartbereit(null);
    if (nichtMehrFragen) {
      const ergebnis = await einstellungenAendern({ ablenkungsHinweis: false });
      if (ergebnis.ok) setEinstellungen(einstellungenAus(ergebnis.wert));
    }
    let lernzielIds = eingabe.lernzielIds ?? [];
    if (eingabe.themaId !== null && neueLernziele.length > 0) {
      const gespeichert = await lernzieleSpeichern(eingabe.themaId, { lernziele: neueLernziele });
      if (!gespeichert.ok) {
        melden(t("neue_session.fehler"), true);
        return;
      }
      // Die Antwort steht nach Kurznummer, die eben angelegten sind also die letzten.
      lernzielIds = [...lernzielIds, ...gespeichert.wert.slice(-neueLernziele.length).map((l) => l.id)];
    }
    const ergebnis = await sessionStarten({ ...eingabe, lernzielIds });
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

  /**
   * Ticket 350: das Plus an einer Art im Reiter "Inhalte" der Seitenleiste. Es tut dasselbe wie der Knopf zum Anlegen an
   * anderer Stelle: Karten wie "Neue Karteikarte" bei "Wiederholen", Quellen wie "Dokument hochladen" der Übersicht, ohne
   * Thema. Sessions öffnen "Neue Session" wie das Plus der Kopfleiste, Skizzen und Todos ihre Seite mit offenem Formular.
   */
  function neuAnlegen(art: PlusArt) {
    setLeisteOffen(false);
    switch (art) {
      case "karten":
        setKarteOhneThema(true);
        return;
      case "diagramme":
        void diagrammAnlegen().then((e) => {
          if (e.ok) setAnsicht({ art: "diagramm", id: e.wert.id });
          else melden(t("fehler.allgemein"), true);
        });
        return;
      case "quellen":
        setHochladenOffen({ themaId: null });
        return;
      case "sessions":
        setSessionOffen(true);
        return;
      case "notizen":
        void notizNeu();
        return;
      case "skizzen":
      case "todos":
        setAnsicht({ art: "inhalte", was: art, neu: true });
        return;
    }
  }

  /** Das Thema liegt im Papierkorb, gelöscht auf seiner Seite oder in der Seitenleiste (Ticket 576). */
  function themaGeloescht(id: string, name: string) {
    setReiter((r) => r.filter((x) => x !== id));
    melden(t("thema.geloescht", { name }));
    if (ansicht.art === "thema" && ansicht.id === id) setAnsicht({ art: "heute" });
    aenderungMelden("themen");
    void neuLaden();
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
    else if (eintrag.tagebuch) setAnsicht({ art: "tagebuch", wahl: { art: eintrag.tagebuch.art, datum: eintrag.tagebuch.datum } });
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
    // Ticket 292: Ein Lernziel oder eine Karte einer Session ohne Thema öffnet die Session.
    else if ((art === "lernziele" || art === "karten") && eintrag.sessionId) setAnsicht({ art: "session", id: eintrag.sessionId });
  }

  /**
   * Ticket 101: Ein Link öffnet sein Ziel. Ein Lernziel steht auf der Seite seines Themas, eine Mitschrift im Reiter
   * "Mitschrift" ihrer Session, eine Dokumentseite oder Markierung im Viewer an dieser Seite.
   */
  function zielOeffnen(link: ZielLink, ziele: LinkZiele) {
    if (link.art === "lernziel") {
      const l = ziele.lernziele.find((x) => x.id === link.zielId);
      if (!l) return;
      // Ticket 292: Ein Lernziel einer Session ohne Thema steht in seiner Session.
      if (l.themaId === null) {
        if (l.sessionId !== null) setAnsicht({ art: "session", id: l.sessionId });
        return;
      }
      const themaId = l.themaId;
      setReiter((r) => (r.includes(themaId) ? r : [...r, themaId]));
      setAnsicht({ art: "thema", id: themaId, lernzielId: l.id });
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

  /** Tickets 385, 477 und 570: Das Glücksrad steht im Überblick in der Reihe mit Streak und XP und auf der Themenseite neben der Suche. */
  const sessionMitZiel = (themaId: string, lernzielId?: string) => {
    setSessionVorwahl({ themaId, lernzielId });
    setSessionOffen(true);
  };
  const radEintraege = () => ansicht.art === "thema" ? themaEintraegeLaden(ansicht.id, (id) => { sessionMitZiel(ansicht.id, id); }) :
    heuteEintraegeLaden(vorlagen, {
      session: (id) => {
        setAnsicht({ art: "session", id });
      },
      nacherzaehlen: (session) => {
        setAnsicht({ art: "nacherzaehlen", session, zurueck: ansicht });
      },
      durchgang: (plan) => {
        setAnsicht({ art: "durchgang", plan, zurueck: ansicht });
      },
      thema: (id) => {
        setAnsicht({ art: "thema", id });
      },
    });

  const radKnopf = einstellungen.stricken && (
    <RadKnopf
      besitz={profil?.sockenImBesitz ?? 0}
      oeffnen={() => {
        setRadOffen(true);
      }}
    />
  );
  const allesDurchsuchen = (anfrage: string) => {
    leisteSuchen(anfrage);
    setLeisteVollbild(true);
  };

  const offeneThemen = reiter.flatMap((id) =>
    uebersicht.themen.filter((th) => th.id === id),
  );

  return (
    <TermineAnbieter themen={uebersicht.themen}>
      <EinstellungenKontext.Provider value={einstellungen}>
        <EinstellungenOeffnenKontext.Provider value={einstellungenAn}>
        <EinstellungenAendernKontext.Provider value={einstellungenSpeichern}>
        <VorlagenKontext.Provider value={vorlagenKontext}>
        <LeistensucheKontext.Provider value={leisteSuchen}>
        <EvidenzZugangKontext value={evidenzZugang}>
          <VerlinktKontext value={verlinkt}>
            <MeldenAnbieter bestaetigen={melden}>
              {/* Ticket 285: das Logo am linken Rand wie im Mockup, auf breitem Bildschirm und ausserhalb der Session. */}
              {ansicht.art !== "session" && <img className="logo-rand" src="/logo.png" alt="" />}
              <header className="kopf">
                <button
                  type="button"
                  className="symbol hell"
                  onClick={() => {
                    leisteSuchen("");
                  }}
                  // Ticket 494: ab dem dritten Thema der Hinweis auf den Reiter "Ordner".
                  data-hinweis={uebersicht.themen.length >= 3 ? "ordner" : undefined}
                  data-demo="leiste"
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
                  <img className="logo" src="/logo.png" alt="" />
                  <span className="marke-name">{t("app.name")}</span>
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
                        <Icon name={THEMA_SYMBOL} groesse={15} />
                        <span>{th.name}</span>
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
                  data-tour="neu"
                  aria-haspopup="menu"
                  aria-expanded={neuesMenue !== null}
                >
                  <Icon name="add" groesse={20} />
                </button>
                <span className="luecke" />
                <Hintergrundarbeit
                  themen={uebersicht.themen}
                  lernzieleOeffnen={(themaId) => {
                    if (themaId === null) {
                      setSessionVorwahl({ themaId: null });
                      setSessionOffen(true);
                      return;
                    }
                    setErgaenzenIn(themaId);
                    oeffnen(themaId);
                  }}
                  themaOeffnen={oeffnen}
                  sessionOeffnen={(id) => {
                    setAnsicht({ art: "session", id });
                  }}
                  evidenzOeffnen={({ themaId, sessionId }) => {
                    if (sessionId !== undefined) setAnsicht({ art: "session", id: sessionId, evidenzNr: ++evidenzNr.current });
                    else setHochladenOffen({ themaId });
                  }}
                />
                <Pomodoro
                  lernt={(ansicht.art === "session" && !sessionRuht) || kartenLaufen}
                  sessionId={ansicht.art === "session" ? ansicht.id : null}
                  einstellungen={einstellungen}
                  aendern={einstellungenSpeichern}
                  melden={melden}
                  pause={setPomodoroPause}
                  abbrueche={abbrueche}
                  session={ansicht.art === "session" ? sessionsteuerung : kartensteuerung}
                  zurSessionBeiNull={gemerkt.nachNeustart}
                  zurSession={
                    lernort === null && (gemerkt.karten !== null || gemerkt.session !== null) ? () => void weiterlernen() : null
                  }
                />
                {/* Ticket 311, entschieden am 21.12.2026 vom Gründer: Kein Knopf "Auswahl" mehr in der Kopfleiste. Zum
                    Wiederholen führen die Übersicht und ihre grosse Ansicht (Ticket 498). */}
                <button
                  type="button"
                  className="symbol hell"
                  onClick={() => {
                    leisteSuchen("");
                    setLeisteVollbild(true);
                  }}
                  title={t("kopf.suche_titel")}
                  aria-label={t("kopf.suche")}
                >
                  <Icon name="search" groesse={20} />
                </button>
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
              </header>

              {ansicht.art === "inhalte" ? (
                <Inhaltsseite
                  key={`${ansicht.was}-${ansicht.anfrage ?? ""}-${ansicht.neu ? "neu" : ""}`}
                  art={ansicht.was}
                  anfrage={ansicht.anfrage ?? ""}
                  neu={ansicht.neu ?? false}
                  anlegen={neuAnlegen}
                  geloescht={() => {
                    melden(t("loeschen.geloescht"));
                    void neuLaden();
                  }}
                  oeffnen={(eintrag) => {
                    eintragOeffnen(ansicht.was, eintrag);
                  }}
                  abfragen={(karte) => {
                    setAnsicht({
                      art: "durchgang",
                      plan: { wahl: null, karten: [karte] },
                      zurueck: ansicht,
                    });
                  }}
                  zurAuswahl={() => {
                    setAnsicht({ art: "liste" });
                  }}
                  diagrammOeffnen={(id) => {
                    setAnsicht({ art: "diagramm", id });
                  }}
                />
              ) : ansicht.art === "tagebuch" ? (
                <TagebuchSeite
                  key={`${ansicht.wahl.art}-${ansicht.wahl.datum}`}
                  {...ansicht.wahl}
                  geloescht={() => {
                    melden(t("loeschen.geloescht"));
                    setAnsicht({ art: "inhalte", was: "tagebuch" });
                  }}
                />
              ) : ansicht.art === "planung" ? (
                <Planungsseite
                  themen={uebersicht.themen}
                  zeitfaktor={einstellungen.zeitfaktor}
                  neuesThema={(angelegt) => {
                    themaFuerSession.current = angelegt;
                    setNeuOffen(true);
                  }}
                  themaOeffnen={oeffnen}
                  dokumentOeffnen={(dokument) => {
                    setAnsicht({ art: "dokument", dokument });
                  }}
                  verlassen={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  melden={melden}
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
                  {...(ansicht.evidenzNr === undefined ? {} : { evidenzNr: ansicht.evidenzNr })}
                  themen={uebersicht.themen}
                  neuesThema={(angelegt) => {
                    themaFuerSession.current = angelegt;
                    setNeuOffen(true);
                  }}
                  zugeordnet={() => void neuLaden()}
                  melden={melden}
                  countdown={
                    einstellungen.countdown
                      ? einstellungen.countdownSekunden
                      : null
                  }
                  ruht={setSessionRuht}
                  abgebrochen={abbrechen}
                  pomodoroPause={pomodoroPause}
                  steuern={setSessionsteuerung}
                  pausiert={(themaId) => {
                    setAnsicht(themaId ? { art: "thema", id: themaId } : { art: "heute" });
                  }}
                  einstellungenOeffnen={() => {
                    setEinstellungenOffen(true);
                  }}
                  zurUebersicht={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  geloescht={(name) => {
                    letzter.sessionVergessen(ansicht.id);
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
              ) : ansicht.art === "liste" ? (
                <GrosseListe
                  themen={uebersicht.themen}
                  reiter={listenreiter}
                  setReiter={setListenreiter}
                  verkleinern={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  neueKarte={() => {
                    setKarteOhneThema(true);
                  }}
                  neueSession={() => {
                    setSessionOffen(true);
                  }}
                  sessionOeffnen={(id) => {
                    setAnsicht({ art: "session", id });
                  }}
                  starten={(plan) => {
                    setAnsicht({ art: "durchgang", plan, zurueck: nachDurchgang(plan, ansicht) });
                  }}
                  nacherzaehlen={(session) => {
                    setAnsicht({ art: "nacherzaehlen", session, zurueck: ansicht });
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
                      plan: { wahl: null, karten: [karte] },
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
                  merken={letzter.kartenMerken}
                  beenden={() => {
                    letzter.kartenMerken(null);
                    setAnsicht(ansicht.zurueck);
                  }}
                  melden={melden}
                />
              ) : ansicht.art === "streak" ? (
                <Profilseite
                  profil={profil}
                  ladenOeffnen={() => {
                    setLadenOffen(true);
                  }}
                  geaendert={() => void profilNeuLaden()}
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  melden={melden}
                  schachOeffnen={() => {
                    setAnsicht({ art: "schach" });
                  }}
                />
              ) : ansicht.art === "schach" ? (
                <Suspense fallback={<main className="streak-seite" />}>
                  <Schachseite
                    themen={uebersicht.themen}
                    zurueck={() => {
                      setAnsicht({ art: "streak" });
                    }}
                    melden={melden}
                  />
                </Suspense>
              ) : ansicht.art === "gemeinsam" ? (
                <Gemeinsam
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  melden={melden}
                  themenGeaendert={() => void neuLaden()}
                  eLearningErstellen={() => {
                    setAnsicht({ art: "e_learning_neu" });
                  }}
                  eLearningAendern={(id) => {
                    setAnsicht({ art: "e_learning_neu", id });
                  }}
                  eLearningGeoeffnet={(id) => {
                    void neuLaden();
                    oeffnen(id);
                  }}
                />
              ) : ansicht.art === "e_learning_neu" ? (
                <ELearningErstellen
                  zurueck={() => {
                    setAnsicht({ art: "gemeinsam" });
                  }}
                  melden={melden}
                  ausDerSuche={eLearningMaterialSuchen}
                  geoeffnet={(id) => {
                    void neuLaden();
                    oeffnen(id);
                  }}
                  {...(ansicht.id === undefined ? {} : { aendern: ansicht.id })}
                />
              ) : ansicht.art === "heute" ? (
                <main className="start">
                  {/* Ticket 456: zuoberst die Suche, so breit wie der Startkasten darunter, rechts daneben Streak, XP und die Symbole. */}
                  {/* Die Begrüssung entfällt sichtbar wie im Mockup, Vorleseprogramme lesen sie als Überschrift der Seite. */}
                  <h1 className="nur-vorlesen">{t("start.hallo")}</h1>
                  {/* Ticket 661: nur am Sonntag und nur, wenn nicht gelernte Planzeit offen ist. Über der Suche, im Raster darunter risse der Kasten eine Lücke. */}
                  {profil?.nachholen && (
                    <div className="planung-nachholen">
                      <span>{t("planung.nachholen_uebersicht")}</span>
                      <button
                        type="button"
                        className="haupt"
                        onClick={() => {
                          setAnsicht({ art: "planung" });
                        }}
                      >
                        {t("planung.nachholen_knopf")}
                      </button>
                    </div>
                  )}
                  <div className="start-spalten">
                    <Lernsuche
                      nachBedeutung={nachBedeutung}
                      mitTurny={mitTurny}
                      neuesThema={() => {
                        setNeuOffen(true);
                      }}
                      oeffnen={(treffer) => void trefferOeffnen(treffer, { art: "heute" })}
                      inAllemSuchen={allesDurchsuchen}
                    />
                    <div className="start-kopfzeile">
                      <StreakKnopf
                        profil={profil}
                        oeffnen={() => {
                          setAnsicht({ art: "streak" });
                        }}
                      />
                      {/* Ticket 385: das Glücksrad in der Reihe mit Streak und XP, nur solange Turny strickt. */}
                      {radKnopf}
                      <span className="luecke" />
                      {/* Ticket 385: rechts als Gruppe, so rutschen beide auf dem Handy gemeinsam in die nächste Zeile. */}
                      <span className="start-kopf-rechts">
                        <Erstellen
                          notizNeu={() => void notizNeu()}
                          diagrammOeffnen={(id) => {
                            setAnsicht({ art: "diagramm", id });
                          }}
                          melden={melden}
                          hochgeladen={() => void neuLaden()}
                        />
                        <button
                          type="button"
                          className="gemeinsam-knopf"
                          onClick={() => {
                            setAnsicht({ art: "gemeinsam" });
                          }}
                          title={t("gemeinsam.oeffnen")}
                          aria-label={t("gemeinsam.oeffnen")}
                        >
                          <Icon name="groups-fill" groesse={26} />
                        </button>
                      </span>
                    </div>
                    <Uebersichtskaesten
                      kaestenWahl={
                        <KaestenWahl
                          ausgeblendet={einstellungen.uebersichtAusgeblendet}
                          aendern={(ausgeblendet) => {
                            einstellungenSpeichern({ uebersichtAusgeblendet: ausgeblendet });
                          }}
                        />
                      }
                      sichtbar={sichtbar}
                      themen={uebersicht.themen}
                      ordner={uebersicht.ordner}
                      melden={melden}
                      sessionOeffnen={(id) => {
                        setAnsicht({ art: "session", id });
                      }}
                      themaOeffnen={(id) => {
                        setAnsicht({ art: "thema", id });
                      }}
                      neueSession={(themaId) => {
                        if (themaId) setSessionVorwahl({ themaId });
                        setSessionOffen(true);
                      }}
                      neuesThema={() => {
                        setNeuOffen(true);
                      }}
                      neueKarte={() => {
                        setKarteOhneThema(true);
                      }}
                      reiter={listenreiter}
                      setReiter={setListenreiter}
                      vergroessern={() => {
                        setAnsicht({ art: "liste" });
                      }}
                      starten={(plan) => {
                        setAnsicht({ art: "durchgang", plan, zurueck: nachDurchgang(plan, { art: "heute" }) });
                      }}
                      nacherzaehlen={(session) => {
                        setAnsicht({ art: "nacherzaehlen", session, zurueck: { art: "heute" } });
                      }}
                    />
                    <Spaltengriff />
                    <Randgriff ort="uebersicht" />
                  </div>
                </main>
              ) : (
                <Themenseite
                  key={ansicht.id}
                  id={ansicht.id}
                  ergaenzen={ergaenzenIn === ansicht.id}
                  ergaenzenGeoeffnet={ergaenzenGeoeffnet}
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
                  neueSession={(lernzielId) => {
                    sessionMitZiel(ansicht.id, lernzielId);
                  }}
                  themen={uebersicht.themen}
                  starten={(plan) => {
                    setAnsicht({ art: "durchgang", plan, zurueck: nachDurchgang(plan, { art: "thema", id: ansicht.id }) });
                  }}
                  reiter={listenreiter}
                  setReiter={setListenreiter}
                  suche={
                    <Lernsuche
                      nachBedeutung={nachBedeutung}
                      mitTurny={mitTurny}
                      themaId={ansicht.id}
                      oeffnen={(treffer) => void trefferOeffnen(treffer, { art: "thema", id: ansicht.id })}
                      inAllemSuchen={allesDurchsuchen}
                    />
                  }
                  rad={radKnopf}
                  hintergrund={hintergrund}
                  hintergrundSpeichern={hintergrundSpeichern}
                  zurueck={() => {
                    setAnsicht({ art: "heute" });
                  }}
                  geloescht={(name) => {
                    themaGeloescht(ansicht.id, name);
                  }}
                  umbenannt={() => void neuLaden()}
                  melden={melden}
                />
              )}

              {leisteOffen && (
                <Seitenleiste
                  anfrage={leisteAnfrage}
                  vollbild={leisteVollbild}
                  zurSession={leisteZurSession}
                  zumELearning={leisteZumELearning}
                  uebersicht={uebersicht}
                  sessionGeloescht={(id, name) => {
                    letzter.sessionVergessen(id);
                    melden(t("session.geloescht", { name }));
                    // Die offene Session gibt es nicht mehr, jede andere Ansicht bleibt und liest neu.
                    if (offeneSession === id) setAnsicht({ art: "heute" });
                    aenderungMelden("sessions");
                    void neuLaden();
                  }}
                  themaGeloescht={themaGeloescht}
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
                  neuAnlegen={neuAnlegen}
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
                  neuesThema={(ordnerId) => {
                    setLeisteOffen(false);
                    setNeuesThemaOrdner(ordnerId);
                    setNeuOffen(true);
                  }}
                  neueSession={(themaId) => {
                    setLeisteOffen(false);
                    setSessionVorwahl({ themaId });
                    setSessionOffen(true);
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
                      <Icon name={SESSION_SYMBOL} groesse={19} className="menue-symbol" />
                      {t("kopf.neu.session")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      data-tour="neu-thema"
                      onClick={() => {
                        setNeuesMenue(null);
                        setNeuOffen(true);
                      }}
                    >
                      <Icon name={THEMA_SYMBOL} groesse={19} className="menue-symbol leise-symbol" />
                      {t("kopf.neu.thema")}
                    </button>
                  </div>
                </>
              )}
              {radOffen && (ansicht.art === "heute" || ansicht.art === "thema") && (
                <Gluecksrad
                  ansicht={ansicht.art}
                  besitz={profil?.sockenImBesitz ?? 0}
                  besitzGeaendert={(n) => {
                    setProfil((p) => (p ? { ...p, sockenImBesitz: n } : p));
                  }}
                  schliessen={() => {
                    setRadOffen(false);
                  }}
                  laden={radEintraege}
                />
              )}
              {ladenOffen && profil && (
                <Laden
                  theme={theme}
                  themes={profil.themes}
                  sockenImBesitz={profil.sockenImBesitz}
                  geaendert={(stand) => {
                    setTheme(stand.theme);
                    setProfil((p) => (p ? { ...p, themes: stand.themes, sockenImBesitz: stand.sockenImBesitz } : p));
                  }}
                  schliessen={() => {
                    setLadenOffen(false);
                  }}
                  melden={melden}
                />
              )}
              {sessionOffen && (
                <NeueSession
                  themen={uebersicht.themen}
                  themaId={sessionVorwahl ? sessionVorwahl.themaId : ansicht.art === "thema" ? ansicht.id : null}
                  lernzielId={sessionVorwahl?.lernzielId}
                  neuesThema={() => {
                    setSessionOffen(false);
                    setNeuOffen(true);
                  }}
                  schliessen={() => {
                    setSessionOffen(false);
                  }}
                  melden={melden}
                  fertig={(eingabe, neueLernziele) => {
                    // Wie im Mockup schliesst der Dialog zuerst. × im Ablenkungs-Hinweis bricht dann ganz ab.
                    setSessionOffen(false);
                    if (einstellungen.ablenkungsHinweis)
                      setStartbereit({ eingabe, neueLernziele });
                    else void starten({ eingabe, neueLernziele }, false);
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
                  ordnerId={neuesThemaOrdner}
                  ordnerAngelegt={() => void neuLaden()}
                  hintergrund={hintergrund}
                  hintergrundSpeichern={hintergrundSpeichern}
                  schliessen={() => {
                    setNeuOffen(false);
                  }}
                  angelegt={(thema, hinweis) => {
                    setNeuOffen(false);
                    const fuerSession = themaFuerSession.current;
                    if (fuerSession) fuerSession(thema);
                    void neuLaden().then(() => {
                      if (!fuerSession) oeffnen(thema.id);
                    });
                    melden(hinweis ?? t("neues_thema.angelegt"));
                  }}
                />
              )}
              {kalenderOffen && (
                <Kalender
                  planen={() => {
                    setKalenderOffen(false);
                    setAnsicht({ art: "planung" });
                  }}
                  themen={uebersicht.themen}
                  ordner={uebersicht.ordner}
                  themaId={ansicht.art === "thema" ? ansicht.id : null}
                  melden={melden}
                  schliessen={() => {
                    setKalenderOffen(false);
                  }}
                />
              )}
              {hochladenOffen && (
                <HochladenDialog
                  themaId={hochladenOffen.themaId}
                  ordnerstruktur={hochladenOffen.themaId === null}
                  schliessen={() => {
                    setHochladenOffen(null);
                  }}
                  fertig={(ergebnisse) => {
                    const meldung = hochladenMeldungen(ergebnisse, t);
                    melden(meldung.text, meldung.stoerung);
                    if (hochgeladen(ergebnisse).length === 0) return;
                    aenderungMelden("quellen");
                    void neuLaden();
                  }}
                />
              )}
              {karteOhneThema && (
                <KartenErstellenOhneThema
                  schliessen={() => {
                    setKarteOhneThema(false);
                  }}
                  erstellt={(neu) => {
                    setKarteOhneThema(false);
                    aenderungMelden("karten");
                    melden(t("karten.erstellt", { anzahl: String(neu.length) }));
                  }}
                />
              )}
              {/* Ticket 315: Hinweise beim ersten Anblick einer Stelle, statt der Tour aus Ticket 226. */}
              <Hinweise zurUebersicht={ansicht.art === "session" ? undefined : () => { setAnsicht({ art: "heute" }); }} />
              {/* Ticket 493: die Demo des Hauptablaufs, aus der Begrüssung oder der Hilfe gestartet. */}
              <Demo
                uebersichtOeffnen={() => {
                  setEinstellungenOffen(false);
                  setLeisteOffen(false);
                  setAnsicht({ art: "heute" });
                }}
              />
              {einstellungenOffen && (
                <Einstellungsfenster
                  {...(einstellungenZiel ? { ziel: einstellungenZiel } : {})}
                  ladenOeffnen={() => {
                    setEinstellungenOffen(false);
                    setLadenOffen(true);
                  }}
                  profil={profil}
                  profilNeuLaden={profilNeuLaden}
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
              <div className="fragen-unten">
                <Sicherungshinweis verborgen={einstellungenOffen} oeffnen={() => { einstellungenAn({ bereich: "daten" }); }} />
                <Aktualisierungsfrage verborgen={einstellungenOffen} />
              </div>
              {meldung && !meldung.stoerung && !meldung.zurueck && (
                <div className="meldung" role="status">
                  {meldung.text}
                </div>
              )}
              {meldung && (meldung.stoerung || meldung.zurueck) && (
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
                  {meldung.text}{" "}
                  {meldung.zurueck ? (
                    <button
                      type="button"
                      className="link fehler-melden"
                      onClick={() => {
                        setMeldung(null);
                        meldung.zurueck?.();
                      }}
                    >
                      {t("leiste.abgelegt.zurueck")}
                    </button>
                  ) : (
                    <MeldenKnopf fehlertext={meldung.text} />
                  )}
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
        </EvidenzZugangKontext>
        </LeistensucheKontext.Provider>
        </VorlagenKontext.Provider>
        </EinstellungenAendernKontext.Provider>
        </EinstellungenOeffnenKontext.Provider>
      </EinstellungenKontext.Provider>
    </TermineAnbieter>
  );
}
