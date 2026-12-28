import { useViewer, Viewer, type ViewerEintrag } from "./Viewer";
import { Quellenknopf, type MaterialtreueStand } from "./Quellenliste";
import { Fuellstand } from "./Kontextschalter";
import { anhaengen, Mikrofon } from "./Mikrofon";
import { useMelden, Fehlermeldung } from "./Meldefenster";
import { Fragment, useCallback, useEffect, useRef, useState, type ClipboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { antwortZerlegen, aussagen, belegteAbschnitte, type Abschnitt, type Beleg, type Widerspruch } from "../shared/antwort";
import type { Zeichenbereich } from "../shared/seitentext";
import {
  arbeitsschrittAnhaengen,
  type Arbeitsschritt,
  grobgruppeSchema,
  type BelegAusschnitt,
  type BelegDokument,
  type DiagrammEingabe,
  type DiagrammWahl,
  type Bewertungskarte,
  type Fundstellenpruefung,
  type Abschluss,
  type Gespraech,
  type Grobfrage,
  type Grobgruppe,
  type HinweisKategorie,
  type Mitschrift,
  type MitschriftAendern,
  type MitschriftOrdnen,
  type MitschriftWeg,
  type NeuGeordnet,
  type Neben,
  type SessionNachricht,
  type Sicherheit,
  type SkizzeKurz,
  type TurnyEreignis,
  type UeberspringGrund,
  type Urteil,
  optionBuchstabe,
  ueberspringGrundSchema,
  type Kontext,
  type Zitat,
  ZITATE_HOECHSTENS,
} from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { kuerzelGrund } from "../shared/hervorheben";
import { diagrammBitte } from "../shared/diagrammbitte";
import {
  belegAusschnittLaden,
  diagrammAnfordern,
  frageUeberspringen,
  gespraechLaden,
  alsNaechstesLernen,
  zusammenhangStellen,
  grobfrageVerwerfen,
  grobfrageZurueck,
  gruppeWaehlen,
  nachfrageStellen,
  kontextAendern,
  kontextLaden,
  loesungFalschMelden,
  mitschriftAendern,
  mitschriftEintragen,
  mitschriftLaden,
  mitschriftZurueck,
  mitschriftNeuOrdnen,
  schrittAntworten,
  skizzeBildAdresse,
  skizzeUnterSkizzenSpeichern,
  antwortAlsNotizSpeichern,
  antwortDiagrammeSpeichern,
  antwortDiagrammeZuruecknehmen,
  antwortNotizZuruecknehmen,
  skizzeUnterSkizzenZuruecknehmen,
  planaenderungZuruecknehmen,
  sessionSkizzenLaden,
  skizzeLaden,
  sessionAbschliessen,
} from "./api";
import {
  Abschlusszug,
  Nacherzaehlungszeile,
  Rueckmeldungskarte,
} from "./Abschluss";
import { useSprache, useT } from "./sprache";
import { Skizzeneditor, type Vorlage } from "./Skizzeneditor";
import { Zwischenfragekarte, type Zwischenfragestand } from "./Zwischenfrage";
import { useSpeicherUmschalter, ZuruecknehmenFrage } from "./Speicherumschalter";
import { Lesezeichen } from "./Lesezeichen";
import { AnsEndeKnopf, useAmEndeBleiben } from "./amEnde";
import { Arbeitsschritte } from "./Arbeitsschritte";
import { useEinstellungen } from "./Einstellungen";
import { useNachfrageBeiStille } from "./stille";
import { MitschriftWege } from "./MitschriftWege";
import { AnstreichKontext, Anstreichleiste, Zitate, Zitatkarten, type Anstreichaktionen, type Herkunft, type Zitatziel } from "./Anstreichen";
import { FotoVomHandy } from "./FotoVomHandy";
import { alsAnhang, anhangText, bilderAnhaengen, bildEinfuegen, Bildkarte, bilderSpeichern, bildstandNachModell, nurEingefuegtMitText, ohneGesendete, OHNE_BILDER, type Anhang, type Bildstand } from "./Bildanhang";
import { machartLesen } from "./machart";
import { MODELL_GEWECHSELT } from "./Modellzugang";
import { Breitengriff } from "./Breitengriff";
import { Randleiste } from "./Randleiste";
import { Sicherheitsregler, sicherheitAus } from "./Sicherheitsregler";
import { Fachzeichenbild } from "./Fachzeichen";
import { Diagramm, Nebenfrageform, NochmalZeichnen, TurnyFragenPfeil, Visualisierungsauswahl, Zeichnetkarte, type NebenfrageLaufend, type TurnyFragenWeg } from "./TurnyFragen";
import { Nebenfenster, Nebenfrageblock, Nebenmarke, Nebenzeile, Zwischenfragerueckblick, type Nebenart, type Nebengroesse } from "./Nebenfenster";
import { FeiernWahl, GuttunWahl, MerkenAngebot } from "./Guttun";
import { Icon, type IconName } from "./Icon";
import { EvidenzKontext, useEvidenzOeffnen, type EvidenzVorgabe } from "./ExterneEvidenz";
import { useLeistensuche } from "./Leistensuche";
import type { Abrufantwort } from "./Planabruf";
import { Nebenkarte } from "./Nebenkarte";
import { Nebenblock, Planaenderungszeile } from "./Nebenblock";
import { useEscape, useSchliessenDaneben } from "./escape";


/** Die letzte Eingabe der Person im Lerngespräch, also ohne den Nebenkontext. Die Eingabe hinter einer Grobfrage zählt dazu. */
function letzteEigene(g: Gespraech): SessionNachricht | undefined {
  return g.nachrichten.filter((n) => n.rolle === "person" && (!n.neben || g.grobfragen.some((f) => f.nachrichtId === n.id))).at(-1);
}

/** Ticket 222: Die Grobfrage wartet, solange die Person nichts gewählt hat und im Lerngespräch nichts Neueres schrieb. */
function grobfrageWartet(g: Gespraech): Grobfrage | undefined {
  const letzte = letzteEigene(g)?.id;
  return g.grobfragen.find((f) => f.gewaehlt === null && f.feinfrage === null && !f.laeuft && f.nachrichtId === letzte);
}

/**
 * Ticket 321: die Nachricht, an der eine Nebenfrage entsteht: Turnys letzte sichtbare Nachricht im
 * Lerngespräch, ohne sie die letzte Nachricht dort. Turnys Frage selbst steht in "Frage", nicht im Verlauf.
 */
function ankerNachricht(g: Gespraech): SessionNachricht | undefined {
  const haupt = g.nachrichten.filter((n) => !n.neben && !n.uebersprungen);
  return haupt.filter((n) => n.rolle === "turny" && sichtbarerTeil(n.text)).at(-1) ?? haupt.at(-1);
}

/**
 * Tickets 222 und 554: was neben dem Lerngespräch auf die Person wartet, als Schlüssel, oder null: Plan und Abweichung im
 * Block im Verlauf, Rückfrage und Zwischenfrage im Nebenfenster. Solange etwas wartet, ist die Eingabe in "Frage"
 * gesperrt, Rückfrage und Zwischenfrage nur bei offenem Fenster (Ticket 475). Ändert sich der Schlüssel, öffnet sich das
 * Fenster von selbst. Die Zwischenfrage ist ein Angebot (03-lernablauf.md) und zählt darum nur, wenn die Person sie behalten hat.
 */
function wartetNebenbei(g: Gespraech | null, planmodus: boolean, zwischenfrage: boolean): string | null {
  if (!g || g.abschluss) return null;
  if (planmodus) return "plan";
  if (g.grobfragen.some((f) => f.laeuft)) return "abweichung";
  const fein = g.grobfragen.find((f) => f.feinfrage !== null);
  if (fein) return `fein-${fein.nachrichtId}`;
  const grob = grobfrageWartet(g);
  if (grob) return `grob-${grob.nachrichtId}`;
  // Turnys Rückfrage zur Nebenfrage. Eine liegengebliebene aus der Zeit vor dem Nebenfenster sperrt nichts.
  const neben = (g.nebenfragen ?? []).at(-1);
  if (neben && neben.rueckfrage !== null && neben.gedanke === null && (neben.zeitpunkt ?? "") > (letzteEigene(g)?.zeitpunkt ?? "")) {
    return `neben-${neben.id}`;
  }
  return zwischenfrage ? "zwischen" : null;
}

/**
 * Ein geöffneter Beleg: das Dokument und die Stelle darin. `bereich`: die belegte Stelle als Zeichenbereich im
 * Seitentext, im PDF gelb markiert (Ticket 130). Fehlt, solange der Ausschnitt nicht geladen ist.
 */
/**
 * Das Gespräch im laufenden Schritt, Ticket 13. Aufbau wie die Session im Mockup: links das Gespräch, Turnys Aussagen
 * mit einem Beleg als Knopf dahinter. Rechts der Bereich mit den Reitern "Frage" mit Turnys offener Frage und
 * "Viewer", wo ein Klick auf einen Beleg das Dokument an der Stelle öffnet (Ticket 217). Ticket 17: Hinweise stehen als eigene Karte
 * im Gespräch. Zu einer Frage mit Bewertungspunkten fordert die Person im Antwortbereich einen Hinweis einer Kategorie an.
 */
/** `schritt`: der Name des laufenden Schritts, für "Worüber?" unter "Visualisieren als …". */
/**
 * `countdown`: Sekunden pro Lernzielfrage, wenn die Person den Countdown eingeschaltet hat (Ticket 37).
 * Ticket 27: `abschliessen` zählt hoch, sobald die Person "Abschliessen" bestätigt. Dann schliesst das Gespräch die Session
 * ab und zeigt eine Abschlussfrage, falls Turny sie stellt. `schritte`: die Namen der Schritte für die Nacherzählung.
 * `abschlussMelden` bekommt nach jedem Laden, wo der Abschluss steht.
 */
export function Schrittgespraech(props: {
  sessionId: string;
  /**
   * Ticket 356: die Antwort, die die Person während der Planerstellung vorgemerkt hat. Dann steht die Frage zum
   * Zusammenhang mit festem Wortlaut, und die Antwort geht als Antwort darauf ab. `vorgemerktGesendet` meldet, dass sie
   * unterwegs ist.
   */
  vorgemerkt?: Abrufantwort;
  vorgemerktGesendet?: () => void;
  /** Ticket 243: steht über dem Gespräch, etwa der Kopf des Schritts. */
  kopf?: ReactNode;
  /** Ticket 550: der Inhalt des Reiters "Plan" rechts neben "Viewer". */
  plan: ReactNode;
  /** Ticket 253: öffnet "Session anpassen". Fehlt es, gibt es den Knopf nicht. */
  anpassen?: () => void;
  /** Ticket 256: die Materialtreue für die Liste am Knopf "Quellen". null: Die Session kann sie nicht ändern. */
  materialtreue?: MaterialtreueStand | null;
  schritt?: string | null;
  countdown?: number | null;
  abschliessen?: number;
  schritte?: string[];
  abschlussMelden?: (abschluss: Abschluss | null) => void;
  zurUebersicht?: () => void;
  /** Ticket 104: Die Ansicht springt beim ersten Laden zu dieser Nachricht statt ans Ende, etwa aus einer Notiz. */
  nachrichtId?: string;
  /** Ticket 152, 217: Der Viewer zeigt die Mitschrift, wie "Öffnen" einer Mitschrift unter Inhalte im Mockup. */
  mitschriftZeigen?: boolean;
  /**
   * Ticket 83: Die Person bespricht den Plan mit Turny. Das Feld für ihren Wunsch steht im grauen
   * Block im Verlauf (Ticket 554), und nach jeder Antwort von Turny kommt der Plan über `planGeaendert` neu.
   */
  planmodus?: boolean;
  /** Ticket 180: Plan und Lernziele der Session sind aus, die Person lernt frei. */
  frei?: boolean;
  planGeaendert?: () => Promise<void>;
  /**
   * Ticket 593: das Lernziel, zu dem die Person im Plan springt. Turny beginnt dort sofort, schreibt er gerade, nach dieser
   * Antwort. `sprungBegonnen` meldet, dass der Sprung läuft, `schonAnDerReihe`, dass es nichts zu wechseln gab.
   */
  sprung?: string | null;
  sprungBegonnen?: () => void;
  schonAnDerReihe?: () => void;
  /** Ticket 110: "Plan anpassen" unter Turnys Vorschlag nach einer Abweichung schaltet den Planmodus an. */
  planAnpassen?: () => void;
  /** Ticket 346: "Weiter lernen" im Block zum Plan beendet den Planmodus. */
  planBeenden?: () => void;
  /** Ticket 110: der Link zu den Einstellungen, wo die Person Countdown und XP ausschaltet. */
  einstellungenOeffnen?: () => void;
  /**
   * Ticket 172: Nachfrage bei Stille. `ruht`: Die Session ist unterbrochen oder fertig. `pomodoroPause`: Der Pomodoro
   * steht in der Pause. Dann fragt Turny nicht nach, und nichts pausiert. `stillePause` pausiert die Session wie
   * "Unterbrechen". Ohne `stillePause` gibt es keine Nachfrage.
   */
  ruht?: boolean;
  pomodoroPause?: boolean;
  stillePause?: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const [gespraech, setGespraech] = useState<Gespraech | null>(null);
  /**
   * Was gerade läuft: die eigene Antwort, null bei Turnys Nachfrage bei Stille, Turnys Text bis hierher und seine
   * Arbeitsschritte bis hierher (Ticket 77).
   */
  const [laufend, setLaufend] = useState<{
    eigene: SessionNachricht | null;
    turny: string;
    schritte: Arbeitsschritt[];
    /** Ticket 554: Turny antwortet im Block im Verlauf, zum Plan oder nach einer Abweichung. */
    neben: boolean;
    /** Ticket 602: Turny zeichnet ein Diagramm. */
    zeichnet?: boolean;
  } | null>(null);
  /** Ticket 222: das Nebenfenster, das Eingabefeld neben dem Lerngespräch (dort oder im Block), die laufende Nebenfrage und der Stand der Zwischenfrage. */
  const [neben, setNeben] = useState<Nebengroesse>("zu");
  const [nebenEingabe, setNebenEingabe] = useState("");
  const [nebenLaufend, setNebenLaufend] = useState<NebenfrageLaufend | null>(null);
  /** Ticket 379: Was gerade läuft, lässt sich abbrechen: der Hauptchat samt den Blöcken darin, die Nebenfrage. */
  const hauptAbbruch = useRef<AbortController | null>(null);
  const nebenAbbruch = useRef<AbortController | null>(null);
  const [zwischen, setZwischen] = useState<Zwischenfragestand>({ da: false, wartet: false, versuchId: null });
  const nebenVerlauf = useAmEndeBleiben();
  /**
   * Ticket 321: die Karte unter der Nachricht für die Nebenfrage. `anker`: die Nachricht, an der die Frage entstand.
   * `marke`: die grün umrandete Nachricht. Sie bleibt nach dem Schliessen der Karte, bis die Person im Lerngespräch
   * weiterschreibt, damit sie weiss, wo sie weiterliest.
   */
  const [karte, setKarte] = useState<{ anker: string | null } | null>(null);
  const [marke, setMarke] = useState<string | null>(null);
  const [markeElement, setMarkeElement] = useState<HTMLDivElement | null>(null);
  /** Ticket 201: öffnet "Neu ordnen" in der Mitschrift, solange sie offen steht. */
  const ordnenOeffnen = useRef<(() => void) | null>(null);
  /** Ticket 321: Die Person hat die Karte rechts angedockt. Solange das Nebenfenster offen ist, öffnet sich keine Karte. */
  const angedockt = useRef(false);
  const rechtsAngedockt = angedockt.current && neben !== "zu";
  /** Ticket 554: welche Blöcke die Person selbst auf- oder zugeklappt hat, je erste Nachricht. Sonst steht nur der jüngste offen. */
  const [geklappt, setGeklappt] = useState<Record<string, boolean>>({});
  /** Ticket 475: Die Person hat Karte oder Nebenfenster geschlossen. Turnys Rückfrage öffnet sie dann nicht wieder. */
  const nebenGeschlossen = useRef(false);
  const karteSchliessen = useCallback(() => {
    setKarte(null);
    nebenGeschlossen.current = true;
  }, []);
  /**
   * Ticket 379: Escape bricht ab, was Turny gerade schreibt. In der Karte bricht es zuerst deren Antwort ab und erst ein
   * zweites Escape schliesst sie (`true`: Escape ist verbraucht). Ohne Karte bricht es den Hauptchat ab.
   */
  const karteEscape = useCallback(() => {
    if (!nebenAbbruch.current || nebenAbbruch.current.signal.aborted) return false;
    nebenAbbruch.current.abort();
    return true;
  }, []);
  useEscape(
    true,
    () => {
      const ziel = hauptAbbruch.current ?? nebenAbbruch.current;
      if (!ziel || ziel.signal.aborted) return false;
      ziel.abort();
      return true;
    },
    true,
  );
  const [ueberspringen, setUeberspringen] = useState(false);
  /**
   * Ticket 23: die gewählte Option einer Multiple-Choice-Frage ab 0. Ticket 122: ob beim Absenden mit Option der
   * Denkweg fehlte, für den Hinweis statt Antwort.
   */
  const [option, setOption] = useState<number | null>(null);
  const [denkwegFehlt, setDenkwegFehlt] = useState(false);
  const [eingabe, setEingabe] = useState("");
  const [stufe, setStufe] = useState<number | null>(null);
  const [stufeFehlt, setStufeFehlt] = useState(false);
  const [reiter, setReiter] = useState<keyof typeof REITER_NAME>(props.mitschriftZeigen ? "viewer" : "antwort");
  // Ticket 550: Beginnt der Planmodus, zeigt der Reiter den Plan. Danach steht wieder da, was vorher offen war.
  const planmodus = props.planmodus ?? false;
  const vorPlanmodus = useRef<{ planmodus: boolean; reiter: keyof typeof REITER_NAME }>({ planmodus, reiter });
  useEffect(() => {
    const vorher = vorPlanmodus.current;
    if (planmodus === vorher.planmodus) {
      if (!planmodus) vorher.reiter = reiter;
      return;
    }
    vorher.planmodus = planmodus;
    setReiter((r) => (planmodus ? "plan" : r === "plan" ? vorher.reiter : r));
  }, [planmodus, reiter]);
  /** Ticket 28: die Mitschrift der Session und die Antworten von Turny, die gerade hineingehen. */
  const [mitschrift, setMitschrift] = useState<Mitschrift | null>(null);
  const [eintragend, setEintragend] = useState<string[]>([]);
  /** Ticket 217: was im Viewer offen ist. Ticket 174: was Turny liest, mit Füllstand. */
  const viewer = useViewer(props.mitschriftZeigen ? { art: "mitschrift" } : null);
  /** Ticket 526: Am Handy steht der Viewer unter dem Gespräch. Öffnet sich dort etwas, rollt die Seite hin, wie im Mockup. */
  const seite = useRef<HTMLElement>(null);
  useEffect(() => {
    if (reiter !== "viewer" || !viewer.offen || !window.matchMedia("(max-width: 759.98px)").matches) return;
    seite.current?.scrollIntoView({ block: "start" });
  }, [reiter, viewer.offen]);
  const [kontext, setKontext] = useState<Kontext | null>(null);
  /** Ticket 303: "Dokument hinzufügen" mit aufgeklapptem "Externe Evidenz suchen", für Widerspruchskarte und Chat. */
  const leistensuche = useLeistensuche();
  const evidenzOeffnen = useCallback(
    (evidenz: EvidenzVorgabe) => {
      leistensuche("", { sessionId: props.sessionId, geaendert: setKontext, evidenz });
    },
    [leistensuche, props.sessionId],
  );
  const [fehler, setFehler] = useState<boolean | "kein_schluessel" | "bilder_abgelehnt" | "diagramm_unbrauchbar" | "sprung_gescheitert">(false);
  /** Ticket 602: die letzte Bitte über "Erzeugen", für "Nochmal versuchen". null nach einer getippten Bitte. */
  const letztesDiagramm = useRef<DiagrammEingabe | null>(null);
  const [pausiertBis, setPausiertBis] = useState<string | null>(null);
  /** Ticket 120: das Menü "Turny soll …" und der geöffnete Weg mit vorausgefülltem Text. `nr` setzt das Feld neu auf. */
  const [turnyWeg, setTurnyWeg] = useState<{
    weg: TurnyFragenWeg;
    text: string;
    /** Ticket 604: Die Auswahl zeichnet diese Art sofort zum Nachbearbeiten. */
    zeichnen: DiagrammWahl | undefined;
    nr: number;
  } | null>(null);
  /** Ticket 263: die Zitate über dem Eingabefeld des Hauptchats und über dem der Nebenfrage, und die Meldung nach "Zitieren". */
  const [zitate, setZitate] = useState<Record<Zitatziel, Zitat[]>>({ hauptchat: [], nebenfrage: [] });
  const [zitatMeldung, setZitatMeldung] = useState<string | null>(null);
  /** Tickets 264 und 278: die eingefügten Bilder je Eingabefeld. Sie gehen mit der nächsten Nachricht mit. */
  const [bilder, setBilder] = useState<Record<Zitatziel, Bildstand>>({ hauptchat: OHNE_BILDER, nebenfrage: OHNE_BILDER });
  /** Der Block der Mitschrift, zu dem der Viewer nach "In die Mitschrift" einmal springt. */
  const [mitschriftStelle, setMitschriftStelle] = useState<string | null>(null);
  /** Ticket 222: Nach einer Abweichung schreibt die Person im Nebenfenster. */
  const abweichungImNeben = gespraech?.grobfragen.some((g) => g.laeuft || g.feinfrage !== null) === true;
  const hauptbild = bildstandNachModell(bilder.hauptchat, gespraech?.ohneBilder === true);
  const nebenbild = bildstandNachModell(bilder.nebenfrage, gespraech?.ohneBilder === true);
  const abschlussMelden = props.abschlussMelden;
  useEffect(() => {
    if (gespraech) abschlussMelden?.(gespraech.abschluss ?? null);
  }, [abschlussMelden, gespraech]);
  /** Ticket 24: das Menü am "+" und der offene Skizzeneditor. `vorlage` null: eine neue Skizze. */
  const [hinzuMenue, setHinzuMenue] = useState(false);
  const hinzuAnker = useRef<HTMLSpanElement>(null);
  // Ticket 313: Das Fenster am Plus schliesst bei einem Klick daneben und mit Escape.
  useSchliessenDaneben(
    hinzuMenue,
    () => hinzuAnker.current,
    () => {
      setHinzuMenue(false);
    },
  );
  const [editor, setEditor] = useState<{ vorlage: Vorlage | null } | null>(null);
  /** Ticket 505: der offene QR-Code für ein Foto vom Handy, mit dem Feld, über dem die Fotos erscheinen. */
  const [handyfoto, setHandyfoto] = useState<Zitatziel | null>(null);
  /** Ticket 135: die Skizzen, die die Person in dieser Session schon als Antwort schickte, für "Frühere Skizzen". */
  const [fruehere, setFruehere] = useState<SkizzeKurz[]>([]);
  /** Ticket 185: Das Gespräch läuft nur mit, solange die Person ganz unten steht. */
  const verlauf = useAmEndeBleiben();
  const { nachfrageBeiStille } = useEinstellungen();

  const laden = useCallback(async () => {
    const ergebnis = await gespraechLaden(props.sessionId);
    if (ergebnis.ok) setGespraech(ergebnis.wert);
    else setFehler(true);
  }, [props.sessionId]);

  /**
   * Ticket 379: Nach dem Abbruch hält der Server Turnys Text bis hierher fest, ein wenig nach dem Abbruch. Das Gespräch
   * wird neu geladen, bis der Text darin steht, höchstens zwei Sekunden lang. Ohne Text genügt ein Laden.
   */
  const ladenNachAbbruch = useCallback(
    async (teil: string) => {
      const probe = JSON.stringify(teil.trim().slice(0, 30)).slice(1, -1);
      for (let versuch = 0; versuch < 10; versuch++) {
        const ergebnis = await gespraechLaden(props.sessionId);
        if (ergebnis.ok) {
          setGespraech(ergebnis.wert);
          if (probe === "" || JSON.stringify(ergebnis.wert).includes(probe)) return;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    },
    [props.sessionId],
  );

  // Ticket 83: Zurück aus dem Planmodus steht die offene Frage wieder im Gespräch.
  useEffect(() => {
    void laden();
  }, [laden, props.planmodus, props.frei]);

  // Ticket 264: Die Einstellungen liegen über der offenen Session. Ein anderes Modell kann Bilder annehmen oder ablehnen.
  useEffect(() => {
    const neu = () => void laden();
    window.addEventListener(MODELL_GEWECHSELT, neu);
    return () => {
      window.removeEventListener(MODELL_GEWECHSELT, neu);
    };
  }, [laden]);

  // Ticket 28: Die Mitschrift kommt mit dem Gespräch neu. Schreibt der Hook noch, fragt die Ansicht nach, bis er fertig ist.
  useEffect(() => {
    let aktiv = true;
    let takt: number | undefined;
    const holen = async () => {
      const ergebnis = await mitschriftLaden(props.sessionId);
      if (!aktiv || !ergebnis.ok) return;
      setMitschrift(ergebnis.wert);
      if (ergebnis.wert.schreibt) takt = window.setTimeout(() => void holen(), 1000);
    };
    void holen();
    return () => {
      aktiv = false;
      window.clearTimeout(takt);
    };
  }, [props.sessionId, gespraech]);

  // Ticket 174: Der Füllstand kommt mit dem Gespräch neu, nach jedem Turn.
  useEffect(() => {
    let aktiv = true;
    void kontextLaden(props.sessionId).then((e) => {
      if (aktiv && e.ok) setKontext(e.wert);
    });
    return () => {
      aktiv = false;
    };
  }, [props.sessionId, gespraech]);

  /** Ticket 186: "In die Mitschrift" unter einer ganzen Antwort von Turny. */
  async function inDieMitschrift(nachrichtId: string, weg: MitschriftWeg) {
    setEintragend((alt) => [...alt, nachrichtId]);
    const ergebnis = await mitschriftEintragen(props.sessionId, { nachrichtId, weg });
    setEintragend((alt) => alt.filter((id) => id !== nachrichtId));
    if (ergebnis.ok) mitschriftZeigen(ergebnis.wert);
    else setFehler(true);
  }

  /** Ticket 263: Nach "In die Mitschrift" zeigt der Viewer die Mitschrift an der neuen Stelle. */
  function mitschriftZeigen(neu: Mitschrift) {
    setMitschrift(neu);
    setMitschriftStelle(neu.zuletztGeaendert);
    viewer.oeffnen({ art: "mitschrift" });
    setReiter("viewer");
  }

  async function mitschriftSpeichern(aenderung: MitschriftAendern): Promise<boolean> {
    const ergebnis = await mitschriftAendern(props.sessionId, aenderung);
    if (ergebnis.ok) setMitschrift(ergebnis.wert);
    else setFehler(true);
    return ergebnis.ok;
  }

  /** Ticket 263: der Zurück-Knopf der Mitschrift, nimmt die jüngste Änderung zurück. */
  async function mitschriftEinenZurueck() {
    const ergebnis = await mitschriftZurueck(props.sessionId);
    if (ergebnis.ok) setMitschrift(ergebnis.wert);
    else if (ergebnis.code === "mitschrift_geaendert") window.alert(t("mitschrift.geaendert"));
    else setFehler(true);
  }

  /** Ticket 263: Angestrichener Text geht in die Mitschrift. Meldet, ob es geklappt hat. */
  async function angestrichenInMitschrift(weg: MitschriftWeg, text: string, herkunft: Herkunft): Promise<boolean> {
    const ergebnis = await mitschriftEintragen(props.sessionId, { weg, auswahl: text, ...herkunft });
    if (!ergebnis.ok) return false;
    mitschriftZeigen(ergebnis.wert);
    return true;
  }

  function zitieren(ziel: Zitatziel, zitat: Zitat) {
    // Ticket 222: Das Zitat für das Nebenfenster öffnet das Fenster, der Reiter bleibt.
    if (ziel === "hauptchat") setReiter("antwort");
    // Ticket 554: Das Feld für den Plan und nach einer Abweichung steht im Block am Ende des Verlaufs.
    else if (imBlock) verlaufAnsEnde();
    // Ticket 321: Das Feld für die Nebenfrage steht in der Karte, ausser die Person hat rechts angedockt.
    else if (!rechtsAngedockt) karteOeffnen();
    else nebenOeffnen();
    if (zitate[ziel].length >= ZITATE_HOECHSTENS) {
      setZitatMeldung(t("zitat.voll", { n: String(ZITATE_HOECHSTENS) }));
      return;
    }
    setZitate((alt) => ({ ...alt, [ziel]: [...alt[ziel], zitat] }));
    setZitatMeldung(t(`zitat.liegt.${imBlock && ziel === "nebenfrage" ? "block" : ziel}`));
  }

  /** Ticket 201: "Neu ordnen". Bei einem Fehler der Schlüssel der Meldung, sie steht in der Leiste. */
  async function mitschriftOrdnen(wahl: MitschriftOrdnen): Promise<NeuGeordnet | Schluessel> {
    const ergebnis = await mitschriftNeuOrdnen(props.sessionId, wahl);
    if (ergebnis.ok) {
      setMitschrift(ergebnis.wert.mitschrift);
      return ergebnis.wert;
    }
    if (ergebnis.code !== "mitschrift_geaendert") return "mitschrift.ordnen.fehler";
    const neu = await mitschriftLaden(props.sessionId);
    if (neu.ok) setMitschrift(neu.wert);
    return "mitschrift.ordnen.veraltet";
  }

  // Ticket 263: Die Meldung nach "Zitieren" geht von selbst.
  useEffect(() => {
    if (zitatMeldung === null) return;
    const uhr = window.setTimeout(() => {
      setZitatMeldung(null);
    }, 2500);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [zitatMeldung]);

  // Ticket 263: Der Editor der Mitschrift zeichnet erst nach dem Öffnen. Darum sucht der Sprung den Block ein paar Mal.
  useEffect(() => {
    if (mitschriftStelle === null || reiter !== "viewer") return;
    let versuche = 0;
    const takt = window.setInterval(() => {
      const block = document.querySelector(`.mitschrift-reiter [data-id="${CSS.escape(mitschriftStelle)}"]`);
      versuche += 1;
      if (block) block.scrollIntoView({ block: "center" });
      if (block || versuche >= 20) {
        window.clearInterval(takt);
        setMitschriftStelle(null);
      }
    }, 100);
    return () => {
      window.clearInterval(takt);
    };
  }, [mitschriftStelle, reiter]);

  /** Ticket 104: die Nachricht, zu der die Ansicht einmal springt. Ticket 185: Dort bleibt sie, bis die Person ans Ende geht. */
  const sprungZiel = useRef(props.nachrichtId ?? null);
  const verlaufLoslassen = verlauf.loslassen;
  useEffect(() => {
    const ziel = sprungZiel.current && document.getElementById(`nachricht-${sprungZiel.current}`);
    if (!ziel) return;
    sprungZiel.current = null;
    verlaufLoslassen();
    ziel.scrollIntoView({ block: "start" });
  }, [gespraech, verlaufLoslassen]);

  // Ticket 94: Nach dem Plan stellt Turny zuerst die Frage zum Zusammenhang. Einmal pro Ansicht, auch wenn sie scheitert:
  // Dann bleibt die Einschätzung offen, und das Neuladen versucht es wieder.
  const zusammenhangGestartet = useRef(false);
  const zusammenhangFaellig = gespraech?.zusammenhangFaellig === true && !props.planmodus;
  useEffect(() => {
    if (!zusammenhangFaellig || zusammenhangGestartet.current) return;
    zusammenhangGestartet.current = true;
    setFehler(false);
    const vorgemerkt = props.vorgemerkt;
    if (!vorgemerkt) {
      setLaufend({ eigene: null, turny: "", schritte: [], neben: false });
      void strom((beiEreignis, signal) => zusammenhangStellen(props.sessionId, beiEreignis, false, signal), false);
      return;
    }
    // Ticket 356: Turny schreibt nur die Bewertungspunkte zur Frage mit festem Wortlaut, sein Text erscheint nicht. Die
    // vorgemerkte Antwort steht so lange schon da. Danach geht sie ab wie eine Antwort im Gespräch.
    props.vorgemerktGesendet?.();
    const eigene = {
      id: crypto.randomUUID(),
      rolle: "person",
      text: vorgemerkt.text,
      sicherheit: vorgemerkt.sicherheit,
      zeitpunkt: new Date().toISOString(),
      ...(vorgemerkt.skizzeId ? { skizzeId: vorgemerkt.skizzeId } : {}),
      ...(vorgemerkt.weitereSkizzen.length > 0 ? { weitereSkizzen: vorgemerkt.weitereSkizzen } : {}),
    } as const;
    setLaufend({ eigene, turny: "", schritte: [], neben: false });
    void (async () => {
      const gestellt = await zusammenhangStellen(props.sessionId, () => undefined, true).then(
        () => true,
        () => false,
      );
      await laden();
      setLaufend(null);
      if (!gestellt) {
        // Der Text geht nicht verloren: Er steht im Eingabefeld.
        setEingabe(vorgemerkt.text);
        setFehler(true);
        return;
      }
      await antworten(vorgemerkt.text, vorgemerkt.sicherheit, undefined, [vorgemerkt.skizzeId, ...vorgemerkt.weitereSkizzen].filter((id) => id !== null));
    })();
  }, [zusammenhangFaellig, props.sessionId]);

  const gespraechDa = gespraech !== null;
  const abschliessenNr = props.abschliessen ?? 0;
  useEffect(() => {
    if (abschliessenNr === 0) return;
    setFehler(false);
    setLaufend({ eigene: null, turny: "", schritte: [], neben: false });
    void strom((beiEreignis, signal) => sessionAbschliessen(props.sessionId, beiEreignis, signal), false);
  }, [abschliessenNr, props.sessionId]);

  const sprung = props.sprung ?? null;
  const turnySchreibt = laufend !== null;
  useEffect(() => {
    if (sprung === null || turnySchreibt || !gespraechDa) return;
    props.sprungBegonnen?.();
    void springen(sprung);
  }, [sprung, turnySchreibt, gespraechDa]);

  /** Ticket 593: Turny wechselt zum Lernziel. Der Text im Feld bleibt, Option und Sicherheit galten der verlorenen Frage. */
  async function springen(lernziel: string) {
    setReiter("antwort");
    setUeberspringen(false);
    setFehler(false);
    setPausiertBis(null);
    setLaufend({ eigene: null, turny: "", schritte: [], neben: false });
    await strom(async (beiEreignis, signal) => {
      const ergebnis = await alsNaechstesLernen(
        props.sessionId,
        lernziel,
        (ereignis) => {
          beiEreignis(ereignis);
          if (ereignis.art !== "fertig") return;
          setStufe(null);
          setOption(null);
        },
        signal,
      );
      if (ergebnis === "bereits_erledigt") props.schonAnDerReihe?.();
    }, false);
    setFehler((bisher) => (bisher === true ? "sprung_gescheitert" : bisher));
    await props.planGeaendert?.();
  }

  /**
   * `option`: nur bei Multiple Choice, die gewählte Option oder null. undefined: eine freie Frage. `skizzeId`: Ticket 24,
   * die Skizze, die mit der Antwort geht.
   */
  async function antworten(
    text: string,
    sicherheit: Sicherheit | null,
    option?: number | null,
    /** Tickets 366 und 504: die schon gespeicherten Anhänge der vorgemerkten Antwort. Dann bleiben die Anhänge im Feld liegen. */
    vorgemerkt: string[] = [],
    /** Ticket 110: ein Klick im Gespräch zur Abweichung, auf eine Vermutung der Feinfrage oder auf "Weiter lernen". */
    klick: { vermutung: number } | { weiterLernen: true } | null = null,
  ) {
    if (text === "" || laufend !== null) return;
    // Ticket 554: Im Planmodus und nach einer Abweichung schreibt die Person im Block im Verlauf. Zitate und Bilder liegen
    // dort über dem Eingabefeld, im selben Fach wie die der Nebenfrage.
    const imNeben: Neben | null = props.planmodus ? "plan" : klick !== null || abweichungImNeben ? "abweichung" : null;
    const ziel: Zitatziel = imNeben ? "nebenfrage" : "hauptchat";
    // Ticket 321: Wer im Lerngespräch weiterschreibt, braucht die Marke nicht mehr.
    if (!imNeben) setMarke(null);
    // Tickets 264, 278 und 502: Eingefügte Bilder und angehängte Skizzen gehen wie die Zitate mit dem Text mit. Eine
    // vorgemerkte Antwort aus dem Abruf während der Planerstellung trägt eigene Anhänge, die im Feld bleiben liegen.
    const mitBildern = vorgemerkt.length === 0 && klick === null ? (imNeben ? nebenbild : hauptbild).bilder : [];
    setDenkwegFehlt(false);
    setFehler(false);
    setPausiertBis(null);
    // Die eigene Antwort erscheint sofort. Nach Turnys Antwort kommt das ganze Gespräch neu vom Server.
    const eigene = {
      id: crypto.randomUUID(),
      rolle: "person",
      text,
      sicherheit,
      zeitpunkt: new Date().toISOString(),
      ...alsAnhang(vorgemerkt),
      ...(zitate[ziel].length > 0 ? { zitate: zitate[ziel] } : {}),
      ...(imNeben ? { neben: imNeben } : {}),
    } as const;
    setLaufend({ eigene, turny: "", schritte: [], neben: imNeben !== null });
    const ids = await bilderSpeichern(mitBildern, t("bild.karte"));
    if (!ids) {
      setFehler(true);
      setLaufend(null);
      return;
    }
    const anhang = alsAnhang(vorgemerkt.length > 0 ? vorgemerkt : ids);
    if (ids.length > 0) setLaufend({ eigene: { ...eigene, ...anhang }, turny: "", schritte: [], neben: imNeben !== null });
    const machart = machartLesen();
    const { planwunsch } = await strom((beiEreignis, signal) => schrittAntworten(
          props.sessionId,
          { text, sicherheit, ...(zitate[ziel].length > 0 ? { zitate: zitate[ziel] } : {}), ...(option === undefined ? {} : { option }), ...anhang, ...(nurEingefuegtMitText(mitBildern, text, t) ? { eingefuegt: true } : {}), ...(machart === "schnell" ? {} : { machart }), ...klick },
          beiEreignis,
          signal,
        ), true, mitBildern, ziel);
    if (props.planmodus || planwunsch) await props.planGeaendert?.();
  }

  /**
   * Ticket 24: eine neue Skizze, die Zeichenfläche startet leer. Ticket 135: Dazu kommen die Skizzen dieser Session für
   * "Frühere Skizzen"; bis sie da sind, fehlt der Knopf.
   */
  function skizzeZeichnen() {
    setFruehere([]);
    setEditor({ vorlage: null });
    void sessionSkizzenLaden(props.sessionId).then((ergebnis) => {
      if (ergebnis.ok) setFruehere(ergebnis.wert);
    });
  }

  /**
   * Ticket 24: "Bearbeiten" an einer gesendeten Skizze lädt ihre Szene in den Editor. Ticket 135: ebenso die Wahl unter
   * "Frühere Skizzen".
   */
  async function skizzeBearbeiten(id: string) {
    const ergebnis = await skizzeLaden(id);
    if (!ergebnis.ok) {
      setFehler(true);
      return;
    }
    setEditor({ vorlage: { titel: ergebnis.wert.titel, szene: ergebnis.wert.szene } });
  }

  /** Das Feld, aus dem die nächste Antwort abgeht. */
  function anhangZiel(): Zitatziel {
    return props.planmodus || abweichungImNeben ? "nebenfrage" : "hauptchat";
  }

  /**
   * Ticket 502, entschieden am 25.12.2026 vom Gründer: "Anhängen" legt die Skizze wie ein eingefügtes Bild über das
   * Eingabefeld, in das Feld, aus dem die nächste Antwort abgeht. Erst "Senden" schickt sie mit Text und Sicherheit ab.
   * Nach "Bearbeiten" oder "Frühere Skizzen" steht ohne Text "Skizze ergänzt" wie im Mockup.
   */
  function skizzeAnhaengen(skizzeId: string) {
    const ergaenzt = editor?.vorlage != null;
    setEditor(null);
    const ziel = anhangZiel();
    setBilder((alt) => ({ ...alt, [ziel]: { ...alt[ziel], bilder: [...alt[ziel].bilder, { skizzeId, ergaenzt }] } }));
  }

  /** Ticket 172: Turnys Nachfrage bei Stille, als Stream wie ein Hinweis. Ein Fehler zeigt nichts, die Uhr läuft weiter. */
  async function nachfragen() {
    if (laufend !== null) return;
    setLaufend({ eigene: null, turny: "", schritte: [], neben: false });
    await nachfrageStellen(props.sessionId, (ereignis) => {
      if (ereignis.art === "stueck") setLaufend((bisher) => bisher && { ...bisher, turny: bisher.turny + ereignis.text });
    }).catch(() => undefined);
    await laden();
    setLaufend(null);
  }

  async function ueberspringenAbschicken(gruende: UeberspringGrund[], anderer: string) {
    if (laufend !== null) return;
    setUeberspringen(false);
    setFehler(false);
    setPausiertBis(null);
    setLaufend({ eigene: null, turny: "", schritte: [], neben: false });
    await strom((beiEreignis, signal) => frageUeberspringen(props.sessionId, { gruende, anderer }, beiEreignis, signal), true);
  }

  /** Liest Turnys Stream mit, danach kommt das ganze Gespräch neu vom Server. `leeren`: die Eingabe danach zurücksetzen. `mitBildern`: die eingefügten Bilder, die mitgingen. */
  async function strom(
    start: (beiEreignis: (e: TurnyEreignis) => void, signal: AbortSignal) => Promise<void>,
    leeren: boolean,
    mitBildern: Anhang[] = [],
    /** Ticket 222: das Eingabefeld, aus dem die Nachricht kam. "nebenfrage" steht für das Feld im Nebenfenster oder im Block. */
    ziel: Zitatziel = "hauptchat",
  ): Promise<{ planwunsch: boolean }> {
    let planwunsch = false;
    let geleert = false;
    // Ticket 263: Was die Person zitiert, während Turny schreibt, bleibt für die nächste Nachricht liegen.
    const gesendet = zitate[ziel];
    const eingabeLeeren = () => {
      if (ziel === "hauptchat") setEingabe("");
      else setNebenEingabe("");
      setBilder((alt) => ({ ...alt, [ziel]: ohneGesendete(alt[ziel], mitBildern) }));
      setZitate((alt) => ({ ...alt, [ziel]: alt[ziel].filter((z) => !gesendet.includes(z)) }));
    };
    // Ticket 379: Das Viereck und Escape brechen die Anfrage ab. Turnys Text bis dahin bleibt, der Server hält ihn fest.
    const abbruch = new AbortController();
    hauptAbbruch.current = abbruch;
    let teil = "";
    await start((ereignis) => {
      switch (ereignis.art) {
        case "stueck":
          teil += ereignis.text;
          setLaufend((bisher) => bisher && { ...bisher, turny: bisher.turny + ereignis.text });
          break;
        case "arbeitsschritt":
          setLaufend((bisher) => bisher && { ...bisher, schritte: arbeitsschrittAnhaengen(bisher.schritte, ereignis.schritt) });
          break;
        case "neu":
          // Der Server hat den bisherigen Anlauf verworfen, etwa weil die Frage die Prüfung nicht bestand.
          teil = "";
          setLaufend((bisher) => bisher && { ...bisher, turny: "" });
          break;
        case "fertig":
        case "grobfrage":
          // Ticket 557: Folgt noch die Planänderung, ist das Feld seit Turnys erster Antwort leer.
          if (leeren && !geleert) {
            geleert = true;
            eingabeLeeren();
            if (ziel === "hauptchat") {
              setStufe(null);
              setOption(null);
            }
          }
          break;
        case "fehler":
          // Ticket 278: Lehnt der Anbieter die Bilder ab, bleiben Text und Bilder im Feld, und die Meldung nennt den Grund.
          setFehler(ereignis.code === "turny_fehler" ? true : ereignis.code);
          break;
        case "pausiert":
          setPausiertBis(ereignis.bis);
          break;
        case "planwunsch":
          // Ticket 554: Der Wunsch zum Plan und Turnys Antwort stehen als Block im Verlauf. Die Sicherheit galt der Lernfrage.
          if (leeren) eingabeLeeren();
          setLaufend((bisher) => bisher && { ...bisher, neben: true, eigene: bisher.eigene && { ...bisher.eigene, sicherheit: null, neben: "plan" } });
          planwunsch = true;
          break;
        case "planwunsch_danach":
          // Ticket 557: Turnys Reaktion auf die Antwort ist gespeichert, jetzt schreibt er zum Plan, im Block darunter.
          teil = "";
          // Der Wunsch steht schon im geladenen Block.
          setLaufend({ eigene: null, turny: "", schritte: [], neben: true });
          void laden();
          planwunsch = true;
          break;
        case "websuche":
          // Ticket 303: Die Bitte um eine Websuche öffnet "Externe Evidenz suchen" mit ihrem Text. Turny sucht nicht selbst.
          setEingabe("");
          evidenzOeffnen({ frage: ereignis.text });
          break;
        case "turny_fragen":
          // Ticket 120: Der Server öffnet Nebenfrage oder "Visualisieren als …" mit dem Text der Eingabe.
          setEingabe("");
          // Ticket 263: Die Zitate ziehen mit der Eingabe in die Nebenfrage um. Ein Diagramm nimmt keine Zitate.
          setZitate((alt) =>
            ereignis.weg === "nebenfrage"
              ? { hauptchat: [], nebenfrage: [...alt.nebenfrage, ...alt.hauptchat].slice(0, ZITATE_HOECHSTENS) }
              : { ...alt, hauptchat: [] },
          );
          // Ticket 264: Ebenso die Bilder. Vor einem Diagramm bleiben sie für die nächste Nachricht liegen.
          if (mitBildern.length > 0 && ereignis.weg === "nebenfrage") {
            setBilder((alt) => ({
              hauptchat: ohneGesendete(alt.hauptchat, mitBildern),
              nebenfrage: { ...alt.nebenfrage, bilder: [...alt.nebenfrage.bilder, ...mitBildern] },
            }));
          }
          turnyFragen(ereignis.weg, ereignis.text, ereignis.zeichnen);
          break;
      }
    }, abbruch.signal).catch(() => {
      if (!abbruch.signal.aborted) setFehler(true);
    });
    if (hauptAbbruch.current === abbruch) hauptAbbruch.current = null;
    if (abbruch.signal.aborted) {
      if (leeren) eingabeLeeren();
      await ladenNachAbbruch(teil);
    } else await laden();
    setLaufend(null);
    return { planwunsch };
  }

  /**
   * Ticket 297: Das Kreuz an der Grobfrage verwirft sie. Turny antwortet im Gespräch, als hätte die Person ihre Eingabe
   * eben als Antwort geschickt. Verlangt die offene Frage eine Option, ist die Grobfrage nur weg.
   */
  async function grobfrageSchliessen(nachrichtId: string) {
    if (laufend !== null) return;
    setFehler(false);
    setPausiertBis(null);
    setLaufend({ eigene: null, turny: "", schritte: [], neben: false });
    await strom((beiEreignis, signal) => grobfrageVerwerfen(props.sessionId, nachrichtId, beiEreignis, signal), false);
  }

  /** Ticket 264: Ein Anhang geht auch ohne Text ab, dann steht im Gespräch "Bild" oder "Skizze". */
  const eingabeText = eingabe.trim() || anhangText(hauptbild.bilder, t);
  const nebenText = nebenEingabe.trim() || anhangText(nebenbild.bilder, t);

  const wartetNeben = wartetNebenbei(gespraech, props.planmodus === true, zwischen.wartet);
  // Ticket 475: Rückfrage und Zwischenfrage gibt die Person frei, indem sie Karte oder Nebenfenster schliesst.
  const schliessenGibtFrei = wartetNeben === "zwischen" || wartetNeben?.startsWith("neben-") === true;
  /** Ticket 554: Turny wartet im grauen Block im Verlauf, im Planmodus oder nach einer Abweichung. */
  const imBlock = wartetNeben !== null && !schliessenGibtFrei;
  // Wartet neben dem Lerngespräch etwas Neues, zeigt es sich von selbst: der Block am Ende des Verlaufs, Turnys Rückfrage
  // zur Nebenfrage in der Karte (Ticket 321), die Zwischenfrage im Nebenfenster. Beim ersten Laden gilt der Platz im Verlauf.
  const verlaufAnsEnde = verlauf.ansEnde;
  const schonDa = useRef(false);
  useEffect(() => {
    if (!gespraechDa) return;
    const ersteLadung = !schonDa.current;
    schonDa.current = true;
    if (wartetNeben === null) return;
    if (imBlock) {
      setGeklappt({});
      if (!ersteLadung) verlaufAnsEnde();
    } else if (wartetNeben === "zwischen") setNeben((bisher) => (bisher === "zu" ? "normal" : bisher));
    else if (!rechtsAngedockt && !nebenGeschlossen.current) karteOeffnen();
  }, [wartetNeben, gespraechDa]);
  // Beim Öffnen steht das Jüngste da, wie im Verlauf.
  const nebenAnsEnde = nebenVerlauf.ansEnde;
  useEffect(() => {
    if (neben !== "zu") nebenAnsEnde();
  }, [neben, nebenAnsEnde]);
  // Die Zwischenfrage ist ein Angebot: Öffnete sie das Fenster, schliesst es wieder, wenn sie ungenutzt verschwindet.
  const zwischenGeoeffnet = useRef(false);
  useEffect(() => {
    if (zwischen.da) {
      if (neben === "zu") {
        zwischenGeoeffnet.current = true;
        setNeben("normal");
      }
    } else if (zwischenGeoeffnet.current) {
      zwischenGeoeffnet.current = false;
      if (wartetNeben === null) setNeben("zu");
    }
  }, [zwischen.da]);

  /** Ticket 264: Das gewählte Modell liest keine Bilder. Über dem Eingabefeld steht, warum keine Skizze geht. */
  function ohneModellMelden() {
    setReiter("antwort");
    setBilder((alt) => ({ ...alt, hauptchat: { ...alt.hauptchat, grund: "ohne_modell" } }));
  }

  function absenden(e: SyntheticEvent) {
    e.preventDefault();
    // Ticket 406: Der Regler hat keine Startstufe, ohne Wahl geht nichts ab.
    if (stufe === null) {
      if (nurStufeFehlt) setStufeFehlt(true); // Ticket 412
      return;
    }
    // Multiple Choice verlangt immer eine Option und den Denkweg (03-lernablauf.md, "Format"). Ohne Option ist der Denkweg
    // gesperrt und nichts geht ab; fehlt mit Option der Denkweg, steht wie im Mockup ein Hinweis statt Antwort.
    // Ticket 264: Ein eingefügtes Bild allein genügt bei einer freien Frage als Antwort, den Denkweg ersetzt es nicht.
    if (optionen && (option === null || eingabe.trim() === "")) {
      if (option !== null) setDenkwegFehlt(true);
      return;
    }
    void antworten(eingabeText, sicherheitAus(stufe), optionen ? option : undefined);
  }

  /** Ticket 120: "Erzeugen" unter "Visualisieren als …". Die Bitte steht sofort im Gespräch, Turnys Diagramm folgt. */
  async function diagrammErzeugen(d: DiagrammEingabe) {
    if (laufend !== null) return;
    setTurnyWeg(null);
    setFehler(false);
    setPausiertBis(null);
    const text = diagrammBitte(t, d, props.schritt ?? "");
    const eigene = { id: crypto.randomUUID(), rolle: "person", text, sicherheit: null, zeitpunkt: new Date().toISOString() } as const;
    setLaufend({ eigene, turny: "", schritte: [], neben: false, zeichnet: true });
    letztesDiagramm.current = d;
    await strom((beiEreignis, signal) => diagrammAnfordern(props.sessionId, d, beiEreignis, signal), false);
  }

  /** Ticket 222: öffnet das Nebenfenster, falls es zu ist. Die Grösse bleibt sonst, wie die Person sie gewählt hat. */
  function nebenOeffnen() {
    nebenGeschlossen.current = false;
    setNeben((bisher) => (bisher === "zu" ? "normal" : bisher));
  }

  /** Ticket 222: Die Person stellt die Grösse selbst. Danach schliesst das Fenster nicht mehr von selbst. */
  function nebenSetzen(groesse: Nebengroesse) {
    zwischenGeoeffnet.current = false;
    if (groesse === "zu") angedockt.current = false;
    nebenGeschlossen.current = groesse === "zu";
    setNeben(groesse);
  }

  /** Ticket 321: öffnet die Karte unter der Nachricht, an der die Frage entsteht, und umrandet diese Nachricht. */
  function karteOeffnen() {
    nebenGeschlossen.current = false;
    const anker = gespraech ? (ankerNachricht(gespraech)?.id ?? null) : null;
    setKarte((alt) => (alt && alt.anker !== null ? alt : { anker }));
    if (anker !== null) setMarke(anker);
  }

  /** Ticket 321: "Anheften" dockt die Karte rechts im Nebenfenster an, wie vor dem Ticket. */
  function karteAnheften() {
    setKarte(null);
    angedockt.current = true;
    nebenSetzen("normal");
  }

  function turnyFragen(weg: TurnyFragenWeg, text = "", zeichnen?: DiagrammWahl) {
    // Ticket 321: Die Nebenfrage steht in der Karte unter der Nachricht, ausser die Person hat rechts angedockt.
    if (weg === "nebenfrage") {
      if (rechtsAngedockt) nebenOeffnen();
      else karteOeffnen();
    }
    setTurnyWeg((bisher) => ({ weg, text, zeichnen, nr: (bisher?.nr ?? 0) + 1 }));
  }

  function belegOeffnen(dokument: BelegDokument, beleg: Beleg, bereich?: Zeichenbereich) {
    viewer.oeffnen({
      art: "dokument",
      ansicht: {
        dokument,
        ziel: beleg.seite === null ? { zeitmarke: beleg.zeitmarke ?? "" } : { seite: beleg.seite },
        ...(beleg.seite !== null && bereich ? { fundstelle: { seite: beleg.seite, ...bereich } } : {}),
        schluessel: `${dokument.id}-${String(beleg.seite)}-${String(beleg.zeitmarke)}-${String(bereich?.von)}`,
      },
    });
    setReiter("viewer");
    // Ticket 476: Das grosse Nebenfenster deckt den Viewer zu.
    if (neben === "gross") nebenSetzen("normal");
  }

  // Ticket 172: Nachfrage bei Stille. Ohne offene Frage, im Planmodus und beim Abschliessen pausiert die Session still.
  useNachfrageBeiStille({
    bereit: gespraech !== null && props.stillePause !== undefined && !props.ruht && !props.pomodoroPause && laufend === null,
    turnyAntwortet: laufend !== null,
    nachfrageAn: nachfrageBeiStille && gespraech?.offen != null && wartetNeben === null && !gespraech.abschluss,
    // Ticket 222: Auch wer im Nebenfenster oder im Block tippt, ist nicht still.
    eingabe: eingabe + nebenEingabe,
    nachfragen,
    pausieren: () => props.stillePause?.(),
  });

  /** Ticket 253: "Session anpassen" steht im Antwortbereich, dort wo vorher "Überspringen" stand, in jedem Zustand. */
  const anpassenKnopf = props.anpassen && (
    <button
      type="button"
      className="zug-rund"
      title={t("anpassen.knopf_hilfe")}
      aria-label={t("anpassen.knopf")}
      onClick={props.anpassen}
    >
      <Icon name="instant_mix" groesse={20} />
      <span className="lasche-text">{t("anpassen.knopf")}</span>
    </button>
  );
  /** Ticket 256: Mitschrift lesen an oder aus, im Viewer und in der Liste am Knopf "Quellen". */
  const mitschriftLesenSetzen = (an: boolean) =>
    void kontextAendern(props.sessionId, { art: "mitschrift", zustand: an ? "an" : "aus" }).then((e) => {
      if (e.ok) setKontext(e.wert);
    });
  /** Ticket 256: Die Liste am Knopf "Quellen" öffnet einen Eintrag im Viewer, wie ein Beleg. */
  const imViewerOeffnen = (eintrag: ViewerEintrag) => {
    viewer.oeffnen(eintrag);
    setReiter("viewer");
  };
  const zugKnoepfe = (
    <>
      {anpassenKnopf}
      <Quellenknopf
        sessionId={props.sessionId}
        kontext={kontext}
        geaendert={setKontext}
        oeffnen={imViewerOeffnen}
        mitschriftSetzen={mitschriftLesenSetzen}
        materialtreue={props.materialtreue ?? null}
      />
    </>
  );
  if (!gespraech) {
    return (
      <>
        {props.kopf}
        {fehler && <Fehlermeldung text={t("turny.fehler")} />}
        {fehler && anpassenKnopf}
      </>
    );
  }
  const frage = gespraech.offen;
  const nachrichten = laufend?.eigene ? [...gespraech.nachrichten, laufend.eigene] : gespraech.nachrichten;
  // Ticket 554: Die Randleiste führt nur durchs Lerngespräch, der Nebenkontext steht im Verlauf als Block.
  const hauptnachrichten = nachrichten.filter((n) => !n.neben);
  // Ticket 475, entschieden am 24.12.2026 vom Gründer: Turnys Rückfrage zur Nebenfrage und die Zwischenfrage sperren nur,
  // solange sie offen dastehen. Schliesst die Person sie, geht es sofort mit der Lernfrage weiter.
  const nebenOffen = neben !== "zu" || karte !== null;
  const gesperrt = wartetNeben !== null && (nebenOffen || !schliessenGibtFrei);
  // Ticket 110: Im Gespräch zur Abweichung wartet die offene Frage. Die Feinfrage beantwortet die Person an ihrer Karte.
  const abweichungLaeuft = gespraech.grobfragen.some((g) => g.laeuft);
  const feinfrageOffen = gespraech.grobfragen.some((g) => g.feinfrage !== null);
  // Ticket 86: Die Abfrage zählt XP wie eine Lernzielfrage, darum mit Countdown.
  const mitXp =
    frage !== null && (frage.art === "lernzielfrage" || frage.art === "aufgabe" || frage.art === "schleife" || frage.art === "abfrage");
  /** Ticket 23: Die Optionen einer Multiple-Choice-Frage. null: eine freie Frage. */
  const optionen = frage?.format === "multiple_choice" ? (frage.optionen ?? []) : null;
  const nurStufeFehlt = stufe === null && !(eingabeText === "" && (!optionen || option === null));
  // Ticket 263: Der Hauptchat nimmt ein Zitat, solange er ein Eingabefeld hat. Die Nebenfrage gibt es nur an einer Frage.
  const nebenfrageMoeglich =
    frage !== null && !props.planmodus && !props.frei && !abweichungLaeuft && !feinfrageOffen && grobfrageWartet(gespraech) === undefined;
  // Das zweite Ziel ist das Feld neben dem Lerngespräch: im Block der Wunsch zum Plan oder die Antwort an Turny, sonst die Nebenfrage.
  const anstreichen: Anstreichaktionen = {
    ziele: {
      hauptchat: !gesperrt && (props.frei === true || frage !== null),
      nebenfrage: props.planmodus === true || abweichungLaeuft || nebenfrageMoeglich,
    },
    imBlock,
    zitieren,
    inMitschrift: mitschrift ? angestrichenInMitschrift : null,
    neuOrdnen: mitschrift && !mitschrift.gesperrt && !mitschrift.schreibt ? () => ordnenOeffnen.current?.() : null,
  };
  const zitatkarten = (
    <>
    <Zitatkarten
      zitate={zitate.hauptchat}
      entfernen={(stelle) => {
        setZitate((alt) => ({ ...alt, hauptchat: alt.hauptchat.filter((_, i) => i !== stelle) }));
      }}
    />
    <Bildkarte
      stand={hauptbild}
      entfernen={(stelle) => {
        setBilder((alt) => ({ ...alt, hauptchat: { ...alt.hauptchat, bilder: alt.hauptchat.bilder.filter((_, i) => i !== stelle) } }));
      }}
      grundSchliessen={() => {
        setBilder((alt) => ({ ...alt, hauptchat: { ...alt.hauptchat, grund: null } }));
      }}
    />
    </>
  );
  const bildHineinkopieren = (e: ClipboardEvent) => {
    bildEinfuegen(e, gespraech.ohneBilder === true, (neu) => {
      setBilder((alt) => ({ ...alt, hauptchat: neu(alt.hauptchat) }));
    });
  };
  /** Steht gerade ein Feld zum Schreiben da? Sonst bekommt "Session anpassen" eine eigene Zeile (Ticket 253). */
  const eingabefeld = laufend === null && !gesperrt && (props.frei === true || frage !== null);

  /** Ticket 554: "Rückgängig" unter "Plan geändert". */
  async function planaenderungZurueck(nachrichtId: string) {
    const ergebnis = await planaenderungZuruecknehmen(props.sessionId, nachrichtId);
    if (!ergebnis.ok) window.alert(t(ergebnis.code === "bereits_erledigt" ? "planaenderung.fest" : "fehler.allgemein"));
    await laden();
    await props.planGeaendert?.();
  }
  const planaenderungszeile = (n: SessionNachricht) =>
    n.planGeaendert && (
      <Planaenderungszeile stand={n.planGeaendert} gesperrt={laufend !== null} zuruecknehmen={() => planaenderungZurueck(n.id)} />
    );

  /** Eine Nachricht mit ihren Knöpfen, im Verlauf oder in einem Block. */
  const zeigen = (n: SessionNachricht) => (
    <Fragment key={n.id}>
      <span id={`nachricht-${n.id}`} />
      <Nachricht
        nachricht={n}
        bearbeiten={laufend || !frage ? null : (id) => { if (gespraech.ohneBilder) ohneModellMelden(); else void skizzeBearbeiten(id); }}
        kategorie={gespraech.hinweise.find((h) => h.nachrichtId === n.id)?.kategorie ?? null}
        dokumente={gespraech.dokumente}
        oeffnen={belegOeffnen}
        mitschrift={
          n.rolle === "turny" && mitschrift
            ? {
                drin: mitschrift.nachrichtIds.includes(n.id),
                laeuft: eintragend.includes(n.id),
                eintragen: (weg) => void inDieMitschrift(n.id, weg),
                ansehen: () => {
                  viewer.oeffnen({ art: "mitschrift" });
                  setReiter("viewer");
                },
              }
            : null
        }
      />
      {planaenderungszeile(n)}
      {gespraech.bewertungen
        .filter((b) => b.nachrichtId === n.id)
        .map((karte) => (
          <Ergebniskarte key={karte.nachrichtId} karte={karte} dokumente={gespraech.dokumente} oeffnen={belegOeffnen} />
        ))}
      {n.einstellungen && props.einstellungenOeffnen && (
        <div className="abweichung-knoepfe">
          <button type="button" className="link" onClick={props.einstellungenOeffnen}>
            {t("abweichung.einstellungen")}
          </button>
        </div>
      )}
      {n.merken && (
        <div className="abweichung-knoepfe">
          {n.merken.map((m) => (
            <MerkenAngebot key={`${m.liste}-${m.text}`} liste={m.liste} text={m.text} />
          ))}
        </div>
      )}
      {/* Ticket 205: Der Code zeigt die Hilfe bei Anspannung unter jeder Antwort von Turny, solange das Gespräch läuft. */}
      {n.rolle === "turny" && !laufend && n.id === nachrichten.at(-1)?.id && gespraech.grobfragen.some((g) => g.laeuft && g.gewaehlt === "angst") && (
        <GuttunWahl waehlen={(text) => void antworten(text, null)} />
      )}
      {n.feiern && abweichungLaeuft && !laufend && n.id === nachrichten.at(-1)?.id && <FeiernWahl waehlen={(text) => void antworten(text, null)} />}
      {n.planwahl && abweichungLaeuft && !laufend && n.id === nachrichten.at(-1)?.id && (
        <div className="abweichung-knoepfe" role="group" aria-label={t("abweichung.planwahl")}>
          <button type="button" className="neben" onClick={props.planAnpassen}>
            {t("abweichung.plan_anpassen")}
          </button>
          <button
            type="button"
            className="haupt"
            onClick={() => void antworten(t("planmodus.weiter"), null, undefined, [], { weiterLernen: true })}
          >
            {t("planmodus.weiter")}
          </button>
        </div>
      )}
    </Fragment>
  );

  /** Ticket 476: Turnys Text in der Nebenfrage, mit Belegen als Knöpfe wie im Lerngespräch. */
  const nebenTurnytext = (text: string) => (
    <Turnytext text={text} kategorie={null} fundstellen={[]} dokumente={gespraech.dokumente} oeffnen={belegOeffnen} />
  );

  // Ticket 222: der Inhalt des Nebenfensters in der Reihenfolge, in der es geschah.
  const nebeneintraege: { zeit: string; art: Nebenart; schluessel: string; inhalt: ReactNode }[] = [
    ...(gespraech.nebenfragen ?? []).map((n) => ({
      zeit: n.zeitpunkt ?? "",
      art: "nebenfrage" as const,
      schluessel: `neben-${n.id}`,
      inhalt: <Nebenfrageblock nebenfrage={n} turnytext={nebenTurnytext} />,
    })),
    ...(gespraech.zwischenfragen ?? [])
      .filter((z) => z.versuchId !== zwischen.versuchId)
      .map((z) => ({
        zeit: z.zeitpunkt,
        art: "zwischenfrage" as const,
        schluessel: `zwischen-${z.versuchId}`,
        inhalt: <Zwischenfragerueckblick zwischenfrage={z} />,
      })),
  ]
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => (a.zeit < b.zeit ? -1 : a.zeit > b.zeit ? 1 : a.i - b.i));
  const letzteNebenart = nebeneintraege.at(-1)?.art ?? null;
  const nebenLeer = nebeneintraege.length === 0 && nebenLaufend === null && !zwischen.da;

  /**
   * Das Feld für den Wunsch zum Plan und für das Gespräch nach einer Abweichung, unten im Block (Ticket 554). Der Hinweis
   * steht als Platzhalter im Feld (Ticket 346). Im Planmodus beendet "Weiter lernen" daneben den Planmodus.
   */
  const nebenform = (art: "planmodus" | "abweichung") => (
    <form
      className="zug-form"
      onSubmit={(e) => {
        e.preventDefault();
        void antworten(nebenText, null);
      }}
    >
      <Zitatkarten
        zitate={zitate.nebenfrage}
        entfernen={(stelle) => {
          setZitate((alt) => ({ ...alt, nebenfrage: alt.nebenfrage.filter((_, i) => i !== stelle) }));
        }}
      />
      <Bildkarte
        stand={nebenbild}
        entfernen={(stelle) => {
          setBilder((alt) => ({ ...alt, nebenfrage: { ...alt.nebenfrage, bilder: alt.nebenfrage.bilder.filter((_, i) => i !== stelle) } }));
        }}
        grundSchliessen={() => {
          setBilder((alt) => ({ ...alt, nebenfrage: { ...alt.nebenfrage, grund: null } }));
        }}
      />
      <textarea
        aria-label={t(`${art}.eingabe`)}
        placeholder={t(`${art}.text`)}
        rows={2}
        onPaste={(e) => {
          bildEinfuegen(e, gespraech.ohneBilder === true, (neu) => {
            setBilder((alt) => ({ ...alt, nebenfrage: neu(alt.nebenfrage) }));
          });
        }}
        value={nebenEingabe}
        onChange={(e) => {
          setNebenEingabe(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void antworten(nebenText, null);
          }
        }}
      />
      <div className="zug-knoepfe">
        <span className="wachsen" />
        {art === "planmodus" && props.planBeenden && (
          <button type="button" className="neben" onClick={props.planBeenden}>
            {t("planmodus.weiter")}
          </button>
        )}
        <button type="submit" className="haupt">
          {t(art === "planmodus" ? "planmodus.knopf" : "planmodus.senden")}
        </button>
      </div>
    </form>
  );
  const nebenfrageform = nebenfrageMoeglich ? (
    <Nebenfrageform
      key={turnyWeg?.weg === "nebenfrage" ? turnyWeg.nr : 0}
      sessionId={props.sessionId}
      text={turnyWeg?.weg === "nebenfrage" ? turnyWeg.text : ""}
      zitate={zitate.nebenfrage}
      zitateSetzen={(neu) => {
        setZitate((alt) => ({ ...alt, nebenfrage: neu(alt.nebenfrage) }));
      }}
      bild={nebenbild}
      bildSetzen={(neu) => {
        setBilder((alt) => ({ ...alt, nebenfrage: neu(alt.nebenfrage) }));
      }}
      ohneBilder={gespraech.ohneBilder === true}
      laufend={nebenLaufend}
      laufendSetzen={setNebenLaufend}
      geschickt={laden}
      abbruch={nebenAbbruch}
      abgebrochen={ladenNachAbbruch}
    />
  ) : null;
  // Ticket 321: der Inhalt der Karte. Sie zeigt, was seit der Nachricht an dieser Stelle geschah.
  const seit = gespraech.nachrichten.find((n) => n.id === karte?.anker)?.zeitpunkt ?? "";
  const turnyLaeuft = laufend && (
    <div aria-live="polite">
      {/* Ticket 77: "Turny schreibt …" klappt die Arbeitsschritte auf, solange Turny antwortet, auch neben seinem Text. */}
      {laufend.zeichnet && !sichtbarerTeil(laufend.turny) && <Zeichnetkarte />}
      {(laufend.schritte.length > 0 || (!laufend.zeichnet && !sichtbarerTeil(laufend.turny))) && (
        <Arbeitsschritte schritte={laufend.schritte} laufend dokumente={gespraech.dokumente} />
      )}
      {sichtbarerTeil(laufend.turny) && (
        <Turnytext text={laufend.turny} kategorie={null} fundstellen={[]} dokumente={gespraech.dokumente} oeffnen={belegOeffnen} />
      )}
    </div>
  );
  const karteninhalt = (
    <>
      {(gespraech.nebenfragen ?? [])
        .filter((n) => (n.zeitpunkt ?? "") > seit)
        .map((n) => (
          <Nebenfrageblock key={n.id} nebenfrage={n} turnytext={nebenTurnytext} />
        ))}
      {nebenLaufend && (
        <>
          <Nebenzeile wer="du" text={nebenLaufend.eigene} zitate={nebenLaufend.zitate} bilder={nebenLaufend.bilder} />
          <Nebenzeile wer="turny" text={sichtbarerTeil(nebenLaufend.turny) ? nebenTurnytext(nebenLaufend.turny) : t(nebenLaufend.zeichnet ? "diagramm.zeichnet_gerade" : "schritt.schreibt")} laeuft />
        </>
      )}
      {nebenfrageform}
    </>
  );

  // Ticket 554, entschieden am 27.12.2026 vom Gründer: Planwünsche und Gespräche über die Motivation stehen im Verlauf an
  // ihrer Stelle, als grauer Block, den Turny beim Lernen nicht liest. Was aufeinander folgt, ist ein Block.
  type Block = { neben: Neben; nachrichten: SessionNachricht[] };
  const abschnitte: (Block | { neben: null; nachricht: SessionNachricht })[] = [];
  const blockAmEnde = (art: Neben): Block => {
    const letzter = abschnitte.at(-1);
    if (letzter?.neben === art) return letzter;
    const neu: Block = { neben: art, nachrichten: [] };
    abschnitte.push(neu);
    return neu;
  };
  for (const n of nachrichten) {
    if (n.neben) blockAmEnde(n.neben).nachrichten.push(n);
    else abschnitte.push({ neben: null, nachricht: n });
  }
  // Das Eingabefeld steht im letzten Block. Gibt es dort noch keinen, etwa nach "Plan ändern", entsteht er leer.
  const feldArt = props.planmodus ? "plan" : abweichungLaeuft ? "abweichung" : null;
  if (feldArt && !gespraech.abschluss) blockAmEnde(feldArt);
  const juengsterBlock = abschnitte.filter((a) => a.neben !== null).at(-1);
  const nebenblock = (block: Block, amEnde: boolean) => {
    const schluessel = block.nachrichten[0]?.id ?? "neu";
    const schreibt = amEnde && laufend?.neben === true;
    return (
      <Nebenblock
        key={schluessel}
        art={block.neben}
        offen={schreibt || (geklappt[schluessel] ?? block === juengsterBlock)}
        klappen={(offen) => {
          setGeklappt((alt) => ({ ...alt, [schluessel]: offen }));
        }}
        zugeklappt={block.nachrichten.filter((n) => n.planGeaendert).slice(-1).map((n) => <Fragment key={n.id}>{planaenderungszeile(n)}</Fragment>)}
      >
        {block.nachrichten.length === 0 && block.neben === "plan" && <p className="nebenblock-frage">{t("planmodus.frage")}</p>}
        {block.nachrichten.map((n) => {
          const grobfrage = gespraech.grobfragen.find((g) => g.nachrichtId === n.id);
          return (
            <Fragment key={n.id}>
              {zeigen(n)}
              {grobfrage && (
                <Grobfragekarte
                  sessionId={props.sessionId}
                  grobfrage={grobfrage}
                  gesperrt={laufend !== null}
                  weiter={laden}
                  schliessen={() => void grobfrageSchliessen(n.id)}
                  antworten={(text, vermutung) => void antworten(text, null, undefined, [], vermutung === null ? null : { vermutung })}
                />
              )}
            </Fragment>
          );
        })}
        {schreibt && turnyLaeuft}
        {/* Ist "Frage" gesperrt, fehlt dort das Viereck zum Abbrechen. */}
        {schreibt && gesperrt && (
          <div className="zug-knoepfe">
            <span className="wachsen" />
            <button
              type="button"
              className="senden-knopf einzeln abbrechen-knopf"
              title={t("schritt.abbrechen")}
              aria-label={t("schritt.abbrechen")}
              onClick={() => hauptAbbruch.current?.abort()}
            >
              <span className="abbrechen-viereck" />
            </button>
          </div>
        )}
        {amEnde && !laufend && feldArt === block.neben && nebenform(feldArt === "plan" ? "planmodus" : "abweichung")}
      </Nebenblock>
    );
  };
  return (
    <EvidenzKontext value={evidenzOeffnen}>
    <AnstreichKontext value={anstreichen}>
    {/* Ticket 493: Daran erkennt die Demo, dass die Person "Abschliessen" bestätigt hat. */}
    <div className="schritt" data-abschliessen={abschliessenNr > 0 ? "" : undefined}>
      <div className="schritt-links">
        {props.kopf}
        <div className="schritt-gespraech">
          <Randleiste nachrichten={hauptnachrichten} />
          <section ref={verlauf.rahmen} className="schritt-verlauf" aria-label={t("schritt.gespraech")}>
            {/* Ticket 321: Die Nachricht, an der die Nebenfrage entstand, ist grün umrandet. */}
            {abschnitte.map((a) =>
              a.neben ? (
                nebenblock(a, a === abschnitte.at(-1))
              ) : a.nachricht.id === marke ? (
                <div key={a.nachricht.id} ref={setMarkeElement} className="nachricht-marke">
                  {zeigen(a.nachricht)}
                </div>
              ) : (
                zeigen(a.nachricht)
              ),
            )}
            {gespraech.abschluss && (
              <Nacherzaehlungszeile abschluss={gespraech.abschluss} />
            )}
            {gespraech.abschluss?.rueckmeldung && (
              <Rueckmeldungskarte rueckmeldung={gespraech.abschluss.rueckmeldung} />
            )}
            {laufend && !laufend.neben && turnyLaeuft}
            {karte && (
              <Nebenkarte
                titel={t("nebenfrage.titel")}
                anker={karte.anker !== null && karte.anker === marke ? markeElement : null}
                schliessen={karteSchliessen}
                beiEscape={karteEscape}
                anheften={karteAnheften}
              >
                {karteninhalt}
              </Nebenkarte>
            )}
            <AnsEndeKnopf sichtbar={!verlauf.amEnde} ansEnde={verlauf.ansEnde} />
          </section>
          <Anstreichleiste />
        </div>
      </div>
      <aside ref={seite} className={`schritt-seite${neben === "gross" ? " neben-gross" : ""}`}>
        <Breitengriff />
        <div className="schritt-reiter" role="tablist" aria-label={t("schritt.reiter")}>
          {(["antwort", "viewer", "plan"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={reiter === r}
              className={reiter === r ? "an" : ""}
              onClick={() => {
                setReiter(r);
                // Ticket 222: Das grosse Nebenfenster deckt den Reiter zu. Wer einen Reiter wählt, will ihn sehen.
                if (neben === "gross") nebenSetzen("normal");
              }}
            >
              <Icon name={REITER_ICON[r]} groesse={17} />
              {t(REITER_NAME[r])}
            </button>
          ))}
          <span className="wachsen" />
          {kontext && <Fuellstand tokens={kontext.tokens} grenze={kontext.grenze} />}
        </div>
        {zitatMeldung !== null && (
          <p className="zitat-meldung klein" role="status">
            {zitatMeldung}
          </p>
        )}
        <Nebenfenster
          groesse={neben}
          setzen={nebenSetzen}
          // Ticket 321: Wartet Turny in der Karte, öffnet der Hinweis die Karte wieder.
          wartet={schliessenGibtFrei && karte === null}
          oeffnen={() => {
            if (wartetNeben?.startsWith("neben-")) karteOeffnen();
            else nebenSetzen("normal");
          }}
          rahmen={nebenVerlauf.rahmen}
          // Ticket 321: Was in der Karte steht, steht nicht zugleich im Nebenfenster.
          fuss={karte ? null : nebenfrageform}
        >
          {nebenLeer && <p className="klein leise">{t("neben.leer")}</p>}
          {nebeneintraege.map((e, i) => (
            <Fragment key={e.schluessel}>
              {e.art !== nebeneintraege[i - 1]?.art && <Nebenmarke art={e.art} />}
              {e.inhalt}
            </Fragment>
          ))}
          {nebenLaufend && !karte && (
            <>
              {letzteNebenart !== "nebenfrage" && <Nebenmarke art="nebenfrage" />}
              <Nebenzeile wer="du" text={nebenLaufend.eigene} zitate={nebenLaufend.zitate} bilder={nebenLaufend.bilder} />
              <Nebenzeile wer="turny" text={sichtbarerTeil(nebenLaufend.turny) ? nebenTurnytext(nebenLaufend.turny) : t(nebenLaufend.zeichnet ? "diagramm.zeichnet_gerade" : "schritt.schreibt")} laeuft />
            </>
          )}
          <Zwischenfragekarte sessionId={props.sessionId} wartet={laufend !== null} melden={setZwischen} />
          <AnsEndeKnopf sichtbar={!nebenVerlauf.amEnde} ansEnde={nebenVerlauf.ansEnde} />
        </Nebenfenster>
        {reiter === "antwort" ? (
          <div className="zug" role="tabpanel">
            {!frage && !gespraech.abschluss && !gesperrt && <p className="leise">{t("schritt.kein_schritt")}</p>}
            {!frage && gespraech.abschluss && !laufend && (
              <Abschlusszug
                sessionId={props.sessionId}
                abschluss={gespraech.abschluss}
                schritte={props.schritte ?? []}
                weiter={laden}
                ohneBilder={gespraech.ohneBilder === true}
                zurUebersicht={props.zurUebersicht}
              />
            )}
            {props.frei &&
              !gesperrt &&
              (laufend ? (
                <p className="leise">{t("schritt.schreibt")}</p>
              ) : (
                <form
                  className="zug-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void antworten(eingabeText, null);
                  }}
                >
                  <p className="zug-frage">{t("frei.text")}</p>
                  {zitatkarten}
                  <textarea
                    aria-label={t("frei.eingabe")}
                    placeholder={t("frei.eingabe")}
                    rows={3}
                    onPaste={bildHineinkopieren}
                    value={eingabe}
                    onChange={(e) => {
                      setEingabe(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void antworten(eingabeText, null);
                      }
                    }}
                  />
                  <div className="zug-knoepfe">
                    {zugKnoepfe}
                    <span className="wachsen" />
                    <button type="submit" className="haupt">
                      {t("planmodus.senden")}
                    </button>
                  </div>
                </form>
              ))}
            {frage && !props.planmodus && !props.frei && (
              <>
                <span className="zug-format">
                  {frage.eigenschaften?.map((e) => (
                    <span key={e} className="plakette">
                      {t(`schritt.eigenschaft.${e}`)}
                    </span>
                  ))}
                  {frage.lesezeichen && !laufend && (
                    <Lesezeichen key={frage.lesezeichen.versuchId} versuchId={frage.lesezeichen.versuchId} gesetzt={frage.lesezeichen.gesetzt} />
                  )}
                </span>
                {mitXp && !laufend && !gesperrt && props.countdown != null && (
                  <Sanduhr key={frage.text} sekunden={props.countdown} />
                )}
                <p className="zug-frage">{laufend ? "" : frage.text}</p>
                {optionen && !laufend && !gesperrt && (
                  <div className="zug-optionen" role="group" aria-label={t("schritt.optionen")}>
                    {optionen.map((o, i) => (
                      <button
                        key={i}
                        type="button"
                        className={`zug-option${option === i ? " an" : ""}`}
                        aria-pressed={option === i}
                        onClick={() => {
                          setOption(i);
                          setDenkwegFehlt(false);
                        }}
                      >
                        <span className="zug-option-buchstabe">{optionBuchstabe(i)}</span> <span className="wachsen">{o}</span>
                      </button>
                    ))}
                  </div>
                )}
                {gesperrt ? null : laufend ? (
                  <div className="zug-laeuft">
                    <p className="leise">{t("schritt.schreibt")}</p>
                    <button
                      type="button"
                      className="senden-knopf einzeln abbrechen-knopf"
                      title={t("schritt.abbrechen")}
                      aria-label={t("schritt.abbrechen")}
                      onClick={() => hauptAbbruch.current?.abort()}
                    >
                      <span className="abbrechen-viereck" />
                    </button>
                  </div>
                ) : (
                  <form className="zug-form" onSubmit={absenden}>
                    <Sicherheitsregler
                      stufe={stufe}
                      hinweis={stufeFehlt && stufe === null}
                      waehlen={(s) => {
                        setStufe(s);
                        setStufeFehlt(false);
                      }}
                      weissNicht={() => void antworten(eingabe.trim() || t("schritt.weiss_nicht"), null, optionen ? null : undefined)}
                      neben={
                        <button
                          type="button"
                          className="zug-weiter"
                          title={t("ueberspringen.knopf_hilfe")}
                          aria-label={t("ueberspringen.knopf")}
                          aria-expanded={ueberspringen}
                          onClick={() => {
                            setUeberspringen(true);
                          }}
                        >
                          <Icon name="skip_next" groesse={20} />
                        </button>
                      }
                    />
                    {zitatkarten}
                    {/* Ticket 313: Ein Rahmen um Textfeld und Knöpfe, wie bei Claude. */}
                    <div className="eingabe-rahmen">
                    <textarea
                      aria-label={t(optionen ? "schritt.denkweg" : "schritt.eingabe")}
                      placeholder={t(
                        optionen ? (option === null ? "schritt.option_pflicht" : "schritt.denkweg") : "schritt.eingabe",
                      )}
                      disabled={optionen !== null && option === null}
                      rows={4}
                      onPaste={bildHineinkopieren}
                      value={eingabe}
                      onChange={(e) => {
                        setEingabe(e.target.value);
                        setDenkwegFehlt(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) absenden(e);
                      }}
                    />
                    <div className="zug-knoepfe">
                      <span className="quellen-anker" ref={hinzuAnker}>
                      <button
                        type="button"
                        className="zug-rund"
                        title={t("skizze.hinzufuegen_hilfe")}
                        aria-label={t("skizze.hinzufuegen")}
                        aria-haspopup="menu"
                        aria-expanded={hinzuMenue}
                        disabled={optionen !== null && option === null}
                        onClick={() => {
                          setHinzuMenue(!hinzuMenue);
                        }}
                      >
                        <Icon name="add" groesse={20} />
                      </button>
                      {hinzuMenue && (
                        // Ticket 313: ein Fenster über dem Plus, wie "Im Kontext der Session", statt des Menüs.
                        <div className="quellen-liste hinzu-fenster" role="menu" aria-label={t("skizze.hinzufuegen")}>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setHinzuMenue(false);
                              if (gespraech.ohneBilder) ohneModellMelden();
                              else skizzeZeichnen();
                            }}
                          >
                            <Icon name="draw" groesse={18} className="menue-symbol" />
                            {t("skizze.zeichnen")}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setHinzuMenue(false);
                              if (gespraech.ohneBilder) ohneModellMelden();
                              else setHandyfoto(anhangZiel());
                            }}
                          >
                            <Icon name="mobile_camera" groesse={18} className="menue-symbol" />
                            {t("handyfoto.titel")}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setHinzuMenue(false);
                              leistensuche("", { sessionId: props.sessionId, geaendert: setKontext });
                            }}
                          >
                            <Icon name="description" groesse={18} className="menue-symbol" />
                            {t("kontext.hinzufuegen")}
                          </button>
                        </div>
                      )}
                      </span>
                      <Mikrofon
                        gesperrt={optionen !== null && option === null}
                        beiText={(text) => {
                          setEingabe((bisher) => anhaengen(bisher, text));
                          setDenkwegFehlt(false);
                        }}
                      />
                      <span className="wachsen" />
                      {/* Wie im Mockup: "Turny fragen" und "Antworten" zusammen in einer dunklen Pille. */}
                      <span className="senden-gruppe">
                        <TurnyFragenPfeil waehlen={(weg) => { turnyFragen(weg); }} />
                        <button
                          className="senden-knopf"
                          type="submit"
                          title={t(nurStufeFehlt ? "schritt.sicherheit_hinweis" : "schritt.senden")}
                          aria-label={t("schritt.senden")}
                          disabled={eingabeText === "" && (!optionen || option === null)}
                          aria-disabled={nurStufeFehlt || undefined}
                        >
                          <Icon name="arrow_upward" groesse={20} />
                        </button>
                      </span>
                    </div>
                    </div>
                    {/* Ticket 335, entschieden am 21.12.2026 vom Gründer: Im Rahmen stehen nur Plus, Mikrofon und Senden.
                        "Session anpassen" und "Im Kontext der Session" stehen darunter. */}
                    <div className="zug-knoepfe zug-knoepfe-aussen">{zugKnoepfe}</div>
                    {denkwegFehlt && (
                      <span className="klein leise" role="status">
                        {t("schritt.denkweg_pflicht")}
                      </span>
                    )}
                    {ueberspringen && (
                      <Ueberspringwahl
                        abschicken={(gruende, anderer) => void ueberspringenAbschicken(gruende, anderer)}
                        zurueck={() => {
                          setUeberspringen(false);
                        }}
                      />
                    )}
                  </form>
                )}
                {turnyWeg?.weg === "diagramm" && !gesperrt && (
                  <Visualisierungsauswahl
                    key={turnyWeg.nr}
                    sessionId={props.sessionId}
                    text={turnyWeg.text}
                    sofort={turnyWeg.zeichnen}
                    schritt={props.schritt ?? null}
                    erzeugen={(d) => void diagrammErzeugen(d)}
                    schliessen={() => {
                      setTurnyWeg(null);
                    }}
                  />
                )}
              </>
            )}
            {gesperrt && (
              <div className="neben-sperre" role="status">
                {t(schliessenGibtFrei ? "neben.sperre_schliessbar" : "neben.sperre")}
              </div>
            )}
            {!eingabefeld && <div className="zug-knoepfe">{zugKnoepfe}</div>}
            {pausiertBis !== null && (
              <p className="hinweis turny-gesperrt" role="status">
                {t("turny.pausiert", {
                  bis: new Intl.DateTimeFormat(sprache, { dateStyle: "full", timeStyle: "short" }).format(new Date(pausiertBis)),
                })}
              </p>
            )}
            {fehler && (
              <Fehlermeldung
                text={t(fehler === true ? "turny.fehler" : `turny.${fehler}`)}
                meldbar={fehler === true || fehler === "sprung_gescheitert"}
                {...(fehler === "kein_schluessel" ? { klasse: "turny-gesperrt" } : {})}
              >
                {fehler === "diagramm_unbrauchbar" && (
                  <NochmalZeichnen
                    klick={() => {
                      if (letztesDiagramm.current) void diagrammErzeugen(letztesDiagramm.current);
                      else {
                        setFehler(false);
                        turnyFragen("diagramm");
                      }
                    }}
                  />
                )}
              </Fehlermeldung>
            )}
          </div>
        ) : reiter === "plan" ? (
          props.plan
        ) : (
          <Viewer
            sessionId={props.sessionId}
            zustand={viewer}
            kontext={kontext}
            geaendert={setKontext}
            mitschrift={{
              sessionId: props.sessionId,
              mitschrift,
              aendern: mitschriftSpeichern,
              setzen: setMitschrift,
              zurueck: () => void mitschriftEinenZurueck(),
              ordnen: { starten: mitschriftOrdnen, oeffnen: ordnenOeffnen },
              ...(kontext
                ? {
                    lesen: { an: kontext.mitschriftAn, setzen: mitschriftLesenSetzen },
                  }
                : {}),
            }}
          />
        )}
      </aside>
      {handyfoto && (
        <FotoVomHandy
          sessionId={props.sessionId}
          angekommen={(fotos) => {
            void bilderAnhaengen(fotos, (neu) => {
              setBilder((alt) => ({ ...alt, [handyfoto]: neu(alt[handyfoto]) }));
            });
          }}
          schliessen={() => {
            setHandyfoto(null);
          }}
        />
      )}
      {editor && (
        <Skizzeneditor
          // Ticket 135: Wählt die Person eine frühere Skizze, beginnt der Editor neu mit ihr als Vorlage.
          key={editor.vorlage ? "vorlage" : "leer"}
          vorlage={editor.vorlage}
          fruehere={{ skizzen: fruehere, waehlen: (id) => void skizzeBearbeiten(id) }}
          gesendet={skizzeAnhaengen}
          abbrechen={() => {
            setEditor(null);
          }}
        />
      )}
    </div>
    </AnstreichKontext>
    </EvidenzKontext>
  );
}

