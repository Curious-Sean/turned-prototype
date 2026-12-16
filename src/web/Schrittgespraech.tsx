import { useViewer, Viewer } from "./Viewer";
import { Fuellstand } from "./Kontextschalter";
import { anhaengen, Mikrofon } from "./Mikrofon";
import { useMelden, Fehlermeldung } from "./Meldefenster";
import { Fragment, useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { antwortZerlegen, aussagen, belegteAbschnitte, type Abschnitt, type Beleg, type Widerspruch } from "../shared/antwort";
import type { Zeichenbereich } from "../shared/seitentext";
import {
  SICHERHEITEN,
  arbeitsschrittAnhaengen,
  type Arbeitsschritt,
  grobgruppeSchema,
  type BelegAusschnitt,
  type BelegDokument,
  type DiagrammEingabe,
  type Bewertungskarte,
  type Fundstellenpruefung,
  type Abschluss,
  type Gespraech,
  type Grobfrage,
  type Grobgruppe,
  type HinweisKategorie,
  type Mitschrift,
  type MitschriftAendern,
  type MitschriftWeg,
  type SessionNachricht,
  type Sicherheit,
  type SkizzeKurz,
  type TurnyEreignis,
  type UeberspringGrund,
  type Urteil,
  optionBuchstabe,
  ueberspringGrundSchema,
  type Kontext,
} from "../shared/schemas";
import {
  belegAusschnittLaden,
  diagrammAnfordern,
  frageUeberspringen,
  gespraechLaden,
  zusammenhangStellen,
  grobfrageZurueck,
  gruppeWaehlen,
  nachfrageStellen,
  kontextAendern,
  kontextLaden,
  loesungFalschMelden,
  mitschriftAendern,
  mitschriftEintragen,
  mitschriftLaden,
  mitschriftRueckgaengig,
  mitschriftNeuGruppieren,
  schrittAntworten,
  skizzeBildAdresse,
  skizzeUnterSkizzenSpeichern,
  antwortAlsNotizSpeichern,
  antwortDiagrammeSpeichern,
  antwortDiagrammeZuruecknehmen,
  antwortNotizZuruecknehmen,
  skizzeUnterSkizzenZuruecknehmen,
  sessionSkizzenLaden,
  skizzeLaden,
  sessionAbschliessen,
} from "./api";
import { useAttrappe } from "./Attrappe";
import {
  Abschlusszug,
  Nacherzaehlungszeile,
  Rueckmeldungskarte,
} from "./Abschluss";
import { useSprache, useT } from "./sprache";
import { Skizzeneditor, type Vorlage } from "./Skizzeneditor";
import { Zwischenfragekarte } from "./Zwischenfrage";
import { useSpeicherUmschalter, ZuruecknehmenFrage } from "./Speicherumschalter";
import { Lesezeichen } from "./Lesezeichen";
import { AnsEndeKnopf, useAmEndeBleiben } from "./amEnde";
import { Arbeitsschritte } from "./Arbeitsschritte";
import { useEinstellungen } from "./Einstellungen";
import { useNachfrageBeiStille } from "./stille";
import { MarkiertInMitschrift, MitschriftWege } from "./MitschriftWege";
import { Breitengriff } from "./Breitengriff";
import { Randleiste } from "./Randleiste";
import { Diagramm, Nebenfragefeld, TurnyFragenMenue, Visualisierungsauswahl, type TurnyFragenWeg } from "./TurnyFragen";
import { Icon, type IconName } from "./Icon";

/** Startwert des Reglers "Wie sicher bist du?" wie im Mockup: die mittlere Stufe, 50 %. */
const SICHERHEIT_START = 3;

/**
 * Ein geöffneter Beleg: das Dokument und die Stelle darin. `bereich`: die belegte Stelle als Zeichenbereich im
 * Seitentext, im PDF gelb markiert (Ticket 130). Fehlt, solange der Ausschnitt nicht geladen ist.
 */
/**
 * Das Gespräch im laufenden Schritt, Ticket 13. Aufbau wie die Session im Mockup: links das Gespräch, Turnys Aussagen
 * mit einem Beleg als Knopf dahinter. Rechts der Bereich mit den Reitern "Deine Antwort" mit Turnys offener Frage und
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
   * Ticket 83: Die Person bespricht den Plan mit Turny. Statt der offenen Frage steht im Antwortfeld ein Feld für ihren
   * Wunsch, und nach jeder Antwort von Turny kommt der Plan über `planGeaendert` neu.
   */
  planmodus?: boolean;
  /** Ticket 180: Plan und Lernziele der Session sind aus, die Person lernt frei. */
  frei?: boolean;
  planGeaendert?: () => Promise<void>;
  /** Ticket 110: "Plan anpassen" unter Turnys Vorschlag nach einer Abweichung schaltet den Planmodus an. */
  planAnpassen?: () => void;
  /** Ticket 110: der Link zu den Einstellungen, wo die Person Countdown und XP ausschaltet. */
  einstellungenOeffnen?: () => void;
  /** Ticket 121: Ein Wunsch zum Plan im Hauptchat hat den Planmodus angeschaltet. */
  planmodusGeoeffnet?: () => Promise<void>;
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
  const [laufend, setLaufend] = useState<{ eigene: SessionNachricht | null; turny: string; schritte: Arbeitsschritt[] } | null>(
    null,
  );
  const [ueberspringen, setUeberspringen] = useState(false);
  /**
   * Ticket 23: die gewählte Option einer Multiple-Choice-Frage ab 0. Ticket 122: ob beim Absenden mit Option der
   * Denkweg fehlte, für den Hinweis statt Antwort.
   */
  const [option, setOption] = useState<number | null>(null);
  const [denkwegFehlt, setDenkwegFehlt] = useState(false);
  const [eingabe, setEingabe] = useState("");
  const [stufe, setStufe] = useState(SICHERHEIT_START);
  const [reiter, setReiter] = useState<keyof typeof REITER_NAME>(props.mitschriftZeigen ? "viewer" : "antwort");
  /** Ticket 28: die Mitschrift der Session und die Antworten von Turny, die gerade hineingehen. */
  const [mitschrift, setMitschrift] = useState<Mitschrift | null>(null);
  const [eintragend, setEintragend] = useState<string[]>([]);
  /** Ticket 217: was im Viewer offen ist. Ticket 174: was Turny liest, mit Füllstand. */
  const viewer = useViewer(props.mitschriftZeigen ? { art: "mitschrift" } : null);
  const [kontext, setKontext] = useState<Kontext | null>(null);
  const [fehler, setFehler] = useState<boolean | "kein_schluessel">(false);
  const [pausiertBis, setPausiertBis] = useState<string | null>(null);
  /** Ticket 120: das Menü "Turny soll …" und der geöffnete Weg mit vorausgefülltem Text. `nr` setzt das Feld neu auf. */
  const [turnyMenue, setTurnyMenue] = useState(false);
  const [turnyWeg, setTurnyWeg] = useState<{
    weg: TurnyFragenWeg;
    text: string;
    nr: number;
  } | null>(null);
  const abschlussMelden = props.abschlussMelden;
  useEffect(() => {
    if (gespraech) abschlussMelden?.(gespraech.abschluss ?? null);
  }, [abschlussMelden, gespraech]);
  /** Ticket 24: das Menü am "+" und der offene Skizzeneditor. `vorlage` null: eine neue Skizze. */
  const [hinzuMenue, setHinzuMenue] = useState(false);
  const [editor, setEditor] = useState<{ vorlage: Vorlage | null } | null>(null);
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

  // Ticket 83: Zurück aus dem Planmodus steht die offene Frage wieder im Gespräch.
  useEffect(() => {
    void laden();
  }, [laden, props.planmodus, props.frei]);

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

  /** Ticket 186: die ganze Antwort oder, mit `auswahl`, nur der darin markierte Text. Meldet, ob es geklappt hat. */
  async function inDieMitschrift(nachrichtId: string, weg: MitschriftWeg, auswahl?: string): Promise<boolean> {
    if (auswahl === undefined) setEintragend((alt) => [...alt, nachrichtId]);
    const ergebnis = await mitschriftEintragen(props.sessionId, { nachrichtId, weg, ...(auswahl === undefined ? {} : { auswahl }) });
    if (auswahl === undefined) setEintragend((alt) => alt.filter((id) => id !== nachrichtId));
    if (ergebnis.ok) setMitschrift(ergebnis.wert);
    else if (auswahl === undefined) setFehler(true);
    return ergebnis.ok;
  }

  async function mitschriftSpeichern(aenderung: MitschriftAendern): Promise<boolean> {
    const ergebnis = await mitschriftAendern(props.sessionId, aenderung);
    if (ergebnis.ok) setMitschrift(ergebnis.wert);
    else setFehler(true);
    return ergebnis.ok;
  }

  async function mitschriftZurueck(aenderungId: string) {
    const ergebnis = await mitschriftRueckgaengig(props.sessionId, aenderungId);
    if (ergebnis.ok) setMitschrift(ergebnis.wert);
    else if (ergebnis.code === "mitschrift_geaendert") window.alert(t("mitschrift.geaendert"));
    else setFehler(true);
  }

  /** Ticket 137: "Neu gruppieren". Gibt die Änderungen zurück, damit die Person alles auf einmal zurücknehmen kann. */
  async function mitschriftGruppieren(): Promise<string[] | null> {
    const ergebnis = await mitschriftNeuGruppieren(props.sessionId);
    if (ergebnis.ok) {
      setMitschrift(ergebnis.wert.mitschrift);
      return ergebnis.wert.aenderungIds;
    }
    setFehler(true);
    return null;
  }

  /** Nimmt eine ganze Neugruppierung zurück, eine Änderung nach der anderen in der Reihenfolge des Servers. */
  async function gruppierenZurueck(aenderungIds: string[]) {
    for (const id of aenderungIds) {
      const ergebnis = await mitschriftRueckgaengig(props.sessionId, id);
      if (ergebnis.ok) setMitschrift(ergebnis.wert);
    }
  }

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
    setLaufend({ eigene: null, turny: "", schritte: [] });
    void strom((beiEreignis) => zusammenhangStellen(props.sessionId, beiEreignis), false);
  }, [zusammenhangFaellig, props.sessionId]);

  const abschliessenNr = props.abschliessen ?? 0;
  useEffect(() => {
    if (abschliessenNr === 0) return;
    setFehler(false);
    setLaufend({ eigene: null, turny: "", schritte: [] });
    void strom((beiEreignis) => sessionAbschliessen(props.sessionId, beiEreignis), false);
  }, [abschliessenNr, props.sessionId]);

  /**
   * `option`: nur bei Multiple Choice, die gewählte Option oder null. undefined: eine freie Frage. `skizzeId`: Ticket 24,
   * die Skizze, die mit der Antwort geht.
   */
  async function antworten(
    text: string,
    sicherheit: Sicherheit | null,
    neuFuerMich = false,
    option?: number | null,
    skizzeId: string | null = null,
    /** Ticket 110: ein Klick im Gespräch zur Abweichung, auf eine Vermutung der Feinfrage oder auf "Weiter lernen". */
    klick: { vermutung: number } | { weiterLernen: true } | null = null,
  ) {
    if (text === "" || laufend !== null) return;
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
      ...(skizzeId ? { skizzeId } : {}),
    } as const;
    setLaufend({ eigene, turny: "", schritte: [] });
    const { planmodusAn } = await strom((beiEreignis) => schrittAntworten(
          props.sessionId,
          { text, sicherheit, neuFuerMich, ...(option === undefined ? {} : { option }), ...(skizzeId ? { skizzeId } : {}), ...klick },
          beiEreignis,
        ), true);
    if (props.planmodus || planmodusAn) await props.planGeaendert?.();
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

  /**
   * Ticket 24: "Als Bild senden" schickt die Skizze mit dem Text im Antwortfeld und der Sicherheit am Regler. Ohne Text
   * steht im Gespräch "Skizze", nach "Bearbeiten" "Skizze ergänzt" wie im Mockup.
   */
  function skizzeSenden(skizzeId: string) {
    const ergaenzt = editor?.vorlage != null;
    setEditor(null);
    const text = eingabe.trim() || t(ergaenzt ? "skizze.text_ergaenzt" : "skizze.text");
    void antworten(text, SICHERHEITEN[stufe] ?? null, false, optionen ? option : undefined, skizzeId);
  }

  /** Ticket 172: Turnys Nachfrage bei Stille, als Stream wie ein Hinweis. Ein Fehler zeigt nichts, die Uhr läuft weiter. */
  async function nachfragen() {
    if (laufend !== null) return;
    setLaufend({ eigene: null, turny: "", schritte: [] });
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
    setLaufend({ eigene: null, turny: "", schritte: [] });
    await strom((beiEreignis) => frageUeberspringen(props.sessionId, { gruende, anderer }, beiEreignis), true);
  }

  /** Liest Turnys Stream mit, danach kommt das ganze Gespräch neu vom Server. `leeren`: die Eingabe danach zurücksetzen. */
  async function strom(start: (beiEreignis: (e: TurnyEreignis) => void) => Promise<void>, leeren: boolean): Promise<{ planmodusAn: boolean }> {
    let planmodusAn = false;
    await start((ereignis) => {
      switch (ereignis.art) {
        case "stueck":
          setLaufend((bisher) => bisher && { ...bisher, turny: bisher.turny + ereignis.text });
          break;
        case "arbeitsschritt":
          setLaufend((bisher) => bisher && { ...bisher, schritte: arbeitsschrittAnhaengen(bisher.schritte, ereignis.schritt) });
          break;
        case "neu":
          // Der Server hat den bisherigen Anlauf verworfen, etwa weil die Frage die Prüfung nicht bestand.
          setLaufend((bisher) => bisher && { ...bisher, turny: "" });
          break;
        case "fertig":
        case "grobfrage":
          if (leeren) {
            setEingabe("");
            setStufe(SICHERHEIT_START);
            setOption(null);
          }
          break;
        case "fehler":
          setFehler(ereignis.code === "kein_schluessel" ? ereignis.code : true);
          break;
        case "pausiert":
          setPausiertBis(ereignis.bis);
          break;
        case "planmodus":
          // Ticket 121: Der Wunsch zum Plan steht als erste Eingabe im Planmodus, Turny antwortet darauf.
          if (leeren) setEingabe("");
          planmodusAn = true;
          void props.planmodusGeoeffnet?.();
          break;
        case "turny_fragen":
          // Ticket 120: Der Server öffnet Nebenfrage oder "Visualisieren als …" mit dem Text der Eingabe.
          setEingabe("");
          turnyFragen(ereignis.weg, ereignis.text);
          break;
      }
    }).catch(() => {
      setFehler(true);
    });
    await laden();
    setLaufend(null);
    return { planmodusAn };
  }

  function absenden(e: SyntheticEvent) {
    e.preventDefault();
    // Multiple Choice verlangt immer eine Option und den Denkweg (03-lernablauf.md, "Format"). Ohne Option ist der Denkweg
    // gesperrt und nichts geht ab; fehlt mit Option der Denkweg, steht wie im Mockup ein Hinweis statt Antwort.
    if (optionen && (option === null || eingabe.trim() === "")) {
      if (option !== null) setDenkwegFehlt(true);
      return;
    }
    void antworten(eingabe.trim(), SICHERHEITEN[stufe] ?? null, false, optionen ? option : undefined);
  }

  /** Ticket 120: "Erzeugen" unter "Visualisieren als …". Die Bitte steht sofort im Gespräch, Turnys Diagramm folgt. */
  async function diagrammErzeugen(d: DiagrammEingabe) {
    if (laufend !== null) return;
    setTurnyWeg(null);
    setFehler(false);
    setPausiertBis(null);
    const worueber = d.worueber || props.schritt || "";
    const text = t("diagramm.bitte", { art: t(`diagramm.art.${d.art}`), worueber });
    const eigene = { id: crypto.randomUUID(), rolle: "person", text, sicherheit: null, zeitpunkt: new Date().toISOString() } as const;
    setLaufend({ eigene, turny: "", schritte: [] });
    await strom((beiEreignis) => diagrammAnfordern(props.sessionId, d, beiEreignis), false);
  }

  function turnyFragen(weg: TurnyFragenWeg, text = "") {
    setTurnyMenue(false);
    setTurnyWeg((bisher) => ({ weg, text, nr: (bisher?.nr ?? 0) + 1 }));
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
  }

  // Ticket 172: Nachfrage bei Stille. Ohne offene Frage, im Planmodus und beim Abschliessen pausiert die Session still.
  useNachfrageBeiStille({
    bereit: gespraech !== null && props.stillePause !== undefined && !props.ruht && !props.pomodoroPause && laufend === null,
    turnyAntwortet: laufend !== null,
    nachfrageAn: nachfrageBeiStille && gespraech?.offen != null && !props.planmodus && !gespraech.abschluss,
    eingabe,
    nachfragen,
    pausieren: () => props.stillePause?.(),
  });

  if (!gespraech) {
    return fehler ? (
      <Fehlermeldung text={t("turny.fehler")} />
    ) : null;
  }
  const frage = gespraech.offen;
  const nachrichten = laufend?.eigene ? [...gespraech.nachrichten, laufend.eigene] : gespraech.nachrichten;
  // Ticket 110: Im Gespräch zur Abweichung wartet die offene Frage. Die Feinfrage beantwortet die Person an ihrer Karte.
  const abweichungLaeuft = gespraech.grobfragen.some((g) => g.laeuft);
  const feinfrageOffen = gespraech.grobfragen.some((g) => g.feinfrage !== null);
  // Ticket 86: Die Abfrage zählt XP wie eine Lernzielfrage, darum mit Countdown.
  const mitXp =
    frage !== null && (frage.art === "lernzielfrage" || frage.art === "aufgabe" || frage.art === "schleife" || frage.art === "abfrage");
  /** Ticket 23: Die Optionen einer Multiple-Choice-Frage. null: eine freie Frage. */
  const optionen = frage?.format === "multiple_choice" ? (frage.optionen ?? []) : null;
  return (
    <div className="schritt">
      <div className="schritt-gespraech">
        <Randleiste nachrichten={nachrichten} />
        <section ref={verlauf.rahmen} className="schritt-verlauf" aria-label={t("schritt.gespraech")}>
          <Zwischenfragekarte sessionId={props.sessionId} wartet={laufend !== null} />
          {nachrichten.map((n) => {
            const karte = gespraech.bewertungen.find((b) => b.nachrichtId === n.id);
            const grobfrage = gespraech.grobfragen.find((g) => g.nachrichtId === n.id);
            return (
              <Fragment key={n.id}>
                <span id={`nachricht-${n.id}`} />
                <Nachricht
                  nachricht={n}
                  bearbeiten={laufend || !frage ? null : (id) => void skizzeBearbeiten(id)}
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
                {karte && <Ergebniskarte karte={karte} dokumente={gespraech.dokumente} oeffnen={belegOeffnen} />}
                {grobfrage && (
                  <Grobfragekarte
                    sessionId={props.sessionId}
                    grobfrage={grobfrage}
                    gesperrt={laufend !== null}
                    weiter={laden}
                    antworten={(text, vermutung) => void antworten(text, null, false, undefined, null, vermutung === null ? null : { vermutung })}
                  />
                )}
                {n.einstellungen && props.einstellungenOeffnen && (
                  <div className="abweichung-knoepfe">
                    <button type="button" className="link" onClick={props.einstellungenOeffnen}>
                      {t("abweichung.einstellungen")}
                    </button>
                  </div>
                )}
                {n.planwahl && abweichungLaeuft && !laufend && n.id === nachrichten.at(-1)?.id && (
                  <div className="abweichung-knoepfe" role="group" aria-label={t("abweichung.planwahl")}>
                    <button type="button" onClick={props.planAnpassen}>
                      {t("abweichung.plan_anpassen")}
                    </button>
                    <button
                      type="button"
                      className="haupt"
                      onClick={() => void antworten(t("planmodus.weiter"), null, false, undefined, null, { weiterLernen: true })}
                    >
                      {t("planmodus.weiter")}
                    </button>
                  </div>
                )}
              </Fragment>
            );
          })}
          {gespraech.abschluss && (
            <Nacherzaehlungszeile abschluss={gespraech.abschluss} />
          )}
          {gespraech.abschluss?.rueckmeldung && (
            <Rueckmeldungskarte rueckmeldung={gespraech.abschluss.rueckmeldung} />
          )}
          {laufend && (
            <div aria-live="polite">
              {/* Ticket 77: "Turny schreibt …" klappt die Arbeitsschritte auf, solange Turny antwortet, auch neben seinem Text. */}
              {(laufend.schritte.length > 0 || !sichtbarerTeil(laufend.turny)) && (
                <Arbeitsschritte schritte={laufend.schritte} laufend dokumente={gespraech.dokumente} />
              )}
              {sichtbarerTeil(laufend.turny) && (
                <Turnytext text={laufend.turny} kategorie={null} fundstellen={[]} dokumente={gespraech.dokumente} oeffnen={belegOeffnen} />
              )}
            </div>
          )}
          <AnsEndeKnopf sichtbar={!verlauf.amEnde} ansEnde={verlauf.ansEnde} />
        </section>
        {mitschrift && <MarkiertInMitschrift eintragen={(id, weg, auswahl) => inDieMitschrift(id, weg, auswahl)} />}
      </div>
      <aside className="schritt-seite">
        <Breitengriff />
        <div className="schritt-reiter" role="tablist" aria-label={t("schritt.reiter")}>
          {(["antwort", "viewer"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={reiter === r}
              className={reiter === r ? "an" : ""}
              onClick={() => {
                setReiter(r);
              }}
            >
              {t(REITER_NAME[r])}
            </button>
          ))}
          <span className="wachsen" />
          {kontext && <Fuellstand tokens={kontext.tokens} grenze={kontext.grenze} />}
        </div>
        {reiter === "antwort" ? (
          <div className="zug" role="tabpanel">
            {!frage && !gespraech.abschluss && <p className="leise">{t("schritt.kein_schritt")}</p>}
            {!frage && gespraech.abschluss && !laufend && (
              <Abschlusszug
                sessionId={props.sessionId}
                abschluss={gespraech.abschluss}
                schritte={props.schritte ?? []}
                weiter={laden}
                zurUebersicht={props.zurUebersicht}
              />
            )}
            {props.planmodus &&
              (laufend ? (
                <p className="leise">{t("schritt.schreibt")}</p>
              ) : (
                <form
                  className="zug-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void antworten(eingabe.trim(), null);
                  }}
                >
                  <p className="zug-frage">{t("planmodus.text")}</p>
                  <textarea
                    aria-label={t("planmodus.eingabe")}
                    placeholder={t("planmodus.eingabe")}
                    rows={3}
                    value={eingabe}
                    onChange={(e) => {
                      setEingabe(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void antworten(eingabe.trim(), null);
                      }
                    }}
                  />
                  <div className="zug-knoepfe">
                    <span className="wachsen" />
                    <button type="submit" className="haupt">
                      {t("planmodus.senden")}
                    </button>
                  </div>
                </form>
              ))}
            {props.frei &&
              !props.planmodus &&
              (laufend ? (
                <p className="leise">{t("schritt.schreibt")}</p>
              ) : (
                <form
                  className="zug-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void antworten(eingabe.trim(), null);
                  }}
                >
                  <p className="zug-frage">{t("frei.text")}</p>
                  <textarea
                    aria-label={t("frei.eingabe")}
                    placeholder={t("frei.eingabe")}
                    rows={3}
                    value={eingabe}
                    onChange={(e) => {
                      setEingabe(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void antworten(eingabe.trim(), null);
                      }
                    }}
                  />
                  <div className="zug-knoepfe">
                    <span className="wachsen" />
                    <button type="submit" className="haupt">
                      {t("planmodus.senden")}
                    </button>
                  </div>
                </form>
              ))}
            {!props.planmodus && !props.frei && feinfrageOffen && !laufend && <p className="leise">{t("abweichung.oben_antworten")}</p>}
            {!props.planmodus &&
              !props.frei &&
              abweichungLaeuft &&
              (laufend ? (
                <p className="leise">{t("schritt.schreibt")}</p>
              ) : (
                <form
                  className="zug-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void antworten(eingabe.trim(), null);
                  }}
                >
                  <p className="zug-frage">{t("abweichung.text")}</p>
                  <textarea
                    aria-label={t("abweichung.eingabe")}
                    placeholder={t("abweichung.eingabe")}
                    rows={3}
                    value={eingabe}
                    onChange={(e) => {
                      setEingabe(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void antworten(eingabe.trim(), null);
                      }
                    }}
                  />
                  <div className="zug-knoepfe">
                    <span className="wachsen" />
                    <button type="submit" className="haupt">
                      {t("planmodus.senden")}
                    </button>
                  </div>
                </form>
              ))}
            {frage && !props.planmodus && !props.frei && !abweichungLaeuft && !feinfrageOffen && (
              <>
                <span className="zug-format">
                  {t(
                    optionen
                      ? "schritt.format.mc"
                      : frage.art === "einschaetzung"
                        ? "schritt.format.einschaetzung"
                        : "schritt.format.frei",
                  )}
                  {frage.eigenschaften?.map((e) => (
                    <span key={e} className="plakette">
                      {t(`schritt.eigenschaft.${e}`)}
                    </span>
                  ))}
                  {frage.lesezeichen && !laufend && (
                    <Lesezeichen key={frage.lesezeichen.versuchId} versuchId={frage.lesezeichen.versuchId} gesetzt={frage.lesezeichen.gesetzt} />
                  )}
                </span>
                {mitXp && !laufend && props.countdown != null && (
                  <Sanduhr key={frage.text} sekunden={props.countdown} />
                )}
                <p className="zug-frage">{laufend ? "" : frage.text}</p>
                {frage.art === "schleife" && !laufend && <p className="zug-anlauf">{t("schritt.zweiter_anlauf")}</p>}
                {optionen && !laufend && (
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
                {frage.art === "einschaetzung" && !laufend && (
                  <button
                    type="button"
                    className="neben klein-knopf zug-neu"
                    onClick={() => void antworten(t("schritt.neu_fuer_mich"), null, true)}
                  >
                    {t("schritt.neu_fuer_mich")}
                  </button>
                )}
                {laufend ? (
                  <p className="leise">{t("schritt.schreibt")}</p>
                ) : (
                  <form className="zug-form" onSubmit={absenden}>
                    <div className="zug-sicher">
                      <span className="wachsen klein leise">{t("schritt.wie_sicher")}</span>
                      <button
                        type="button"
                        className="zug-weiss"
                        onClick={() => void antworten(eingabe.trim() || t("schritt.weiss_nicht"), null, false, optionen ? null : undefined)}
                      >
                        {t("schritt.weiss_nicht")}
                      </button>
                    </div>
                    <div className="zug-regler">
                      <input
                        type="range"
                        min={0}
                        max={SICHERHEITEN.length - 1}
                        step={1}
                        value={stufe}
                        aria-label={t("schritt.sicherheit")}
                        aria-valuetext={`${String(SICHERHEITEN[stufe])} %`}
                        onChange={(e) => {
                          setStufe(Number(e.target.value));
                        }}
                      />
                      <span className="klein">{`${String(SICHERHEITEN[stufe])} %`}</span>
                    </div>
                    <textarea
                      aria-label={t(optionen ? "schritt.denkweg" : "schritt.eingabe")}
                      placeholder={t(
                        optionen ? (option === null ? "schritt.option_pflicht" : "schritt.denkweg") : "schritt.eingabe",
                      )}
                      disabled={optionen !== null && option === null}
                      rows={3}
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
                      <button
                        type="button"
                        className="zug-rund"
                        title={t("skizze.hinzufuegen_hilfe")}
                        aria-label={t("skizze.hinzufuegen")}
                        aria-expanded={hinzuMenue}
                        disabled={optionen !== null && option === null}
                        onClick={() => {
                          setHinzuMenue(!hinzuMenue);
                        }}
                      >
                        <Icon name="add" groesse={20} />
                      </button>
                      <button
                        type="button"
                        className="zug-rund"
                        title={t("ueberspringen.knopf_hilfe")}
                        aria-label={t("ueberspringen.knopf")}
                        aria-expanded={ueberspringen}
                        onClick={() => {
                          setUeberspringen(true);
                        }}
                      >
                        <Icon name="skip_next" groesse={20} />
                      </button>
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
                        <button
                          type="button"
                          className="turny-fragen-knopf"
                          title={t("turny_fragen.hilfe")}
                          aria-label={t("turny_fragen.knopf")}
                          aria-expanded={turnyMenue}
                          onClick={() => {
                            setTurnyMenue(!turnyMenue);
                          }}
                        >
                          <Icon name="reply" groesse={19} />
                        </button>
                        <button
                          className="senden-knopf"
                          type="submit"
                          title={t("schritt.senden")}
                          aria-label={t("schritt.senden")}
                          disabled={eingabe.trim() === "" && (!optionen || option === null)}
                        >
                          <Icon name="arrow_upward" groesse={20} />
                        </button>
                      </span>
                    </div>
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
                {hinzuMenue && !laufend && (
                  <div className="menue turny-menue" role="menu" aria-label={t("skizze.hinzufuegen")}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHinzuMenue(false);
                        skizzeZeichnen();
                      }}
                    >
                      <Icon name="draw" groesse={19} className="menue-symbol" />
                      {t("skizze.zeichnen")}
                    </button>
                  </div>
                )}
                {turnyMenue && <TurnyFragenMenue waehlen={(weg) => { turnyFragen(weg); }} />}
                {turnyWeg?.weg === "diagramm" && (
                  <Visualisierungsauswahl
                    key={turnyWeg.nr}
                    text={turnyWeg.text}
                    schritt={props.schritt ?? null}
                    erzeugen={(d) => void diagrammErzeugen(d)}
                    schliessen={() => {
                      setTurnyWeg(null);
                    }}
                  />
                )}
                {turnyWeg?.weg === "nebenfrage" && (
                  <Nebenfragefeld
                    key={turnyWeg.nr}
                    sessionId={props.sessionId}
                    nebenfragen={gespraech.nebenfragen ?? []}
                    text={turnyWeg.text}
                    schliessen={() => {
                      setTurnyWeg(null);
                    }}
                    geschickt={laden}
                  />
                )}
              </>
            )}
            {pausiertBis !== null && (
              <p className="hinweis" role="status">
                {t("turny.pausiert", {
                  bis: new Intl.DateTimeFormat(sprache, { dateStyle: "full", timeStyle: "short" }).format(new Date(pausiertBis)),
                })}
              </p>
            )}
            {fehler && (
              <Fehlermeldung
                text={t(fehler === "kein_schluessel" ? "turny.kein_schluessel" : "turny.fehler")}
                meldbar={fehler !== "kein_schluessel"}
              />
            )}
          </div>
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
              rueckgaengig: (id) => void mitschriftZurueck(id),
              gruppieren: { starten: mitschriftGruppieren, zuruecknehmen: gruppierenZurueck },
              ...(kontext
                ? {
                    lesen: {
                      an: kontext.mitschriftAn,
                      setzen: (an: boolean) =>
                        void kontextAendern(props.sessionId, { art: "mitschrift", zustand: an ? "an" : "aus" }).then((e) => {
                          if (e.ok) setKontext(e.wert);
                        }),
                    },
                  }
                : {}),
            }}
          />
        )}
      </aside>
      {editor && (
        <Skizzeneditor
          // Ticket 135: Wählt die Person eine frühere Skizze, beginnt der Editor neu mit ihr als Vorlage.
          key={editor.vorlage ? "vorlage" : "leer"}
          vorlage={editor.vorlage}
          fruehere={{ skizzen: fruehere, waehlen: (id) => void skizzeBearbeiten(id) }}
          gesendet={skizzeSenden}
          abbrechen={() => {
            setEditor(null);
          }}
        />
      )}
    </div>
  );
}