export type Oeffnen = (dokument: BelegDokument, beleg: Beleg, bereich?: Zeichenbereich) => void;

const REITER_NAME = {
  antwort: "schritt.reiter.antwort",
  viewer: "schritt.reiter.viewer",
  plan: "schritt.reiter.plan",
} as const;

/** Ticket 243: Sprechblase und Auge vor den Reitern, vom Nutzer gewünscht. Der Plan trägt sein Symbol der Themenseite. */
const REITER_ICON = { antwort: "chat_bubble", viewer: "visibility", plan: "account_tree" } as const;

/** Ob Turnys Text schon etwas fürs Gespräch enthält: eine Aussage oder einen Hinweis. */
function sichtbarerTeil(text: string): boolean {
  const z = antwortZerlegen(text);
  return z.abschnitte.length > 0 || z.hinweis !== undefined || z.diagramme !== undefined || z.zeichnet === true || z.fachzeichen !== undefined;
}

/**
 * Countdown pro Frage, Ticket 37: startet, wenn die Frage erscheint, und zeigt die übrige Zeit an einer Sanduhr. Bei 0
 * wird er rot. Die Person kann weiter antworten, der Server vermerkt dann "Zeit abgelaufen" und halbiert die XP.
 */
function Sanduhr(props: { sekunden: number }) {
  const t = useT();
  const [rest, setRest] = useState(props.sekunden);
  const ab = rest <= 0;
  useEffect(() => {
    if (ab) return;
    const takt = window.setInterval(() => {
      setRest((r) => Math.max(0, r - 1));
    }, 1000);
    return () => {
      window.clearInterval(takt);
    };
  }, [ab]);
  const titel = t(ab ? "countdown.abgelaufen" : "countdown.laeuft");
  return (
    <span className={ab ? "sanduhr ab" : "sanduhr"} role="timer" aria-label={titel} title={titel}>
      <Icon name="hourglass_bottom" groesse={15} />
      {`${String(Math.floor(rest / 60)).padStart(2, "0")}:${String(rest % 60).padStart(2, "0")}`}
    </span>
  );
}

/**
 * Ticket 36: "Unter Skizzen speichern" an einer Skizze aus einer Antwort, Beschriftung wie im Mockup. Legt eine Kopie
 * unter Inhalte, Skizzen ab; nur die Kopie erscheint nach "/" in Notizen. Die Skizze der Antwort bleibt unverändert.
 * Ticket 157: Ein Klick auf "Unter Skizzen gespeichert" entfernt die Kopie wieder.
 */
function UnterSkizzenSpeichern(props: { skizzeId: string; gespeichert: boolean }) {
  const t = useT();
  const u = useSpeicherUmschalter<true>(
    props.gespeichert ? true : null,
    async () => {
      const e = await skizzeUnterSkizzenSpeichern(props.skizzeId);
      return e.ok ? { ok: true, wert: true } : e;
    },
    (bestaetigt) => skizzeUnterSkizzenZuruecknehmen(props.skizzeId, bestaetigt),
  );
  return (
    <>
      {u.gespeichert ? (
        <button
          type="button"
          className="skizze-gespeichert"
          aria-pressed="true"
          title={t("speichern.zuruecknehmen")}
          disabled={u.laeuft}
          onClick={() => {
            u.aus(false);
          }}
        >
          <Icon name="bookmark_added" groesse={15} />
          {t("skizze.unter_skizzen_gespeichert")}
        </button>
      ) : (
        <button type="button" className="neben klein-knopf" aria-pressed="false" disabled={u.laeuft} onClick={u.an}>
          {t("skizze.unter_skizzen_speichern")}
        </button>
      )}
      {u.fehler && <Fehlermeldung als="span" text={t(u.fehler === "speichern" ? "skizze.fehler" : "speichern.zuruecknehmen_fehler")} />}
      {u.warnung && (
        <ZuruecknehmenFrage
          text={t(u.warnung === "in_notiz" ? "skizze.zuruecknehmen_in_notiz" : "skizze.zuruecknehmen_frage")}
          laeuft={u.laeuft}
          abbrechen={u.abbrechen}
          loeschen={() => {
            u.aus(true);
          }}
        />
      )}
    </>
  );
}