export type Oeffnen = (dokument: BelegDokument, beleg: Beleg, bereich?: Zeichenbereich) => void;

const REITER_NAME = {
  antwort: "schritt.reiter.antwort",
  viewer: "schritt.reiter.viewer",
} as const;

/** Ob Turnys Text schon etwas fürs Gespräch enthält: eine Aussage oder einen Hinweis. */
function sichtbarerTeil(text: string): boolean {
  const z = antwortZerlegen(text);
  return z.abschnitte.length > 0 || z.hinweis !== undefined || z.diagramme !== undefined;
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
        <p>{n.text}</p>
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
  // Die Frage selbst steht im Bereich "Deine Antwort". Eine Nachricht nur mit Frage zeigt das Gespräch darum nicht,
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
          title={t("melden.fahne_titel")}
          onClick={() => {
            meldenOeffnen({ ort: "turny", nachrichtId: n.id });
          }}
        >
          <Icon name="flag" groesse={15} />
          {t("melden.fahne")}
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
  const belege = k.punkte.flatMap((p) => {
    const dokument = p.beleg && props.dokumente.find((d) => d.kurz === p.beleg?.dokument);
    const beleg = p.beleg && { dokument: p.beleg.dokument, seite: p.beleg.seite, zeitmarke: p.beleg.zeitmarke };
    return beleg && dokument ? [{ dokument, beleg, aussage: p.wortlaut }] : [];
  });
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
    <div className="ergebnis" role="group" aria-label={t("bewertung.titel")}>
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
          <button type="submit" disabled={props.gesperrt || eigene.trim() === ""}>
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
      <span className="grobfrage-titel">{t("grobfrage.titel")}</span>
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
 * Turnys Vorschlag und die Attrappe "Externe Evidenz suchen". Die Fundstelle über dem Wortlaut öffnet das Dokument dort,
 * dahinter steht wie im Text das Urteil der Quellenprüfung, wenn sie abweicht.
 */
function Widerspruchskarte(props: {
  widerspruch: Widerspruch;
  urteile: ReadonlyMap<Abschnitt, Fundstellenpruefung>;
  dokumente: BelegDokument[];
  oeffnen: Oeffnen;
}) {
  const t = useT();
  const evidenz = useAttrappe("externe_evidenz");
  const { stellen, vorschlag } = props.widerspruch;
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
                {dokument ? <Fundstellenknopf dokument={dokument} beleg={stelle.beleg} oeffnen={props.oeffnen} /> : stelle.beleg.dokument}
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
      <button type="button" className="widerspruch-evidenz" onClick={evidenz.klicken}>
        <Icon name="travel_explore" groesse={17} />
        {t("schritt.externe_evidenz")}
      </button>
      {evidenz.hinweis}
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
  const knopf = (
    <button
      type="button"
      className={offen ? "beleg-stelle" : "beleg"}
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
    <span className="beleg offen">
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