function Nachricht(props: {
  nachricht: SessionNachricht;
  /** Die Kategorie des Hinweises in der Nachricht, wie der Server sie zählt. null: keiner gezählt. */
  kategorie: HinweisKategorie | null;
  dokumente: BelegDokument[];
  oeffnen: Oeffnen;
  /** Ticket 24: öffnet eine Skizze im Editor. null: Gerade geht nichts ab, Bearbeiten ist aus. */
  bearbeiten: ((skizzeId: string) => void) | null;
  /** Ticket 28: "In die Mitschrift" unter einer Antwort von Turny. Ticket 186: mit der Wahl des Wegs. null: ohne Knopf. */
  mitschrift: { drin: boolean; laeuft: boolean; eintragen: (weg: MitschriftWeg) => void; ansehen: () => void } | null;
}) {
  const t = useT();
  const n = props.nachricht;
  const bearbeiten = props.bearbeiten;
  const meldenOeffnen = useMelden();
  /** Ticket 186: Die zwei Wege in die Mitschrift stehen offen neben dem Knopf. */
  const [wegeOffen, setWegeOffen] = useState(false);
  // Ticket 23: Das Überspringen steht als Zeile im Gespräch wie die Systemzeilen im Mockup.
  if (n.uebersprungen) return <p className="schritt-zeile">{`${n.text} · ${t("ueberspringen.zaehlt_nicht")}`}</p>;
  if (n.rolle === "person") {
    return (
      <div className="schritt-du">
        <div className="schritt-du-kopf">
          <span className="wer">{t("schritt.du")}</span>
          {n.sicherheit !== null && <span className="sicher">{t("schritt.sicher", { n: String(n.sicherheit) })}</span>}
          {n.zeitAbgelaufen && <span className="zeit-abgelaufen">{t("countdown.vermerk")}</span>}
        </div>
        {n.skizzeId && (
            <button
              type="button"
              className="skizze-bild"
              title={t("skizze.klicken")}
              disabled={!bearbeiten}
              onClick={() => {
                if (n.skizzeId) bearbeiten?.(n.skizzeId);
              }}
            >
              <img src={skizzeBildAdresse(n.skizzeId)} alt={t("skizze.bild")} />
            </button>
        )}
        {n.weitereSkizzen?.map((id) => (
          <button
            key={id}
            type="button"
            className="skizze-bild"
            title={t("skizze.klicken")}
            disabled={!bearbeiten}
            onClick={() => {
              bearbeiten?.(id);
            }}
          >
            <img src={skizzeBildAdresse(id)} alt={t("skizze.bild")} />
          </button>
        ))}
        <Zitate zitate={n.zitate} />
        <p data-anstreichbar="du">{n.text}</p>
        {n.skizzeId && (
          <div className="skizze-knoepfe">
            {bearbeiten && (
              <button
                type="button"
                className="neben klein-knopf"
                onClick={() => {
                  if (n.skizzeId) bearbeiten(n.skizzeId);
                }}
              >
                <Icon name="edit" groesse={15} />
                {t("skizze.bearbeiten")}
              </button>
            )}
            <UnterSkizzenSpeichern skizzeId={n.skizzeId} gespeichert={n.gespeichert === true} />
          </div>
        )}
      </div>
    );
  }
  // Ticket 77: Turnys Arbeitsschritte hinter einer eingeklappten Zeile an der Antwort.
  const schritte = <Arbeitsschritte schritte={n.arbeitsschritte ?? []} laufend={false} dokumente={props.dokumente} />;
  // Die Frage selbst steht im Bereich "Frage". Eine Nachricht nur mit Frage zeigt das Gespräch darum nicht,
  // nur ihre Arbeitsschritte.
  if (!sichtbarerTeil(n.text)) return schritte;
  const m = props.mitschrift;
  // Ticket 104: Ein Diagramm bleibt ein Diagramm. "Speichern" legt es unter Diagramme ab statt als Notiz (Ticket 152).
  const mitDiagramm = (antwortZerlegen(n.text).diagramme ?? []).length > 0;
  return (
    <>
      <Turnytext
        text={n.text}
        kategorie={props.kategorie}
        fundstellen={n.fundstellen ?? []}
        dokumente={props.dokumente}
        oeffnen={props.oeffnen}
      />
      {schritte}
      <div className="schritt-turny-knoepfe">
        {m &&
          (m.drin ? (
            <button type="button" className="text-knopf gruen" title={t("mitschrift.ansehen")} onClick={m.ansehen}>
              <Icon name="check" groesse={15} />
              {t("mitschrift.drin")}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="text-knopf gruen"
                disabled={m.laeuft}
                aria-expanded={wegeOffen}
                onClick={() => {
                  setWegeOffen(!wegeOffen);
                }}
              >
                {/* Ticket 338: dasselbe Symbol wie "In die Mitschrift" beim Anstreichen. */}
                <Icon name="edit_note" groesse={15} />
                {t(m.laeuft ? "mitschrift.schreibt" : "mitschrift.hinein")}
              </button>
              {wegeOffen && !m.laeuft && (
                <MitschriftWege
                  klasse="text-knopf mitschrift-weg"
                  laeuft={false}
                  waehlen={(weg) => {
                    setWegeOffen(false);
                    m.eintragen(weg);
                  }}
                />
              )}
            </>
          ))}
        {/* Ticket 186: Text geht in die Mitschrift, "Speichern" als Notiz entfällt. Wer eine Antwort früher gespeichert hat, kann das hier noch zurücknehmen. */}
        {mitDiagramm ? (
          <DiagrammeSpeichern nachrichtId={n.id} gespeichert={n.gespeichert === true} />
        ) : (
          n.gespeichert === true && <AlsNotizSpeichern nachrichtId={n.id} gespeichert={{ thema: n.gespeichertImThema ?? null }} />
        )}
        {/* Ticket 72: das Fähnchen "Melden". Es öffnet das Feedback-Fenster, die Session läuft weiter. */}
        <button
          type="button"
          className="text-knopf fahne"
          title={t("melden.fahne")}
          aria-label={t("melden.fahne")}
          onClick={() => {
            meldenOeffnen({ ort: "turny", nachrichtId: n.id });
          }}
        >
          <Icon name="flag" groesse={15} />
        </button>
      </div>
    </>
  );
}

/**
 * Ticket 157: der Knopf "Speichern" unter einer Antwort von Turny in beiden Zuständen. Ungespeichert grau wie "In
 * Sammlung" im Mockup, gespeichert grün mit Häkchen und dem Hinweis, wo es liegt. Ein Klick auf "Gespeichert" nimmt es zurück.
 */
function SpeichernKnopf(props: {
  umschalter: ReturnType<typeof useSpeicherUmschalter<unknown>>;
  /** Titel des ungespeicherten Knopfs, etwa "Unter „Diagramme“ speichern". */
  titel?: string;
  /** Wo das Gespeicherte liegt. Steht neben "Gespeichert". */
  ort: string;
  /** Text der Warnung, wenn die Person das Gespeicherte seither geändert hat. */
  frage: string;
}) {
  const t = useT();
  const u = props.umschalter;
  return (
    <>
      {u.gespeichert ? (
        <>
          <button
            type="button"
            className="text-knopf gruen"
            aria-pressed="true"
            title={t("speichern.zuruecknehmen")}
            disabled={u.laeuft}
            onClick={() => {
              u.aus(false);
            }}
          >
            <Icon name="bookmark_added" groesse={15} />
            {t("notiz.gespeichert")}
          </button>
          <span className="klein leise">{props.ort}</span>
        </>
      ) : (
        <button type="button" className="text-knopf leise-knopf" aria-pressed="false" title={props.titel} disabled={u.laeuft} onClick={u.an}>
          {t("notiz.speichern")}
        </button>
      )}
      {u.fehler && <Fehlermeldung als="span" text={t(u.fehler === "speichern" ? "notiz.speichern_fehler" : "speichern.zuruecknehmen_fehler")} />}
      {u.warnung && (
        <ZuruecknehmenFrage
          text={props.frage}
          laeuft={u.laeuft}
          abbrechen={u.abbrechen}
          loeschen={() => {
            u.aus(true);
          }}
        />
      )}
    </>
  );
}

/**
 * Ticket 104: "Speichern" unter einer Antwort von Turny, im Mockup "In Sammlung" (Ausnahme vom Mockup, Ticket 80). Der
 * Text wird eine eigene Notiz. Danach steht wie im Mockup ein grünes "Gespeichert" da, dazu ein kurzer Hinweis, wo die
 * Notiz liegt. Ticket 157: Ein Klick auf "Gespeichert" entfernt die Notiz wieder.
 */
function AlsNotizSpeichern(props: { nachrichtId: string; gespeichert: { thema: string | null } | null }) {
  const t = useT();
  const u = useSpeicherUmschalter<{ thema: string | null }>(
    props.gespeichert,
    async () => {
      const e = await antwortAlsNotizSpeichern(props.nachrichtId);
      return e.ok ? { ok: true, wert: { thema: e.wert.thema?.name ?? null } } : e;
    },
    (bestaetigt) => antwortNotizZuruecknehmen(props.nachrichtId, bestaetigt),
  );
  const thema = u.gespeichert?.thema ?? null;
  return (
    <SpeichernKnopf
      umschalter={u}
      ort={thema === null ? t("notiz.liegt_nicht_zugeordnet") : t("notiz.liegt_im_thema", { thema })}
      frage={t("notiz.zuruecknehmen_frage")}
    />
  );
}

/**
 * Ticket 152: "Speichern" unter einer Antwort mit Diagramm, im Mockup "In Sammlung" mit dem Titel "Unter „Diagramme“
 * speichern". Danach wie bei der Notiz ein grünes "Gespeichert" und der Hinweis aus dem Mockup. Ticket 157: Ein Klick
 * auf "Gespeichert" entfernt die Diagramme der Antwort wieder.
 */
function DiagrammeSpeichern(props: { nachrichtId: string; gespeichert: boolean }) {
  const t = useT();
  const u = useSpeicherUmschalter<true>(
    props.gespeichert ? true : null,
    async () => {
      const e = await antwortDiagrammeSpeichern(props.nachrichtId);
      return e.ok ? { ok: true, wert: true } : e;
    },
    (bestaetigt) => antwortDiagrammeZuruecknehmen(props.nachrichtId, bestaetigt),
  );
  return (
    <SpeichernKnopf
      umschalter={u}
      titel={t("diagramm.speichern_titel")}
      ort={t("diagramm.gespeichert_unter")}
      frage={t("diagramm.zuruecknehmen_frage")}
    />
  );
}

/** Icon und Farbe pro Urteil wie im Mockup: Haken grün, Dreieck gelb, Kreuz rot. Die Farbe setzt stil.css. */
const URTEIL_ICON: Record<Urteil, IconName> = { vorhanden: "check_circle", fehlt: "change_history", falsch: "cancel" };

/**
 * Die Bewertung einer Antwort auf eine Lernzielfrage, Ticket 16, unter der Antwort wie die Ergebniskarte im Mockup.
 * Der Server liefert sie erst, wenn der Versuch abgeschlossen ist, dann mit Bewertungspunkten, Fundstellen und
 * "Lösung scheint falsch".
 */
function Ergebniskarte(props: { karte: Bewertungskarte; dokumente: BelegDokument[]; oeffnen: Oeffnen }) {
  const t = useT();
  const { xpAnzeigen } = useEinstellungen();
  const k = props.karte;
  const [gemeldet, setGemeldet] = useState(k.loesungGemeldet);
  // Ticket 400: Jede Marke einer Fundstelle bekommt ihren Knopf.
  const belege = k.punkte.flatMap((p) =>
    [...(p.beleg ? [p.beleg] : []), ...(p.weitereBelege ?? [])].flatMap((b) => {
      const dokument = props.dokumente.find((d) => d.kurz === b.dokument);
      const beleg = { dokument: b.dokument, seite: b.seite, zeitmarke: b.zeitmarke };
      return dokument ? [{ dokument, beleg, aussage: p.wortlaut }] : [];
    }),
  );
  const eindeutig = belege.filter(
    (b, i) => belege.findIndex((c) => c.dokument.id === b.dokument.id && c.beleg.seite === b.beleg.seite && c.beleg.zeitmarke === b.beleg.zeitmarke) === i,
  );

  const meldenOeffnen = useMelden();

  // Ticket 72: Die Quellenprüfung startet sofort wie bisher, auch wenn die Person das Fenster danach schliesst.
  async function melden() {
    meldenOeffnen({ ort: "loesung", versuchId: k.versuchId });
    if ((await loesungFalschMelden(k.versuchId)).ok) setGemeldet(true);
  }

  return (
    <div className={`ergebnis ergebnis-${k.ergebnis}`} role="group" aria-label={t("bewertung.titel")}>
      <div className="ergebnis-kopf">
        <span className="ergebnis-wort">{t(`bewertung.ergebnis.${k.ergebnis}`)}</span>
        <span className={`stand stand-${k.stand}`}>{t(`stand.${k.stand}`)}</span>
        {k.fehlvorstellung && <span className="stand stand-wrong">{t("bewertung.fehlvorstellung")}</span>}
        {k.wackelig && <span className="stand stand-hinted">{t("bewertung.wackelig")}</span>}
        <span className="wachsen" />
        {k.lesezeichen !== undefined && <Lesezeichen versuchId={k.versuchId} gesetzt={k.lesezeichen} />}
        {xpAnzeigen && <span className="ergebnis-xp">{t("bewertung.xp", { n: String(k.xp) })}</span>}
      </div>
      <span className="ergebnis-titel">{t("bewertung.punkte")}</span>
      {k.option && <Optionszeile {...k.option} />}
      {k.punkte.map((p) => (
        <div key={p.nr} className="ergebnis-punkt">
          {p.urteil && (
            <Icon name={URTEIL_ICON[p.urteil]} groesse={17} className={`urteil-${p.urteil}`} />
          )}
          <span className="wachsen">{p.wortlaut}</span>
          {p.urteil && <span className="ergebnis-urteil">{t(`urteil.${p.urteil}`)}</span>}
        </div>
      ))}
      <div className="ergebnis-knoepfe">
        {eindeutig.map((b) => (
          <Belegknopf key={`${b.dokument.id}-${String(b.beleg.seite)}-${String(b.beleg.zeitmarke)}`} {...b} oeffnen={props.oeffnen} />
        ))}
        {gemeldet ? (
          <span className="klein leise" role="status">
            {t("bewertung.gemeldet")}
          </span>
        ) : (
          <button type="button" className="ergebnis-melden" onClick={() => void melden()}>
            {t("bewertung.melden")}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Ticket 23: Bei Multiple Choice steht vor den Punkten die richtige Option, mit Urteil zur Wahl der Person: vorhanden,
 * wenn sie sie wählte, sonst falsch. So zeigt das Mockup die Option als ersten Punkt.
 */
function Optionszeile(props: NonNullable<Bewertungskarte["option"]>) {
  const t = useT();
  const urteil: Urteil = props.gewaehlt === props.richtig ? "vorhanden" : "falsch";
  return (
    <div className="ergebnis-punkt">
      <Icon name={URTEIL_ICON[urteil]} groesse={17} className={`urteil-${urteil}`} />
      <span className="wachsen">{`${optionBuchstabe(props.richtig)} · ${props.optionen[props.richtig] ?? ""}`}</span>
      <span className="ergebnis-urteil">{t(`urteil.${urteil}`)}</span>
    </div>
  );
}

/**
 * Die Grobfrage nach einer motivationalen Abweichung, wie im Mockup: drei Knöpfe und "Weiter". Der Code stellt sie ohne
 * Lehrmodell. Ticket 110: Die Person wählt eine Gruppe. Nach "Weiter" stellt Turny an ihrer Stelle die Feinfrage mit
 * seinen Vermutungen als Knöpfen, dem Feld "Etwas anderes" und "Zurück" zur Grobfrage. Nach der Antwort steht dort eine
 * Zeile mit der Wahl.
 */
function Grobfragekarte(props: {
  sessionId: string;
  grobfrage: Grobfrage;
  /** Turny schreibt gerade im Gespräch: Die Knöpfe der Feinfrage ruhen. */
  gesperrt: boolean;
  weiter: () => Promise<void>;
  /** Ticket 297: das Kreuz. Die Grobfrage verschwindet, die Eingabe davor gilt als Antwort auf die offene Frage. */
  schliessen: () => void;
  /** Die Antwort auf die Feinfrage. `vermutung`: die angeklickte Vermutung ab 0, null bei eigenen Worten. */
  antworten: (text: string, vermutung: number | null) => void;
}) {
  const t = useT();
  const [wahl, setWahl] = useState<Grobgruppe | null>(null);
  const [leer, setLeer] = useState(false);
  const [fehler, setFehler] = useState(false);
  /** Turnys Feinfrage, während er sie schreibt. null: Er schreibt nicht. */
  const [schreibt, setSchreibt] = useState<string | null>(null);
  const [eigene, setEigene] = useState("");
  const { gewaehlt, feinfrage, nachrichtId } = props.grobfrage;

  async function absenden() {
    if (wahl === null) {
      setLeer(true);
      return;
    }
    setFehler(false);
    setSchreibt("");
    await gruppeWaehlen(props.sessionId, nachrichtId, { gruppe: wahl }, (ereignis) => {
      if (ereignis.art === "stueck") setSchreibt((bisher) => (bisher ?? "") + ereignis.text);
      else if (ereignis.art === "neu") setSchreibt("");
      else if (ereignis.art === "fehler" || ereignis.art === "pausiert") setFehler(true);
    }).catch(() => {
      setFehler(true);
    });
    await props.weiter();
    setSchreibt(null);
  }

  async function zurueck() {
    const ergebnis = await grobfrageZurueck(props.sessionId, nachrichtId);
    if (!ergebnis.ok) setFehler(true);
    setWahl(null);
    await props.weiter();
  }

  if (schreibt !== null) {
    return (
      <div className="grobfrage" role="group" aria-label={t("feinfrage.titel")}>
        <span className="grobfrage-frage">{schreibt === "" ? t("schritt.schreibt") : schreibt}</span>
      </div>
    );
  }
  if (feinfrage) {
    const eigeneSenden = () => {
      if (eigene.trim() !== "" && !props.gesperrt) props.antworten(eigene.trim(), null);
    };
    return (
      <div className="grobfrage" role="group" aria-label={t("feinfrage.titel")}>
        <span className="grobfrage-frage">{feinfrage.text}</span>
        {feinfrage.vermutungen.map((v, i) => (
          <button
            key={i}
            type="button"
            className="grobfrage-wahl"
            disabled={props.gesperrt}
            onClick={() => {
              props.antworten(v, i);
            }}
          >
            {v}
          </button>
        ))}
        <form
          className="feinfrage-eigene"
          onSubmit={(e) => {
            e.preventDefault();
            eigeneSenden();
          }}
        >
          <input
            type="text"
            aria-label={t("feinfrage.anderes")}
            placeholder={t("feinfrage.anderes")}
            value={eigene}
            onChange={(e) => {
              setEigene(e.target.value);
            }}
          />
          <button type="submit" className="neben" disabled={props.gesperrt || eigene.trim() === ""}>
            {t("planmodus.senden")}
          </button>
        </form>
        {fehler && <Fehlermeldung als="span" text={t("turny.fehler")} />}
        <button type="button" className="feinfrage-zurueck" disabled={props.gesperrt} onClick={() => void zurueck()}>
          {t("feinfrage.zurueck")}
        </button>
      </div>
    );
  }
  if (gewaehlt !== null) {
    return <p className="schritt-zeile">{t("grobfrage.beantwortet", { gruppen: t(`grobfrage.kurz.${gewaehlt}`) })}</p>;
  }

  return (
    <div className="grobfrage" role="group" aria-label={t("grobfrage.titel")}>
      <div className="grobfrage-kopf">
        <span className="grobfrage-titel">{t("grobfrage.titel")}</span>
        <button type="button" className="symbol" disabled={props.gesperrt} onClick={props.schliessen} title={t("grobfrage.schliessen")} aria-label={t("grobfrage.schliessen")}>
          <Icon name="close" groesse={18} />
        </button>
      </div>
      <span className="grobfrage-frage">{t("grobfrage.frage")}</span>
      {grobgruppeSchema.options.map((g) => (
        <button
          key={g}
          type="button"
          className={`grobfrage-wahl${wahl === g ? " an" : ""}`}
          aria-pressed={wahl === g}
          onClick={() => {
            setLeer(false);
            setWahl(g);
          }}
        >
          {t(`grobfrage.${g}`)}
        </button>
      ))}
      {leer && (
        <span className="klein leise" role="status">
          {t("grobfrage.mindestens_eine")}
        </span>
      )}
      {fehler && (
        <Fehlermeldung als="span" text={t("turny.fehler")} />
      )}
      <button type="button" className="grobfrage-weiter" onClick={() => void absenden()}>
        {t("grobfrage.weiter")}
      </button>
    </div>
  );
}

/**
 * Die Wahl der Gründe beim Überspringen, Ticket 23, wie im Mockup: sechs Knöpfe zur Mehrfachauswahl, ein Feld für einen
 * anderen Grund, "Zurück zur Frage" und "Überspringen". Ohne Grund geht nichts ab.
 */
function Ueberspringwahl(props: { abschicken: (gruende: UeberspringGrund[], anderer: string) => void; zurueck: () => void }) {
  const t = useT();
  const [wahl, setWahl] = useState<UeberspringGrund[]>([]);
  const [anderer, setAnderer] = useState("");
  const [leer, setLeer] = useState(false);

  function abschicken() {
    if (wahl.length === 0 && anderer.trim() === "") {
      setLeer(true);
      return;
    }
    // In der Reihenfolge der Liste, wie die Zeile im Gespräch sie nennt.
    props.abschicken(
      ueberspringGrundSchema.options.filter((g) => wahl.includes(g)),
      anderer.trim(),
    );
  }

  return (
    <div className="ueberspringen" role="group" aria-label={t("ueberspringen.titel")}>
      <span className="ueberspringen-titel">{t("ueberspringen.titel")}</span>
      <span className="klein leise">{t("ueberspringen.hilfe")}</span>
      <div className="ueberspringen-gruende">
        {ueberspringGrundSchema.options.map((g) => {
          const an = wahl.includes(g);
          return (
            <button
              key={g}
              type="button"
              className={`ueberspringen-grund${an ? " an" : ""}`}
              aria-pressed={an}
              onClick={() => {
                setLeer(false);
                setWahl(an ? wahl.filter((x) => x !== g) : [...wahl, g]);
              }}
            >
              {t(`ueberspringen.grund.${g}`)}
            </button>
          );
        })}
      </div>
      <input
        aria-label={t("ueberspringen.anderer")}
        placeholder={t("ueberspringen.anderer")}
        value={anderer}
        maxLength={500}
        onChange={(e) => {
          setLeer(false);
          setAnderer(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            abschicken();
          }
        }}
      />
      {leer && (
        <span className="klein leise" role="status">
          {t("ueberspringen.ohne_grund")}
        </span>
      )}
      <div className="ueberspringen-knoepfe">
        <button type="button" className="ueberspringen-zurueck" onClick={props.zurueck}>
          {t("ueberspringen.zurueck")}
        </button>
        <button type="button" className="ueberspringen-los" onClick={abschicken}>
          {t("ueberspringen.knopf")}
        </button>
      </div>
    </div>
  );
}

/**
 * Turnys Text mit einem Knopf hinter jeder belegten Aussage. Ein Beleg auf ein unbekanntes Dokument bleibt ohne Knopf.
 * Weicht die Fundstelle ab, steht hinter dem Knopf das Urteil der Quellenprüfung (Ticket 21), in der Reihenfolge von
 * `belegteAbschnitte`. Der Hinweis steht darunter als eigene Karte wie im Mockup, mit seiner Kategorie: der des
 * Servers, solange der Stream läuft der, die Turny im Tag nennt. Ein Hinweis pro Turn (Ticket 88).
 */
function Turnytext(props: {
  text: string;
  kategorie: HinweisKategorie | null;
  fundstellen: Fundstellenpruefung[];
  dokumente: BelegDokument[];
  oeffnen: Oeffnen;
}) {
  const t = useT();
  const zerlegt = antwortZerlegen(props.text);
  const { abschnitte, hinweis } = zerlegt;
  const kategorie = props.kategorie ?? hinweis?.kategorie ?? null;
  const urteile = new Map(belegteAbschnitte(zerlegt).flatMap((b, i) => {
    const f = props.fundstellen[i];
    return f ? [[b.abschnitt, f] as const] : [];
  }));
  return (
    <>
      {abschnitte.length > 0 && (
        <Abschnitte abschnitte={abschnitte} urteile={urteile} className="schritt-turny" dokumente={props.dokumente} oeffnen={props.oeffnen} />
      )}
      {zerlegt.widerspruch && (
        <Widerspruchskarte widerspruch={zerlegt.widerspruch} urteile={urteile} dokumente={props.dokumente} oeffnen={props.oeffnen} />
      )}
      {zerlegt.diagramme?.map((quelltext, i) => <Diagramm key={i} quelltext={quelltext} />)}
      {zerlegt.zeichnet && <Zeichnetkarte />}
      {zerlegt.fachzeichen?.map((f, i) => <Fachzeichenbild key={i} art={f.art} quelltext={f.quelltext} />)}
      {hinweis && hinweis.abschnitte.length > 0 && (
        <div className="hinweiskarte" role="note" aria-label={t("schritt.hinweis.karte")}>
          <span className="hinweiskarte-titel">
            {kategorie ? t("schritt.hinweis.titel", { kategorie: t(`schritt.hinweis.${kategorie}`) }) : t("schritt.hinweis.karte")}
          </span>
          <Abschnitte
            abschnitte={hinweis.abschnitte}
            urteile={new Map()}
            className="hinweiskarte-text"
            dokumente={props.dokumente}
            oeffnen={props.oeffnen}
          />
        </div>
      )}
    </>
  );
}

function Abschnitte(props: {
  abschnitte: Abschnitt[];
  /** Das Urteil der Quellenprüfung pro Abschnitt mit Beleg. Fehlt es, steht nur der Beleg da. */
  urteile: ReadonlyMap<Abschnitt, Fundstellenpruefung>;
  className: string;
  dokumente: BelegDokument[];
  oeffnen: Oeffnen;
}) {
  const saetze = aussagen(props.abschnitte);
  return (
    <p className={props.className}>
      {props.abschnitte.map((a, i) => {
        const dokument = a.beleg && props.dokumente.find((d) => d.kurz === a.beleg?.dokument);
        const urteil = props.urteile.get(a);
        return (
          <span key={i}>
            {/* Ticket 139: Der Zeilenumbruch aus Turnys Text vor diesem Abschnitt. Der Absatz zeigt ihn, weil er Leerraum erhält. */}
            {"\n".repeat(a.umbruch ?? 0)}
            {a.text}{" "}
            {a.beleg?.dokument === "" && <UnklareStelle />}
            {a.beleg && a.beleg.dokument !== "" && !dokument && <FehlendesDokument />}
            {a.beleg && dokument && (
              <Belegknopf
                dokument={dokument}
                beleg={a.beleg}
                aussage={saetze[i] ?? ""}
                unklar={urteil?.urteil === "stelle_unklar"}
                oeffnen={props.oeffnen}
              />
            )}
            {a.beleg && urteil && <Quellenmarke genannt={a.beleg} pruefung={urteil} dokumente={props.dokumente} oeffnen={props.oeffnen} />}
            {a.modellwissen && <Modellwissenmarke />}
          </span>
        );
      })}
    </p>
  );
}

/** Ticket 22: die Marke hinter einer Aussage, die Turny als Modellwissen kennzeichnet, wie im Mockup. */
function Modellwissenmarke() {
  const t = useT();
  return (
    <span className="quellenmarke" title={t("schritt.modellwissen.titel")}>
      {t("schritt.modellwissen")}
    </span>
  );
}

/**
 * Ticket 22: ein Widerspruch im Material wie im Mockup, beide Fundstellen nebeneinander mit ihrem Wortlaut, darunter
 * Turnys Vorschlag und der Knopf "Externe Evidenz suchen". Ticket 303: Der Knopf öffnet "Dokument hinzufügen" mit
 * aufgeklapptem "Externe Evidenz suchen", ausgefüllt mit Turnys Vorschlag. Gesucht wird erst dort. Die Fundstelle über
 * dem Wortlaut öffnet das Dokument dort, dahinter steht wie im Text das Urteil der Quellenprüfung, wenn sie abweicht.
 */
function Widerspruchskarte(props: {
  widerspruch: Widerspruch;
  urteile: ReadonlyMap<Abschnitt, Fundstellenpruefung>;
  dokumente: BelegDokument[];
  oeffnen: Oeffnen;
}) {
  const t = useT();
  const evidenzOeffnen = useEvidenzOeffnen();
  const { stellen, vorschlag } = props.widerspruch;
  // Wie im Mockup "Skript S. 24 ↔ Vorlesung 3 · 00:04:12": Dokument und Stelle beider Fundstellen.
  const paar = stellen
    .map(({ beleg }) => {
      const name = props.dokumente.find((d) => d.kurz === beleg.dokument)?.dateiname ?? beleg.dokument;
      return beleg.seite !== null ? `${name} S. ${beleg.seite}` : beleg.zeitmarke !== null ? `${name} · ${beleg.zeitmarke}` : name;
    })
    .join(" ↔ ");
  return (
    <div className="widerspruch" role="note" aria-label={t("schritt.widerspruch")}>
      <span className="widerspruch-titel">
        <Icon name="compare_arrows" groesse={16} />
        {t("schritt.widerspruch")}
      </span>
      <div className="widerspruch-stellen">
        {stellen.map((stelle, i) => {
          const dokument = props.dokumente.find((d) => d.kurz === stelle.beleg.dokument);
          const urteil = props.urteile.get(stelle);
          return (
            <div key={i} className="widerspruch-stelle">
              <span className="widerspruch-ort">
                {dokument ? <Fundstellenknopf dokument={dokument} beleg={stelle.beleg} oeffnen={props.oeffnen} /> : <FehlendesDokument />}
                {urteil && <Quellenmarke genannt={stelle.beleg} pruefung={urteil} dokumente={props.dokumente} oeffnen={props.oeffnen} />}
              </span>
              <span className="widerspruch-wortlaut">{stelle.text}</span>
            </div>
          );
        })}
      </div>
      {vorschlag && (
        <span className="widerspruch-vorschlag">
          <strong>{t("schritt.widerspruch.vorschlag")}</strong> {vorschlag}
        </span>
      )}
      {evidenzOeffnen && (
        <button
          type="button"
          className="widerspruch-evidenz"
          onClick={() => {
            evidenzOeffnen({ widerspruch: { paar, vorschlag: vorschlag ?? "", stellen: stellen.map((s) => s.text) } });
          }}
        >
          <Icon name="travel_explore" groesse={17} />
          {t("schritt.externe_evidenz")}
        </button>
      )}
    </div>
  );
}

/**
 * Der Knopf "Stelle unklar", er öffnet nichts (Ticket 132). Ticket 139: Er steht auch hinter einer Kurzform wie [Z6],
 * vor der keine Marke Dokument und Seite nennt.
 */
function UnklareStelle() {
  const t = useT();
  return (
    <button type="button" className="beleg" title={t("schritt.beleg.unklar.titel")} disabled>
      {t("schritt.beleg.unklar")}
    </button>
  );
}

/**
 * Ticket 275: der Beleg eines Dokuments, das es in der Session nicht mehr gibt, weil es endgültig gelöscht ist oder im
 * Papierkorb liegt. Sieht aus wie "Stelle unklar" und öffnet nichts.
 */
function FehlendesDokument() {
  const t = useT();
  return (
    <button type="button" className="beleg" title={t("schritt.beleg.fehlt.titel")} disabled>
      {t("schritt.beleg.fehlt")}
    </button>
  );
}

/**
 * Ticket 22: die Fundstelle über dem Wortlaut in der Karte "Widerspruch im Material", wie im Mockup mit Name des
 * Dokuments ohne Endung und Seite oder Zeitmarke. Ein Klick öffnet das Dokument sofort. Der Wortlaut steht schon in
 * der Karte, deshalb klappt sie nicht auf wie der Beleg im Text (Ticket 126).
 */
function Fundstellenknopf(props: { dokument: BelegDokument; beleg: Beleg; oeffnen: Oeffnen }) {
  const t = useT();
  const name = props.dokument.dateiname.replace(/\.[^.]+$/, "");
  const { seite, zeitmarke } = props.beleg;
  return (
    <button
      type="button"
      className="beleg"
      style={{ background: kuerzelGrund(props.dokument.kurz) }}
      title={t("schritt.widerspruch.fundstelle")}
      onClick={() => {
        props.oeffnen(props.dokument, props.beleg);
      }}
    >
      {seite === null
        ? t("schritt.widerspruch.zeit", { name, zeit: zeitmarke ?? "" })
        : t("schritt.widerspruch.seite", { name, n: String(seite) })}
    </button>
  );
}

/**
 * Das Urteil der Quellenprüfung hinter einem Beleg, nur wenn die Fundstelle abweicht. Gestaltet wie die Marke
 * "Modellwissen, ohne Beleg" im Mockup. "andere Seite" ist ein Knopf und öffnet die Stelle, an der die Aussage steht.
 */
function Quellenmarke(props: { genannt: Beleg; pruefung: Fundstellenpruefung; dokumente: BelegDokument[]; oeffnen: Oeffnen }) {
  const t = useT();
  const { urteil, stelle } = props.pruefung;
  // Ticket 132: Eine unklare Stelle zeigt der Beleg selbst.
  if (urteil === "gestuetzt" || urteil === "stelle_unklar") return null;
  const dokument = stelle && props.dokumente.find((d) => d.kurz === stelle.dokument);
  if (urteil === "nicht_gestuetzt" || !stelle || !dokument) {
    return (
      <span className="quellenmarke" title={t("schritt.quelle.nicht_gestuetzt.titel")}>
        {t("schritt.quelle.nicht_gestuetzt")}
      </span>
    );
  }
  const stelleText = stelle.seite === null ? (stelle.zeitmarke ?? "") : t("schritt.quelle.seite", { n: String(stelle.seite) });
  // Steht die Aussage in einem anderen Dokument, nennt die Marke auch dessen Namen wie der Beleg.
  const ort =
    stelle.dokument === props.genannt.dokument ? stelleText : `${dokument.dateiname.replace(/\.[^.]+$/, "")} · ${stelleText}`;
  return (
    <button
      type="button"
      className="quellenmarke"
      title={t("schritt.quelle.andere_seite.titel")}
      onClick={() => {
        props.oeffnen(dokument, stelle);
      }}
    >
      {t("schritt.quelle.andere_seite", { ort })}
    </button>
  );
}

/**
 * Ein Beleg als Knopf mit Seite oder Zeitmarke, Ticket 126. Ein Klick klappt ihn im Text auf: Dann zeigt er den Namen
 * des Dokuments ohne Endung und den Satz der belegten Stelle aus dem gespeicherten Seitentext. Erst ein Klick auf
 * diesen Ausschnitt öffnet das Dokument im Reiter "Quelle". Ein Klick auf die Seite klappt ihn wieder zu.
 * Ticket 130: Den Satz findet der Server am Zitat aus der Marke, sonst an den Kernwörtern von `aussage`. Er liefert die
 * Stelle als Zeichenbereich mit, den der Ausschnitt im PDF gelb markiert.
 * Ticket 132: Nennt die Marke Zeilen, zeigt der Ausschnitt den Text dieser Zeilen und markiert sie. Gibt es Seite oder
 * Zeilen nicht, heisst der Knopf "Stelle unklar" und öffnet nichts: sofort, wenn die Quellenprüfung es meldet
 * (`unklar`), sonst, sobald der Server die Zeilen nicht findet.
 */
export function Belegknopf(props: {
  dokument: BelegDokument;
  beleg: Beleg;
  aussage: string;
  unklar?: boolean;
  oeffnen: Oeffnen;
  /** Ticket 164: Wort vor der Stelle, auf "Meine Fehler" "Fundstelle" wie im Mockup ("Fundstelle S. 3"). */
  vorsatz?: string;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  /** undefined: noch nicht geladen. null: Laden scheiterte. */
  const [ausschnitt, setAusschnitt] = useState<BelegAusschnitt | null | undefined>(undefined);
  const name = props.dokument.dateiname.replace(/\.[^.]+$/, "");
  const { seite, zeitmarke, zitat = "" } = props.beleg;
  const zeilen = props.beleg.zeilen ? `${String(props.beleg.zeilen.von)}-${String(props.beleg.zeilen.bis)}` : null;
  const { aussage } = props;
  const dokumentId = props.dokument.id;

  useEffect(() => {
    if (!offen || ausschnitt !== undefined) return;
    let aktuell = true;
    void belegAusschnittLaden(dokumentId, { seite, zeitmarke, zeilen, zitat, aussage }).then((ergebnis) => {
      if (aktuell) setAusschnitt(ergebnis.ok ? ergebnis.wert : null);
    });
    return () => {
      aktuell = false;
    };
  }, [offen, ausschnitt, dokumentId, seite, zeitmarke, zeilen, zitat, aussage]);

  if (props.unklar === true || (zeilen !== null && ausschnitt === null)) return <UnklareStelle />;

  const ort = seite === null ? t("schritt.beleg.zeit", { zeit: zeitmarke ?? "" }) : t("schritt.beleg.seite", { n: String(seite) });
  const stelle = props.vorsatz ? `${props.vorsatz} ${ort}` : ort;
  const grund = { background: kuerzelGrund(props.dokument.kurz) };
  const knopf = (
    <button
      type="button"
      className={offen ? "beleg-stelle" : "beleg"}
      style={offen ? undefined : grund}
      title={t(offen ? "schritt.beleg.schliessen" : "schritt.beleg")}
      aria-expanded={offen}
      onClick={() => {
        setOffen(!offen);
      }}
    >
      {stelle}
    </button>
  );
  if (!offen) return knopf;
  return (
    <span className="beleg offen" style={grund}>
      {knopf}
      {" · "}
      <span>{name}</span>
      {" · "}
      <button
        type="button"
        className="beleg-ausschnitt"
        title={t("schritt.beleg.ausschnitt")}
        onClick={() => {
          props.oeffnen(props.dokument, props.beleg, ausschnitt?.bereich);
        }}
      >
        {ausschnitt === undefined
          ? "…"
          : ausschnitt === null || ausschnitt.ausschnitt === ""
            ? t("schritt.beleg.ausschnitt.fehlt")
            : t("schritt.beleg.ausschnitt.text", { text: ausschnitt.ausschnitt })}
      </button>
    </span>
  );
}
