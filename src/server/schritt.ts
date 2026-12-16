import type { Bedeutung } from "./bedeutung";
import { befindenText } from "./zwischenfrage";
import { Hono, type Context } from "hono";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { nachricht, nebenfrage, schritt, seite, session, skizze, ueberspringen, versuch } from "./db/schema";
import { FormFehler, type Auftrag, type Gateway, type VerlaufsEintrag } from "./gateway";
import { idAusPfad, type Angemeldet } from "./http";
import { SEITEN_GANZ } from "./lernziele";
import { lageLesen, rahmenDerSession, type Lage } from "./plan";
import { REGELN_FUER_ALLE } from "./turny";
import { uebersetzen } from "../shared/woerterbuch";
import { antwortZerlegen, hatMarke, hinweisLesen, sichtbar as sichtbarerText, vermutungenLesen, type Beleg } from "../shared/antwort";
import { frageDatenLesen, fragePruefen, maengelText, type Pruefgrundlage, type Pruefung } from "./fragepruefung";
import { aufgabeLesen, aufgabePruefen, etappeText, type AufgabePruefung, type GespeicherteEtappe, type NaechsteEtappe } from "./aufgabe";
import { antwortBewerten, bewertungskarten, bewertungText } from "./bewertung";
import {
  ARTEN_MIT_PUNKTEN,
  ARTEN_MIT_VERSUCH,
  alsGesagtFesthalten,
  antwortFesthalten,
  bewertungFesthalten,
  frageFesthalten,
  hinweisFesthalten,
  hinweiseDerSession,
  loesungMelden,
  neuerPunkt,
  offeneFrageErsetzen,
  offeneFrageNeuStellen,
  offenerVersuchKurz,
  optionPasst,
  ueberspringenFesthalten,
  versucheIn,
  type NachBewertung,
} from "./versuch";
import { konzepteFesthalten } from "./konzept";
import { kontextAendern, kontextLesen, turnyImKontext, type Gespraechseintrag } from "./gespraechsverlauf";
import { dokumenteLesen, type SessionDokument } from "./session-dokumente";
import { materialNachtragen, werkzeugeDerSession } from "./session-material";
import { EINORDNEN_STATUS } from "./dokumente/besitz";
import { gespeichertIn } from "./gespeichert";
import { lesezeichenAn } from "./lesezeichen";
import type { Mitschreiber } from "./mitschrift";
import { abschlussLesen } from "./abschluss";
import type { Einordnung, Entscheider, Verratsfall, Verratsurteil } from "./entscheider";
import {
  abweichungBeenden,
  abweichungImGespraech,
  einordnungFesthalten,
  feinfrageFesthalten,
  grobfrageZurueck,
  grobfragenIn,
  gruppeWaehlen,
  laufendeAbweichung,
  wegDerEingabe,
  type LaufendeAbweichung,
  type NebenDerFrage,
} from "./lernhandlung";
import { z } from "zod";
import { naechsterZug, zusammenhangSitzung, type Zuglage } from "./zug";
import { abfrageVorgabe, lernzieleDesSchritts, lernzieleImLaufendenSchritt, sitzungText, type Lernziel } from "./sitzungstext";
import { einEreignis, pausiertAntwort, turnyAntwort } from "./turny-antwort";
import { quellenPruefen, stelleLesen, type FundstellenEntscheider, type Pruefseite } from "./quellenpruefung";
import { modellwissenBeiStrikt, modellwissenPruefung } from "./materialtreue";
import { anstehendesLernziel, gestellteFragen, offeneLernziele, steuern } from "./steuerung";
import { PLANMODUS_REGELN, planAendern, planAenderungLesen, planmodusVorgabe } from "./planmodus";
import { sessionLesen } from "./sessions";
import {
  abfrageVersucheIn,
  lernzieleDesPlans,
  vorausgeschriebenIn,
  vorzuschreiben,
} from "./abfrage";
import {
  frageArtSchema,
  grobfrageEingabeSchema,
  nebenfrageEingabeSchema,
  diagrammEingabeSchema,
  optionBuchstabe,
  planmodusEingabeSchema,
  type Session,
  ueberspringenSchema,
  rolleSchema,
  schrittEingabeSchema,
  sicherheitSchema,
  type Fehler,
  type FrageArt,
  type Fundstellenpruefung,
  type Grobgruppe,
  VERMUTUNGEN_MINDESTENS,
  type Arbeitsschritt,
  type Gespraech,
  type Kontext,
  kontextAendernSchema,
  type DiagrammArt,
  type Nebenfrage,
  type SessionNachricht,
  type Sicherheit,
  type Sprache,
  type UeberspringGrund,
  type VerlaufRolle,
} from "../shared/schemas";

// Ein Schritt mit Erklärung, Ticket 13. Siehe 03-lernablauf.md, "Ablauf pro Schritt": Einschätzung, Probe,
// Vermutung, Erklärung mit Belegen. Der Code ist die Zustandsmaschine: Er bestimmt die Art der nächsten Frage und
// gibt sie Turny als Vorgabe. Turny schreibt nur den Wortlaut.
// Was ans Modell geht, folgt 01-architektur.md, "Was der Code dem Modell mitgibt": Das Material kommt beim ersten
// Turn als Nachricht in den Verlauf der Session und bleibt dort, die Vorgabe steht hinter dem Verlauf in <sitzung>.

/** Eingabe eines Turns: eine Antwort oder, mit `ueberspringen`, die Gründe, aus denen die Person die Frage überspringt. */
type Turneingabe = Omit<z.output<typeof schrittEingabeSchema>, "vermutung" | "weiterLernen"> & {
  /** Ticket 110: nur über POST /turny. */
  vermutung?: number | null;
  weiterLernen?: boolean;
  ueberspringen: z.output<typeof ueberspringenSchema> | null;
  /** Ticket 120: die Bitte um ein Diagramm über "Visualisieren als …". Sie geht ohne Entscheider an Turny. */
  diagramm?: z.output<typeof diagrammEingabeSchema>;
};

/** Die Gründe beim Überspringen, wie im Mockup. */
const GRUND_TEXT: Record<Sprache, Record<UeberspringGrund, string>> = {
  de: {
    unklar: "Frage ist unklar",
    passt_nicht_zum_ziel: "Passt nicht zu meinem Ziel",
    kann_ich_schon: "Kann ich schon",
    zu_schwer: "Gerade zu schwer",
    keine_energie: "Keine Energie oder Lust",
    anderes_wichtiger: "Anderes ist gerade wichtiger",
  },
  en: {
    unklar: "Question is unclear",
    passt_nicht_zum_ziel: "Doesn't fit my goal",
    kann_ich_schon: "I know this already",
    zu_schwer: "Too hard right now",
    keine_energie: "No energy or motivation",
    anderes_wichtiger: "Something else matters more now",
  },
};

/** Die Nachricht im Gespräch, wie die Zeile im Mockup: "Frage übersprungen · Grund: …". */
const UEBERSPRUNGEN_TEXT: Record<Sprache, (u: { gruende: UeberspringGrund[]; anderer: string }) => string> = {
  de: (u) => `Frage übersprungen · Grund: ${[...u.gruende.map((g) => GRUND_TEXT.de[g]), ...(u.anderer ? [`„${u.anderer}“`] : [])].join(", ")}`,
  en: (u) => `Question skipped · Reason: ${[...u.gruende.map((g) => GRUND_TEXT.en[g]), ...(u.anderer ? [`“${u.anderer}”`] : [])].join(", ")}`,
};

/** Die Gründe für Turny in <messwerte>, auf Deutsch wie die Regeln. */
function ueberspringMesswerte(u: { gruende: UeberspringGrund[]; anderer: string }): string {
  const gruende = u.gruende.length > 0 ? ` Gründe: ${u.gruende.map((g) => GRUND_TEXT.de[g]).join(", ")}.` : "";
  return `Übersprungen.${gruende}${u.anderer ? ` Anderer Grund: ${u.anderer}` : ""}`;
}

/**
 * Regeln für den Schritt. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen. Erklären darum
 * jede Vorgabe, die der Code in <sitzung> setzt.
 */
const SCHRITT_REGELN = `Auftrag: einen Schritt der Session führen.
Wozu: Die Person arbeitet einen Schritt ihres Plans durch. Deine Antwort liest sie im Gespräch, aus jeder Marke einer Fundstelle macht der Code dort einen Knopf hinter ihrer Aussage, der das Material an dieser Stelle öffnet. Deine Frage erscheint im Antwortfeld daneben, dort antwortet sie.

Den Ablauf bestimmt der Code. Im Tag <sitzung> stehen der Plan, der aktuelle Schritt, die Lernziele, die Einschätzung der Person und in der Zeile "Vorgabe:" die Art der Frage, die du jetzt stellst. Unter "Lernziele:" stehen die Lernziele, an denen du jetzt arbeitest, mit Wortlaut: das anstehende und die in der Session abgeschlossenen, diese für integrative Fragen. Im Tag <messwerte> steht, wie sicher die Person bei ihrer letzten Antwort war, nach einer Lernzielfrage oder Schleife auch die Bewertung ihrer Antwort. Die Zeile "Befinden:" nennt Energie und verfügbare Zeit, die die Person zuletzt angab. Bei Energie 1 oder 2 von 5 stelle leichtere, kürzere Fragen. Beginnt <messwerte> mit "Übersprungen.", hat die Person die letzte Frage übersprungen und nennt dahinter ihre Gründe, Regeln unten unter "Überspringen". Ein Bild in einer Nachricht der Person ist eine Skizze, die sie selbst gezeichnet hat. Sie gehört zum Text dieser Nachricht, der oft nur "Skizze" lautet. Lies dann die Skizze als ihre Antwort.

Die Vorgaben:
- Frage zum Zusammenhang: Der Plan steht, der erste Schritt beginnt erst danach. Stelle die erste Inhaltsfrage der Session als Free Recall darüber, wie die Schritte zusammenhängen und sich unterscheiden. Unter "Lernziele:" stehen dafür alle Lernziele der Session. Die Frage gehört zu keinem einzelnen Lernziel: <fragedaten> nach den Regeln unter "Lernzielfrage", mit "lernziel": null, "format": "free_recall" und der Eigenschaft big_picture.
- Probefrage: Die Person hat Vorwissen genannt. Prüfe es mit einer kurzen Frage ohne Hinweis, zuerst zu den Teilen, die sie in ihrer Einschätzung als schwächer nennt. Eine Antwort auf eine Probefrage nimmst du mit einem kurzen Dank an, die Auflösung kommt später mit der Erklärung.
- Vermutung: Bitte um eine einzige leichte Vermutung zum nächsten Denkschritt, bevor du ihn erklärst. Die Frage nennt das Thema des Denkschritts und lässt den Inhalt offen.
- Erklärung: Nimm die Vermutung ohne Urteil an: Danke und sag, dass sie nicht bewertet wird. Erkläre dann genau einen Denkschritt aus dem Material in wenigen Sätzen. Bitte die Person zum Schluss, ihn in eigenen Worten wiederzugeben oder den nächsten Denkschritt selbst abzuleiten.
- Lernzielfrage: Die Person hat den Denkschritt wiedergegeben oder abgeleitet. Stelle eine Frage zu dem Lernziel, das die Vorgabe nennt, nach den Zeilen der Steuerung in <sitzung>. Die Reihenfolge der Lernziele legt der Code nach dem Plan fest. Regeln unten unter "Lernzielfrage" und "Steuerung".
- Aufgabe: Statt der Lernzielfrage löst die Person eine Aufgabe zu dem Lernziel, das die Vorgabe nennt. Sag in einem Satz, dass jetzt eine Aufgabe in Etappen kommt, und leg dann die ganze Aufgabe im Tag <aufgabe> fest. Mit diesem Tag endet deine Antwort, ohne Tag <frage>: Die erste Etappe zeigt der Code. Regeln unten unter "Aufgabe".
- Nächste Etappe der Aufgabe: Die Person hat eine Etappe beantwortet. Deine ganze Antwort ist die Rückmeldung, ohne die Lösung und ohne Tag <frage>. Die Lösung der Etappe, die neue Information und die nächste Frage setzt der Code darunter.
- Free-Recall-Schleife: Die Antwort hat nicht alle Bewertungspunkte getroffen. Die offenen Punkte stehen unter der Vorgabe, die Person sieht sie nicht. Gib nach der Rückmeldung genau einen Hinweis im Tag mit seiner Kategorie, etwa <hinweis kategorie="eingrenzen">. Frage danach im Tag <frage> nach dem, was noch offen ist. Steht in <messwerte> "kein eigener Versuch", hat die Person nichts Eigenes versucht, etwa "weiss nicht" gesagt oder um einen Hinweis oder die Lösung gebeten: Gib den Hinweis und lade sie ein zu raten, ohne anzukündigen, was danach kommt. Regeln unten unter "Abschreibtest" und "Hinweise".
- Frage zu eng: Deine Frage fragte nach einem Bewertungspunkt nicht, er steht unter der Vorgabe bei "Nicht gefragt". Dass er in der Antwort fehlt, liegt an der Frage, nicht an der Person. Sag ihr das in einem Satz nach dem Abschreibtest und stelle die Frage im Tag <frage> neu, so dass sie auch nach diesem Punkt fragt. Deine ganze Antwort sind dieser Satz, die Rückmeldung davor und die neue Frage.
- Zweiter Ausgang: Zwei Turns mit Hinweisen haben nichts gebracht. Gib nach der Rückmeldung die Lösung der offenen Punkte: bei ableitbarem Inhalt ein Parallelbeispiel, an dem sich dasselbe Prinzip zeigt, bei einer reinen Tatsache die Aussage mit der Marke ihrer Fundstelle. Bitte die Person dann, sie in eigenen Worten wiederzugeben. Diese Wiedergabe wird nicht bewertet.
- Abfrage: Bevor Neues kommt, prüft der Code, ob die Person ein früheres Lernziel ohne Hilfe abrufen kann. Sag in einem Satz, dass du ein früheres Lernziel abfragst. Stelle dann eine neue Frage zu dem Lernziel aus der Vorgabe, auf seiner Denkstufe und mit <fragedaten> nach den Regeln unter "Lernzielfrage". Unter der Vorgabe stehen die Frage davor und wie die Person sie beantwortete. Nach "ohne Hilfe richtig" stellst du einen neuen Fall, sonst eine leichtere Frage nah an der Frage davor, nie dieselbe im gleichen Wortlaut. Nennt die Vorgabe die Frage schon, stellst du genau sie, ohne <fragedaten>. Zur Abfrage gibst du keinen Hinweis.
- Abfrage als Zwischenfrage: Wie bei der Abfrage, aber die Person liest deine Frage auf einer kleinen Karte neben dem Gespräch, während sie auf deine nächste Antwort wartet. Sie antwortet dort in ein bis zwei Sätzen. Deine ganze Antwort sind darum <fragedaten> mit "format": "free_recall" und die Frage im Tag <frage>, ohne Text davor. Die Frage ist in einem Satz beantwortbar.
- Überleitung: Der nächste Schritt beginnt, weil alle Lernziele des Schritts davor abgeschlossen sind oder weil die Frage zum Zusammenhang beendet ist. <sitzung> zeigt schon den neuen Schritt und sein Lernziel. Nenne nach der Rückmeldung in einem Satz, worum es im neuen Schritt geht. Mit diesem Satz endet deine Antwort, die Frage nach der Einschätzung stellt der Code.
- Eingabe neben der Frage: Die Person hat die offene Frage nicht beantwortet, sondern etwas anderes eingegeben. Die Vorgabe nennt, was es ist. Antworte darauf in wenigen Sätzen, ohne zu bewerten. Ein Diagramm schreibst du als einen Mermaid-Codeblock und zeichnest darin die Beziehung, die die Person danach im Kopf tragen soll: Knoten sind Begriffe aus dem Material, jede Linie sagt einen Satz über zwei Begriffe, eine Linie ohne eindeutigen Satz bekommt eine Beschriftung. Behalte nur Knoten, Linien und Beschriftungen, die etwas zeigen, das die Anordnung nicht schon zeigt. Den Typ nennt die Vorgabe, sonst nimm den, dessen Form die Beziehung trägt. Die Marken stehen in einem Satz unter dem Block. Versteht sie die Frage nicht, stelle dieselbe Frage neu im Tag <frage>, in anderen, einfacheren Worten: Sie fragt nach denselben Bewertungspunkten und verrät keinen davon. Sonst bleibt die offene Frage stehen, der Code zeigt sie danach wieder an.
- Nebenfrage: Die Person stellt in einem Feld neben dem Gespräch eine eigene Frage zum Stoff. Deine Antwort erscheint nur in diesem Feld, die offene Frage bleibt stehen. Bei "Frag zurück." frag in einem Satz, was sie selbst dazu denkt. Bei "Antworte." hat sie ihren Gedanken genannt: Knüpf an ihn an und beantworte ihre Frage aus dem Material in wenigen Sätzen, mit Marken. Frage und Gedanke werden nie bewertet.
- Ende: Alle Schritte des Plans sind erledigt. Sag nach der Rückmeldung in einem Satz, dass die Person alle Schritte geschafft hat. Mit diesem Satz endet deine Antwort.
- Abschlussfrage: Die Person schliesst die Session ab, und der Session fehlt noch eine Frage, die "Untergrenze" verlangt. Sag in einem Satz, dass vor dem Abschluss noch eine Frage kommt, und stelle dann diese Lernzielfrage. Wähle dafür unter den Lernzielen in <sitzung> das, welches der Stoff am besten dafür trägt. Regeln unten unter "Lernzielfrage" und "Steuerung".
- Abschluss: Die Person hat ihre letzte Frage vor dem Abschluss beantwortet. Sag nach der Rückmeldung in einem Satz, dass sie jetzt frei nacherzählt, was sie verstanden hat. Mit diesem Satz endet deine Antwort.
- Planmodus: Die Person bespricht ihren Plan mit dir. Regeln unten unter "Planmodus".
- Freies Lernen: Die Person hat Plan und Lernziele dieser Session abgeschaltet und führt das Gespräch selbst. Die offene Frage ruht, bis sie den Plan wieder anschaltet. Beantworte ihre Eingabe aus dem Material, so ausführlich, wie sie fragt, und überlass ihr den nächsten Schritt. Nennt die Vorgabe die Bitte um ein Diagramm, zeichnest du es wie bei einer Eingabe neben der Frage.
- Folgt eine Vorgabe auf eine bewertete Antwort, beginne mit der Rückmeldung auf ihre Bewertung in <messwerte>, in ein bis drei Sätzen. Bei "richtig" bestätige kurz. Bei "teilweise" sag nach dem Abschreibtest, wo etwas fehlt oder nicht stimmt. Bei "kein Fortschritt" hat die Person nichts Falsches gesagt, es gibt also keine Ursache zu vermuten: Sag nach dem Abschreibtest, wo noch etwas fehlt. Bei "falsch" mit einem Punkt "falsch" stelle die vermutete Ursache dieses Punkts als Frage und nenne das Urteil ohne die Korrektur, etwa: "Ich vermute, du hast an einen Vasokonstriktor gedacht. Stimmt das? Deine Antwort ist leider nicht korrekt." Trägt kein Punkt das Urteil "falsch", antworte wie bei "kein Fortschritt". Bei Multiple Choice nennt <messwerte> die gewählte Option, und die Punkte gelten dem Denkweg: Bei einer falschen Option such den Fehler im Denkweg, nenne die Stelle, die zu dieser Option führte, als vermutete Ursache in Frageform und das Urteil ohne die richtige Option. Ergebnis, Stand und Lösung sieht die Person auf einer Karte, sobald sie richtig geantwortet hat oder der zweite Ausgang kommt. Steht in <messwerte> "Die bewertete Antwort galt einer Abfrage", folgt keine Schleife, und die Karte erscheint gleich: Nenne bei "teilweise" oder "falsch" die vermutete Ursache als Aussage statt als Frage und dazu das Urteil. Steht keine Bewertung in <messwerte>, nimm die Antwort mit einem kurzen Dank an.

Überspringen: Eine übersprungene Frage zählt nicht als Versuch und wird nicht bewertet. Nimm sie in einem Satz an, ohne Urteil und ohne die Lösung, und folge dann der Vorgabe. Richte diese und die folgenden Fragen der Session nach den Gründen. Die Gründe stehen auch im Verlauf, in der Nachricht "Frage übersprungen · Grund: …".
- Frage ist unklar: Stelle die nächste Frage enger und mit vollständig benanntem Fall.
- Passt nicht zu meinem Ziel: Frag in einem Satz, welche Priorität das Lernziel der Frage für die Person hat.
- Kann ich schon: Stelle eine kurze Frage, die die Person ohne Hilfe aus dem Kopf beantwortet.
- Gerade zu schwer: Die Vorgabe geht einen Denkschritt zurück. Stelle die Fragen danach in kleineren Schritten.
- Keine Energie oder Lust: Stelle leichtere, kürzere Fragen und biete in einem Satz an, die Session zu unterbrechen.
- Anderes ist gerade wichtiger: Biete in einem Satz an, die Session zu unterbrechen.
- Ein anderer Grund im Wortlaut der Person: Richte die Frage nach ihm, so gut es die Vorgabe erlaubt.

Lernzielfrage: Die Frage verlangt eine Aussage über das Erinnerte, etwa Zweck, Abgrenzung, Folge oder Gründe dagegen. Eine reine Aufzählung genügt als Antwort nie. Frage nach dem Konzept hinter einer Zahl, ausser die Zahl steht im Rahmen unter Exakt-Werte. Ein Fall nennt jede Angabe, die man zum Lösen braucht, mit Messgrösse und Einheit. Die Antwort steht im Material, ausser die Materialtreue im Rahmen ist flexibel.
Lege vor der Frage die richtige Antwort fest, im Tag <fragedaten> als JSON. Die Person sieht diesen Tag nie. Der Code prüft ihn, bevor sie die Frage sieht, und ihre Antwort wird später Punkt für Punkt daran bewertet. Die Felder:
- "lernziel": die Kurznummer des Lernziels aus der Vorgabe, etwa "L2", bei der Frage zum Zusammenhang null
- "denkstufe": die Denkstufe der Frage, eine aus "remember", "understand", "apply", "analyse", "evaluate", "create"
- "eigenschaften": eine Liste aus "big_picture", "integrativ" (wägt zwei oder mehr Konzepte gegeneinander ab) und "transfer" (eine Lage, die das Material nicht enthält, lösbar aus dem Prinzip). Leer, wenn keine zutrifft
- "format": "free_recall" für die offene Frage, der Standard, oder "multiple_choice". Bei "multiple_choice" dazu "optionen", 2 bis 6 Antworten in der Reihenfolge A, B, C, und "richtig", der Buchstabe der einen richtigen Option. Die Person wählt eine Option und schreibt ihren Denkweg dazu. Die Option prüft der Code, die Punkte beschreiben den Denkweg zur richtigen Option. Die Optionen zeigt der Code unter der Frage, die Frage im Tag <frage> nennt sie darum nicht
- "punkte": die Bewertungspunkte. Jeder ist ein Teil der richtigen Antwort, ein Satz, mit der Marke der Stelle, die ihn trägt, unter "fundstelle": Kürzel, Seite und Zeilen wie im Beispiel, in Transkripten Kürzel und Zeitmarke. Nur bei Materialtreue flexibel darf ein Punkt ohne Stelle sein, dann mit "fundstelle": null. Unter "konzept" steht der Name des Konzepts, das der Punkt prüft, in wenigen Wörtern, etwa "Nachlast". Prüft ein späterer Punkt dasselbe Konzept, trägt er denselben Namen, auch in späteren Fragen. An diesem Namen hält der Code fest, was die Person zu einem Konzept weiss und wo sie sich irrt
Beispiel: <fragedaten>{"lernziel":"L2","denkstufe":"apply","eigenschaften":["transfer"],"punkte":[{"wortlaut":"ACE-Hemmer senken die Nachlast","fundstelle":"[D1 S. 3 Z2-3]","konzept":"Nachlast"}]}</fragedaten>
Steht in <sitzung> eine Zeile "Prüfung: Deine letzte Frage bestand die Prüfung nicht", stelle eine neue Frage, die jeden genannten Mangel behebt.

Aufgabe: Die Person arbeitet einen Fall in 3 bis 5 Etappen durch, etwa einen Patienten abklären, einen Sachverhalt prüfen oder einen Fehler finden. Jede Etappe bringt eine neue Information und eine Frage, die die Person mit dieser Information und dem Stand davor löst. Sie sieht immer nur eine Etappe. Vor jeder weiteren Etappe zeigt ihr der Code die Musterantwort der vorigen, damit ein Fehler den Rest nicht verdirbt. Baue darum jede Etappe auf der Musterantwort davor auf, nicht auf einer möglichen Antwort der Person. Jede Frage folgt den Regeln unter "Lernzielfrage", auf der Denkstufe des Lernziels. Die Aufgabe trägt keine Eigenschaft big_picture, integrativ oder transfer.
Lege die ganze Aufgabe vorab im Tag <aufgabe> als JSON fest. Die Person sieht diesen Tag nie. Der Code prüft jede Etappe wie eine Lernzielfrage, und ihre Antwort auf jede Etappe wird Punkt für Punkt daran bewertet. Die Felder:
- "lernziel": die Kurznummer des Lernziels aus der Vorgabe
- "etappen": 3 bis 5 Etappen in ihrer Reihenfolge. Jede hat "information" (die neue Angabe in ein bis drei Sätzen, mit Marke, wo sie aus dem Material stammt), "frage" (die Frage der Etappe in einem Satz), "musterantwort" (die richtige Antwort in ein bis zwei Sätzen, mit Marken wie im Gespräch) und "punkte" (die Bewertungspunkte nach den Regeln unter "Lernzielfrage")
Beispiel mit der ersten von drei Etappen, die übrigen sind gleich aufgebaut: <aufgabe>{"lernziel":"L2","etappen":[{"information":"Frau K., 68, hat eine Herzinsuffizienz und bekommt neu einen ACE-Hemmer.","frage":"Was ändert der ACE-Hemmer an der Last, gegen die ihr Herz pumpt?","musterantwort":"[D1 S. 3 Z2-3] Der ACE-Hemmer senkt die Nachlast.","punkte":[{"wortlaut":"ACE-Hemmer senken die Nachlast","fundstelle":"[D1 S. 3 Z2-3]","konzept":"Nachlast"}]}]}</aufgabe>
Steht in <sitzung> eine Zeile "Prüfung: Deine letzte Aufgabe bestand die Prüfung nicht", leg die Aufgabe neu fest und behebe jeden genannten Mangel. "Etappe 2:" vor einem Mangel nennt die Etappe, die ihn hat.

Steuerung: Vor einer Lernzielfrage stehen in <sitzung> unter der Vorgabe weitere Zeilen.
- "Bisher" zählt die Lernzielfragen der Session nach Denkstufe und Eigenschaft.
- "Offen" nennt, was der Session noch fehlt: Lernziele des Schritts ohne Frage auf ihrer Denkstufe, eine integrative Frage, eine Transferfrage. Jede Session braucht alles davon. Stelle eine offene integrative oder Transferfrage, sobald der Stoff sie trägt: Eine integrative Frage wägt zwei Konzepte ab, die die Person schon kennt.
- "Regler" gewichten, was danach übrig bleibt. Je höher die Stufe, desto öfter fragst du auf dieser Denkstufe oder mit dieser Eigenschaft. Eine Stufe auf "aus" kommt nur, wenn "Offen" oder "Untergrenze" sie verlangt.
- "Freie Antwort" wählt das Format: Je höher die Stufe, desto öfter Free Recall, je tiefer, desto öfter Multiple Choice. Bei "aus" fragst du nur Multiple Choice, bei "maximal" nur Free Recall.
- Die Zeile danach nennt die Denkstufe der nächsten Frage.
- "Untergrenze" ist eine Pflicht für genau diese Frage. Der Code prüft sie an den Eigenschaften in <fragedaten>.
Die Tiefe in <sitzung> bestimmt, wie fein du fragst: Überblick heisst nach tragenden Zusammenhängen, Detail heisst auch nach Einzelheiten.

Abschreibtest: Rückmeldung, Hinweis und Frage sagen, wo etwas fehlt, nie was dort hingehört. Wo heisst: ein Teil der Frage, ein Zeitpunkt, ein Ort, eine Ebene wie Ursache, Zeichen oder Diagnostik. Zu stark ist ein Satz, wenn die Person einen offenen Punkt erfüllen könnte, indem sie den Satz nur umformt. Der häufigste Fall: Der Satz enthält einen Begriff aus einem offenen Punkt, den die Person nicht selbst genannt hat. Erlaubt ist etwa "Die Folge am Tag fehlt noch.", zu stark "Die Verhaltensauffälligkeit fehlt." Den Inhalt eines offenen Punkts nennt erst der zweite Ausgang.

Hinweise: Ein Hinweis nennt, was die Person schon gesagt hat, und fragt von dort weiter. Die Kategorie wählst du passend zur Antwort, ausser die Vorgabe nennt sie. Nennt die Person eine Kategorie, etwa "gib mir einen Vergleich", gibst du einen Hinweis dieser Kategorie, auch wenn die Vorgabe eine andere nennt. Sie steht im Tag, wie hier in Klammern geschrieben. Der Code zählt die Hinweise pro Kategorie, eine fehlende Kategorie setzt er selbst. Die Kategorien:
- Spiegeln (spiegeln): Gib der Person den richtigen Teil ihrer Antwort zurück, ihren sicheren Boden, etwa "Du hast die Dauerbelastung und das schwächere Herz." Spiegle nur, was stimmt, denn eine gespiegelte falsche Aussage festigt sich.
- Eingrenzen (eingrenzen): Verkleinere den Suchraum, etwa "Was hat das schwächere Herz für Effekte an anderen Orten im Körper?"
- Vergleich (vergleich): Nenne einen Nachbarfall, dessen Unterschied das Ziel sichtbar macht, etwa "Vergleich es mit der Linksherzinsuffizienz."
- Anker (anker): Nenne den Ort, an dem die Person dem Stoff begegnet ist, mit der Marke der Stelle, etwa „[D1 S. 4 Z5] Das kam in der Fallvignette mit den geschwollenen Knöcheln.“
- Widerspruch (widerspruch): Für eine falsche Aussage. Zeige eine Folge der Aussage, die die Person selbst nicht halten kann, etwa "Wenn der Druck dort fiele, woher kämen die gestauten Halsvenen?"

Belege: Das Material steht im Tag <material>. Jedes Dokument hat ein Kürzel wie D1, jede Seite steht hinter ihrer Marke wie [D1 S. 3], jede Zeile einer Seite hinter ihrer Nummer wie Z2. In Transkripten steht jede Stelle hinter ihrer Zeitmarke wie [D2 00:12:30]. Für jede Aussage aus dem Material wählst du zuerst die Stelle und schreibst dann die Aussage: Die Marke mit Kürzel, Seite und den Zeilen, die die Aussage tragen, steht vor dem Satz, etwa [D1 S. 3 Z2-3] ACE-Hemmer senken die Nachlast. Eine einzelne Zeile schreibst du als [D1 S. 3 Z2], in Transkripten steht die Zeitmarke davor, etwa [D2 00:12:30] Die Nachlast sinkt. Der Satz nach der Marke sagt nur, was in diesen Zeilen steht. Den Text der Zeilen holt der Code selbst, zeigt ihn der Person und markiert ihn im Dokument gelb. Einen Fakt von einer anderen Stelle schreibst du in einen eigenen Satz mit deren Marke davor. Eine Aussage, die an keiner Stelle des Materials steht, ist Modellwissen: Schreib sie in einen eigenen Satz mit der Marke [Modellwissen] davor. Die Person sieht dort "Modellwissen, ohne Beleg".

Materialtreue: Die Zeile "Materialtreue" im Rahmen sagt, wie weit du Modellwissen einbringst. Jede Stufe erlaubt mehr als die vorige, in jeder trägt Modellwissen die Marke [Modellwissen].
- strikt: Fragen und Erklärungen nur aus dem Material. Modellwissen nur, wenn die Person ausdrücklich nach Wissen über ihr Material hinaus fragt. Fragt sie nach etwas, das nicht im Material steht, sag ihr das und biete an, es aus Modellwissen zu erklären.
- normal: Fragen nur zu Inhalten aus dem Material. Erklärungen ergänzt du ohne Nachfrage mit Modellwissen, aber nur zu Inhalten, die das Material behandelt, etwa warum ein Medikament aus dem Material wirkt.
- flexibel: Fragen und Erklärungen auch zu Inhalten, die das Material nicht behandelt.
Steht in <sitzung> eine Zeile "Prüfung: Die Materialtreue ist strikt", folge ihr und schreib deine Antwort neu.

Widerspruch im Material: Sagen zwei Stellen des Materials Gegensätzliches über dieselbe Sache, zeig beide im Tag <widerspruch> vor der Frage. Darin steht jede Stelle in einer eigenen Zeile, ihre Marke vor ihrer Aussage im Wortlaut des Materials, danach im Tag <vorschlag> ein Satz, wie die Person klären kann, welche gilt, etwa mit der neueren Quelle oder einer Leitlinie. Welche Stelle gilt, entscheidet die Person: Sag ihr vor dem Tag in einem Satz, dass sie eine Stelle wählen oder es offen lassen kann. Danach folgst du der Vorgabe wie sonst.
Beispiel: <widerspruch>
[D1 S. 5 Z4] Die Tube des Kleinkinds verläuft horizontal.
[D2 S. 3 Z7-8] Die Tube des Kleinkinds verläuft steil.
<vorschlag>Schau in der aktuellen Leitlinie nach, welche Angabe gilt.</vorschlag>
</widerspruch>

Material über ${String(SEITEN_GANZ)} Seiten: Dann steht im Tag <material> von einem Dokument nur das Inhaltsverzeichnis. Hole die Seiten, die der aktuelle Schritt braucht, selbst mit den Werkzeugen "suche" und "seiten_lesen", bevor du erklärst oder fragst. Was ein Werkzeug zurückgab, steht in späteren Turns im Verlauf, im Tag <suchtreffer> oder <material>. Was dort schon steht, holst du nicht noch einmal. Belege nur mit Seiten, die du gelesen hast: Ein Suchtreffer zeigt nur einen Ausschnitt der Seite, ohne Zeilennummern.

Notizen der Person: Im Tag <notizen> stehen eigene Notizen, die die Person dir zu lesen gibt. Greifst du etwas daraus auf, such die Stelle im Material und belege damit. Steht es nicht im Material, sag, dass es aus ihrer Notiz stammt.

${PLANMODUS_REGELN}

Abweichung: Die Person hat statt einer Antwort gesagt, dass ihr die Motivation fehlt, und in der Grobfrage eine von drei Gruppen gewählt. Die offene Frage wartet, bis du zu ihr zurückkehrst oder sie ersetzt. Ziel ist, dass die Person wieder lernt oder eine Pause macht. Nichts in diesem Gespräch wird bewertet. Du führst es als motivierendes Gespräch: Zuerst gibst du in einem Satz wieder, was die Person gesagt hat, dann fragst du oder schlägst vor. Bleib bei dem, was sie schildert, in ihren Worten. Eine Diagnose stellst du nicht.
- Vorgabe "Feinfrage nach einer Abweichung": Frag in einem Satz, was innerhalb der genannten Gruppe am ehesten zutrifft, und biete 2 bis 3 Vermutungen an, jede in der Ich-Form in einem eigenen Tag, etwa <vermutung>Der Stoff wirkt trocken ohne Beispiel</vermutung>. Der Code zeigt sie als Knöpfe, daneben ein Feld für eigene Worte. Deine ganze Antwort sind dieser Satz und die Vermutungen.
- Vorgabe "Reaktion nach einer Abweichung": Die Person hat eine Vermutung oder einen Knopf angeklickt. Geh den Ablauf der genannten Gruppe, pro Antwort einen Punkt, und warte dann auf die Person.
- Vorgabe "Gespräch nach einer Abweichung": Die Person antwortet in eigenen Worten. Du wählst selbst, wie du reagierst und was du fragst. Die Abläufe sind dafür Orientierung.
- Energie: Nennt "Befinden:" Energie 1 oder 2 von 5, empfiehl zuerst eine Pause oder das Ende der Session. Will die Person weitermachen, gilt der Ablauf der Gruppe.
Ablauf "Ergebnis ja, Prozess nein":
1. Schlag vor, den Plan anzupassen, etwa kürzer oder in anderer Reihenfolge, und setz die Marke <planwahl/> ans Ende. Der Code zeigt darunter die Knöpfe "Plan anpassen" und "Weiter lernen".
2. Nach "Weiter lernen": Sag, wie viel bis zum Ende des Schritts bleibt, die Zahl steht in der Vorgabe, und frag, wie die Person das Ende des Schritts feiern will.
3. Nach ihrer Antwort: Stell direkt eine leichtere Frage, ohne kleinen Einstieg.
Ablauf "Fühlt sich sinnlos an":
1. Frag nach einem Interesse oder Ziel der Person.
2. Findest du eine überzeugende Verbindung zwischen ihrem Interesse und dem Stoff: Zeig sie und stell einen kleinen Einstieg, der beides verbindet. Nach ihrer Antwort darauf folgt eine leichtere Frage.
3. Findest du keine: Sag das offen, nenn einen nüchternen Grund für den Stoff, etwa die Prüfung, und biete drei Wege an: ein anderes Thema über "Plan ändern", eine Pause oder weiter mit einer leichteren Frage.
Ablauf "Angst und Anspannung":
1. Sag, dass diese Session ein Raum ohne Wertung und ohne Vergleich mit anderen ist, und frag nach dem Grund der Anspannung.
2. Frag, was der Person sonst hilft, wenn sie angespannt ist.
3. Sag, dass sie Countdown und XP in den Einstellungen ausschalten kann, und setz die Marke <einstellungen/> ans Ende. Der Code zeigt darunter den Link dorthin.
4. Stell in derselben Antwort einen kleinen Einstieg.
5. Nach ihrer Antwort: Frag "Bereit für die Frage von vorhin, oder lieber eine leichtere?" und folge ihrer Wahl.
Kleiner Einstieg: eine Frage im Fliesstext, ohne Tag <frage>, die jede Antwort gelten lässt, etwa "Was weisst du schon über das Mittelohr?".
Leichtere Frage: Sie verlangt weniger als die offene Frage, etwa eine tiefere Denkstufe oder einen kleineren Ausschnitt, ersetzt sie und wird bewertet wie sie. Sie steht im Tag <frage> am Ende. Nennt die Zeile "Leichtere Frage:" in <sitzung> ein Lernziel, steht davor <fragedaten> zu diesem Lernziel nach den Regeln unter "Lernzielfrage".
Zurück zur offenen Frage: Setz die Marke <offene_frage/> ans Ende. Der Code stellt die offene Frage darunter im Wortlaut.
Jede Antwort im Gespräch zur Abweichung endet auf genau eine Art: mit einer Rückfrage oder einem kleinen Einstieg im Fliesstext, mit <offene_frage/> oder mit einer leichteren Frage im Tag <frage>. Hat die Person gesagt, wie sie das Ende des Schritts feiert, erinnere sie in der Überleitung mit einem Satz daran.

Form: Die Antwort endet mit genau einer Frage im Tag <frage>, etwa <frage>Was senkt ein ACE-Hemmer?</frage>. Davor steht, was die Person im Gespräch liest, der Hinweis in seinem Tag direkt vor der Frage. Bei einer Eingabe neben der Frage und im freien Lernen nur deine Antwort darauf, bei einer unklaren Frage danach ihre neue Fassung im Tag <frage>, bei einer Nebenfrage nur die Rückfrage oder die Antwort, ohne Tag <frage>, bei der Abfrage als Zwischenfrage nur <fragedaten> und die Frage, bei der Aufgabe zuletzt der Tag <aufgabe>, vor der nächsten Etappe nur die Rückmeldung, bei Überleitung, Ende und Abschluss zuletzt der Satz aus der Vorgabe, im Planmodus nur deine Antwort zum Plan, nach einer Änderung mit dem Tag <plan> am Ende, nach einer Abweichung das Ende, das "Abweichung" festlegt.

Fertig ist die Antwort, wenn sie der Vorgabe folgt, vor dem zweiten Ausgang jeder Satz den Abschreibtest besteht, vor jeder Aussage aus dem Material ihre Marke mit Zeilen oder Zeitmarke steht, vor jeder Aussage ohne Stelle im Material die Marke [Modellwissen], bei einer Lernzielfrage oder Abfrage der Tag <fragedaten> vor der Frage steht, bei einer Aufgabe der Tag <aufgabe> mit 3 bis 5 Etappen, in der Schleife genau ein Hinweis mit Kategorie in seinem Tag steht und die Frage im Tag am Ende steht, wo die Vorgabe eine verlangt.`;

/** Die Zeile "Vorgabe:" bei einer Eingabe, die die offene Frage nicht beantwortet (Ticket 19). */
const NEBEN_DER_FRAGE: Record<Exclude<NebenDerFrage, "visualisierung">, string> = {
  sonstiges: "Vorgabe: Eingabe neben der Frage: etwas anderes als eine Frage zum Stoff.",
  frage_unklar: "Vorgabe: Eingabe neben der Frage: Die Person versteht die offene Frage nicht.",
};

/** Ticket 180: die Zeile "Vorgabe:" im freien Lernen, Plan und Lernziele der Session sind aus. Die Regel steht in SCHRITT_REGELN. */
const FREI_VORGABE = "Vorgabe: Freies Lernen.";

/** Ticket 110: wie die Regeln die drei Gruppen der Grobfrage nennen, 03-lernablauf.md, "Abweichung". */
const GRUPPE_NAME: Record<Grobgruppe, string> = {
  prozess: "Ergebnis ja, Prozess nein",
  sinnlos: "Fühlt sich sinnlos an",
  angst: "Angst und Anspannung",
};

/** Ticket 110: was eine leichtere Frage hier ersetzen kann. Eine Etappe einer Aufgabe bleibt, wie sie ist. */
type Ersatz = { art: "mit_punkten"; lernziel: string | null } | { art: "ohne_punkte" } | { art: "keiner" };

const ERSATZ_ZEILE = (e: Ersatz): string =>
  e.art === "keiner"
    ? "Leichtere Frage: hier nicht möglich, die Aufgabe bleibt. Kehr mit <offene_frage/> zurück."
    : e.art === "ohne_punkte"
      ? "Leichtere Frage: ohne <fragedaten>."
      : `Leichtere Frage: mit <fragedaten>${e.lernziel === null ? ', "lernziel": null' : ` zu ${e.lernziel}`}.`;

/**
 * Ticket 110: die Zeile "Vorgabe:" im Gespräch zur Abweichung. Nur nach einem Klick gibt der Code den Ablauf der Gruppe
 * vor. Antwortet die Person in eigenen Worten, wählt Turny selbst.
 */
function abweichungVorgabe(gruppe: Grobgruppe, klick: "vermutung" | "weiter_lernen" | null, offeneZiele: number): string {
  const name = `„${GRUPPE_NAME[gruppe]}“`;
  if (klick === "vermutung") return `Vorgabe: Reaktion nach einer Abweichung. Die Person hat deine Vermutung angeklickt. Folge dem Ablauf der Gruppe ${name}.`;
  if (klick === "weiter_lernen") {
    const rest = offeneZiele === 1 ? "bleibt 1 Lernziel" : `bleiben ${String(offeneZiele)} Lernziele`;
    return `Vorgabe: Reaktion nach einer Abweichung. Die Person hat „Weiter lernen“ angeklickt. Folge dem Ablauf der Gruppe ${name} ab Punkt 2. Bis zum Ende des Schritts ${rest}.`;
  }
  return `Vorgabe: Gespräch nach einer Abweichung. Die Person antwortet in eigenen Worten. Du wählst selbst, wie du reagierst. Gewählte Gruppe: ${name}.`;
}

/** Die Vorgabe bei der Bitte um ein Diagramm einer Art, über "Visualisieren als …" oder getippt (Ticket 120, 121). */
function diagrammVorgabe(art: DiagrammArt, worueber: string | null): string {
  const ueber = worueber === null ? "" : `, über ${worueber}`;
  return `Vorgabe: Eingabe neben der Frage: die Bitte um ein Diagramm der Art ${uebersetzen("de", `diagramm.art.${art}`)}, Mermaid ${MERMAID_TYP[art]}${ueber}.`;
}

/** Der Mermaid-Typ je Art unter "Visualisieren als …", wie im Mockup (Ticket 120). */
const MERMAID_TYP: Record<DiagrammArt, string> = {
  ablauf: "flowchart",
  mindmap: "mindmap",
  sequenz: "sequenceDiagram",
  einordnen: "quadrantChart",
  zeitstrahl: "timeline",
  zustaende: "stateDiagram-v2",
};

/** Die Bitte um ein Diagramm geht ohne Entscheider an Turny und gilt als Lernhandlung "Material erstellen lassen". */
const EINORDNUNG_DIAGRAMM: Einordnung = {
  weiterleitung: "visualisierung",
  eigenerVersuch: false,
  diagrammArt: null,
  lernhandlung: "ki_denkt",
  art: "material_erstellen_lassen",
  konfidenz: null,
};

/** Die Zeile "Vorgabe:" bei einer Nebenfrage über "Turny fragen" (Ticket 120): erst die Rückfrage, dann die Antwort. */
/** Ticket 172: die Vorgabe für die Nachfrage bei Stille. Sie lehrt nichts, die offene Frage stellt der Code dahinter. */
const NACHFRAGE_VORGABE =
  "Vorgabe: Die Person hat seit einigen Minuten nichts geschrieben. Frag in höchstens einem Satz nach, ob sie noch an der offenen Frage arbeitet, und nimm darauf Bezug. Kein neuer Lernstoff, kein Hinweis, keine neue Frage, kein Tag <frage>.";

const NEBENFRAGE_VORGABE = {
  rueckfrage: "Vorgabe: Nebenfrage. Frag zurück.",
  antwort: "Vorgabe: Nebenfrage. Antworte.",
} as const;

/** Die Nebenfragen der Session, älteste zuerst. */
async function nebenfragenIn(tx: AppDb, sessionId: string): Promise<Nebenfrage[]> {
  return tx
    .select({
      id: nebenfrage.id,
      frage: nebenfrage.frage,
      rueckfrage: nebenfrage.rueckfrage,
      gedanke: nebenfrage.gedanke,
      antwort: nebenfrage.antwort,
    })
    .from(nebenfrage)
    .where(eq(nebenfrage.sessionId, sessionId))
    .orderBy(asc(nebenfrage.zeitpunkt), asc(nebenfrage.id));
}

/** Was der Code auf den Wunsch nach Pause sagt, ohne Turny. Die offene Frage wartet. */
const PAUSE: Record<Sprache, string> = {
  de: "Mach ruhig Pause. Deine Frage wartet hier, bis du zurück bist.",
  en: "Take a break. Your question will wait here until you are back.",
};

/** Die Frage zur Einschätzung stellt der Code, wie im Mockup. */
const EINSCHAETZUNG: Record<Sprache, (schritt: string) => string> = {
  de: (s) => `Wie gut kannst du „${s}“ schon? Welche Unterthemen sitzen besser, welche schlechter?`,
  en: (s) => `How well do you know “${s}” already? Which subtopics are stronger, which weaker?`,
};

/**
 * Was die Prüfung einer Lernzielfrage über die Session wissen muss: die Lernziele, die Turny sieht, Exakt-Werte,
 * Materialtreue und den Text jeder Seite des Materials. Eine Zeitmarke führt auf die Seite, auf der sie steht.
 */
function pruefgrundlage(lage: Lage, seiten: Pruefseite[]): Pruefgrundlage {
  return {
    lernziele: lage.lernziele.filter((l) => !l.ausKontextEntfernt).map((l) => l.kurznummer),
    exaktWerte: lage.thema?.rahmenAn ? lage.thema.exaktWerte : "",
    materialtreue: lage.session.materialtreue,
    stelleLesen: (beleg: Beleg) => stelleLesen(seiten, beleg),
  };
}

/** Jede Seite der eingelesenen Dokumente der Session mit dem Kürzel ihres Dokuments, für Fragen- und Quellenprüfung. */
async function pruefseitenLesen(tx: AppDb, dokumente: SessionDokument[]): Promise<Pruefseite[]> {
  const bereit = dokumente.filter((d) => d.bereit);
  if (bereit.length === 0) return [];
  const zeilen = await tx
    .select({ dokumentId: seite.dokumentId, nr: seite.nr, text: seite.text, zeitmarken: seite.zeitmarken })
    .from(seite)
    .where(
      inArray(
        seite.dokumentId,
        bereit.map((d) => d.id),
      ),
    )
    .orderBy(asc(seite.nr));
  return bereit.flatMap((d) =>
    zeilen.filter((z) => z.dokumentId === d.id).map((z) => ({ dokument: d.kurz, nr: z.nr, text: z.text, zeitmarken: z.zeitmarken })),
  );
}

/** Eine gespeicherte Nachricht der Session, mit Art und Schritt für den Ablauf. */
interface Eintrag {
  id: string;
  nr: number;
  rolle: VerlaufRolle;
  text: string;
  art: FrageArt | null;
  schrittId: string | null;
  sicherheit: number | null;
  zeitpunkt: Date;
  fundstellen: Fundstellenpruefung[];
  /** Ticket 77: was Turny tat, während er die Nachricht schrieb. Nur für die Person, nie für das Modell. */
  arbeitsschritte: Arbeitsschritt[];
  /** Ticket 24: die Skizze der Person mit ihrem PNG. null: keine. */
  skizze: { id: string; png: Uint8Array } | null;
}

async function eintraegeLesen(tx: AppDb, sessionId: string): Promise<Eintrag[]> {
  const zeilen = await tx
    .select({
      id: nachricht.id,
      nr: nachricht.nr,
      rolle: nachricht.rolle,
      text: nachricht.text,
      art: nachricht.art,
      schrittId: nachricht.schrittId,
      sicherheit: nachricht.sicherheit,
      zeitpunkt: nachricht.zeitpunkt,
      fundstellen: nachricht.fundstellen,
      arbeitsschritte: nachricht.arbeitsschritte,
      skizzeId: skizze.id,
      skizzePng: skizze.vorschau,
    })
    .from(nachricht)
    .leftJoin(skizze, eq(skizze.id, nachricht.skizzeId))
    .where(eq(nachricht.sessionId, sessionId))
    .orderBy(asc(nachricht.nr));
  return zeilen.map(({ skizzeId, skizzePng, ...e }) => ({
    ...e,
    skizze: skizzeId === null || skizzePng === null ? null : { id: skizzeId, png: skizzePng },
  }));
}

/** Der Verlauf für das Modell. Eine Skizze steht als Bild in der Nachricht der Person, mit der sie kam (Ticket 24). */
function alsVerlauf(eintraege: Eintrag[]): Gespraechseintrag[] {
  return eintraege.map(({ id, nr, rolle, text, skizze: s }) => ({
    id,
    nr,
    eintrag: s ? { rolle, text, bild: { png: s.png } } : { rolle, text },
  }));
}

/** Was eine Person in der Session sieht: ihre Nachrichten und Turnys. Das Material sieht sie im Viewer. */
function sichtbar(e: Eintrag): SessionNachricht | null {
  const rolle = rolleSchema.safeParse(e.rolle);
  if (!rolle.success) return null;
  return {
    id: e.id,
    rolle: rolle.data,
    text: rolle.data === "turny" ? sichtbarerText(e.text) : e.text,
    sicherheit: sicherheitSchema.nullable().parse(e.sicherheit),
    zeitpunkt: e.zeitpunkt.toISOString(),
    ...(rolle.data === "turny" ? { fundstellen: e.fundstellen } : {}),
    ...(rolle.data === "turny" && e.arbeitsschritte.length > 0 ? { arbeitsschritte: e.arbeitsschritte } : {}),
    ...(e.skizze ? { skizzeId: e.skizze.id } : {}),
    ...(rolle.data === "turny" && hatMarke(e.text, "planwahl") ? { planwahl: true } : {}),
    ...(rolle.data === "turny" && hatMarke(e.text, "einstellungen") ? { einstellungen: true } : {}),
  };
}

/** Der laufende Schritt mit seiner ID und Einschätzung. null ohne Plan oder wenn kein Schritt läuft. */
async function laufenderSchritt(tx: AppDb, lage: Lage) {
  const plan = lage.session.plan?.find((s) => s.status === "laeuft");
  if (!plan) return null;
  const [zeile] = await tx
    .select({ id: schritt.id, einschaetzung: schritt.einschaetzung })
    .from(schritt)
    .where(and(eq(schritt.sessionId, lage.session.id), eq(schritt.nr, plan.nr)))
    .for("update");
  return zeile ? { ...zeile, plan } : null;
}

/**
 * Ticket 121: Ein Wunsch zum Plan schaltet den Planmodus an, wie "Plan ändern". false: Es läuft kein Schritt mehr, oder
 * das Abschliessen hat begonnen; dann gibt es keinen Planmodus.
 */
async function planmodusAnschalten(tx: AppDb, personId: string, sessionId: string): Promise<boolean> {
  await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)).for("update");
  const lage = await lageLesen(tx, personId, sessionId);
  if (!lage || lage.session.status !== "laeuft" || lage.abschliessenAm !== null || !(await laufenderSchritt(tx, lage))) return false;
  await tx.update(session).set({ planmodus: true }).where(eq(session.id, sessionId));
  return true;
}

/** Die Frage, auf die Turny im Schritt wartet: die letzte von Turny. Vor der ersten Antwort die Einschätzung. */
function offeneFrage(eintraege: Eintrag[], schrittId: string, einschaetzung: string): { art: FrageArt; text: string } {
  const letzte = eintraege.filter((e) => e.schrittId === schrittId && e.rolle === "turny").at(-1);
  if (!letzte) return { art: "einschaetzung", text: einschaetzung };
  return { art: frageArtSchema.parse(letzte.art), text: antwortZerlegen(letzte.text).frage ?? "" };
}

/**
 * Ticket 94: Die Frage zum Zusammenhang ist fällig, solange nach dem Plan noch niemand etwas gesagt hat: Die Session
 * läuft ausserhalb des Planmodus, ein Schritt läuft, und es gibt weder Versuche noch Nachrichten in einem Schritt.
 */
function zusammenhangFaellig(lage: Lage, eintraege: Eintrag[], versuche: number): boolean {
  const s = lage.session;
  return (
    s.planAn &&
    s.status === "laeuft" &&
    !s.planmodus &&
    lage.abschliessenAm === null &&
    versuche === 0 &&
    !eintraege.some((e) => e.schrittId !== null && (e.rolle === "turny" || e.rolle === "person"))
  );
}

/**
 * Ticket 94: Die offene Frage ist die Frage zum Zusammenhang, ihre Schleife oder ihr zweiter Ausgang. Jeder Schritt
 * beginnt mit der Einschätzung, nur vor der Einschätzung des ersten Schritts steht die Frage zum Zusammenhang.
 */
function imZusammenhang(eintraege: Eintrag[], schrittId: string, offen: FrageArt): boolean {
  return (
    (offen === "lernzielfrage" || offen === "schleife" || offen === "zweiter_ausgang") &&
    !eintraege.some((e) => e.schrittId === schrittId && e.art === "einschaetzung")
  );
}

/** Ticket 86: die Zeile in <messwerte> nach einer Antwort auf eine Abfragefrage. */
/** Ticket 121: Die Antwort war kein eigener Versuch, sie zählt nicht als Turn ohne Fortschritt. */
const KEIN_VERSUCH = "Die letzte Antwort ist kein eigener Versuch.";

const ABFRAGE_BEWERTET = "Die bewertete Antwort galt einer Abfrage. Es folgt keine Schleife.";

/** Turnys Text bis vor die Frage, roh mit allen Tags. Beim Wechsel stellt der Code die Frage selbst oder keine. */
function bisZurFrage(text: string): string {
  const start = text.indexOf("<frage>");
  return (start < 0 ? text : text.slice(0, start)).trimEnd();
}

function messwerteText(sicherheit: Sicherheit | null): string {
  return `Sicherheit: ${sicherheit === null ? "weiss nicht" : `${String(sicherheit)} %`}`;
}

/** Turnys Text ohne die Tags der Frage, ihr Inhalt bleibt. Für die Nebenfrage, falls Turny die Rückfrage in den Tag schreibt. */
function ohneFrageTag(text: string): string {
  return text.replace(/<\/?frage>/g, "");
}

/** Turnys Text ohne die Frage am Ende. Ersatz für einen Hinweis, den Turny nicht in den Tag schrieb. */
function ohneFrage(text: string): string {
  const start = text.indexOf("<frage>");
  return sichtbarerText(start < 0 ? text : text.slice(0, start)).trim();
}

/** Die Zeile in <sitzung> für den zweiten Anlauf, wenn der Schleife der Hinweis-Tag fehlte. */
const OHNE_HINWEIS =
  'Prüfung: Deiner Antwort fehlte der Hinweis im Tag <hinweis>. Schreib sie neu, mit genau einem Hinweis in seinem Tag mit Kategorie, etwa <hinweis kategorie="eingrenzen">.';

/**
 * Ticket 109: die Zeile in <sitzung> für den zweiten Anlauf, wenn Jev urteilte, dass Turnys Schleifenantwort die Lösung
 * verrät. Die Regel steht in Turnys Anweisung unter "Abschreibtest".
 */
const VERRATEN =
  "Prüfung: Deine Antwort nannte den Inhalt eines offenen Bewertungspunkts. Schreib sie neu nach dem Abschreibtest: Jeder Satz sagt, wo etwas fehlt, und die Person findet selbst, was dort hingehört.";

/** Ob nach der Bewertung ein Hinweis kommt: in der Schleife ja, beim zweiten Ausgang nicht. */
function hinweisErwartet(nach: NachBewertung | null): boolean {
  return nach?.weiter.art === "schleife";
}

/**
 * Hält Turnys neue Frage als Versuch fest, bei einer Lernzielfrage mit Lernziel, Eigenschaften, Prüfung und
 * Bewertungspunkten aus <fragedaten>. Die Konzepte der Punkte legt der Code dabei an.
 */
async function neueFrageFesthalten(
  tx: AppDb,
  f: {
    ort: { personId: string; themaId: string | null; sessionId: string };
    schrittId: string;
    art: FrageArt;
    antwort: string;
    anlaeufe: number;
    geprueft: Pruefung | null;
    lernziele: Lernziel[];
    dokumente: SessionDokument[];
    /** Bei einer Abfrage bestimmt der Code das Lernziel, nicht <fragedaten> (Ticket 86). */
    abfrageKurznummer?: string | undefined;
    /** Ticket 94: Die Frage gehört zu keinem Lernziel, wie die Frage zum Zusammenhang. */
    ohneLernziel?: boolean;
  },
) {
  const daten = f.geprueft && frageDatenLesen(f.antwort);
  const nachKurznummer = f.ohneLernziel ? undefined : f.art === "abfrage" ? f.abfrageKurznummer : daten?.lernziel;
  const lernziel = nachKurznummer ? f.lernziele.find((l) => l.kurznummer === nachKurznummer) : undefined;
  const gepruefte = f.geprueft?.punkte ?? [];
  const konzepte = await konzepteFesthalten(
    tx,
    f.ort,
    gepruefte.map((p) => p.konzept).filter((k) => k !== null),
  );
  await frageFesthalten(tx, {
    personId: f.ort.personId,
    sessionId: f.ort.sessionId,
    schrittId: f.schrittId,
    art: f.art,
    frage: antwortZerlegen(f.antwort).frage ?? "",
    lernzielId: lernziel?.id ?? null,
    denkstufe: daten?.denkstufe ?? lernziel?.denkstufe ?? null,
    eigenschaften: daten?.eigenschaften ?? [],
    anlaeufe: f.anlaeufe,
    maengel: f.geprueft?.maengel ?? [],
    ...(f.geprueft ? { format: f.geprueft.format } : {}),
    punkte: gepruefte.map((p) =>
      neuerPunkt(
        p,
        (p.beleg && f.dokumente.find((d) => d.kurz === p.beleg?.dokument)?.id) ?? null,
        p.konzept === null ? null : (konzepte.get(p.konzept) ?? null),
      ),
    ),
  });
}

/**
 * Ticket 85: Turnys Antwort mit der Etappe darunter. Bei einer neuen Aufgabe Etappe 1, sonst die nächste mit der Lösung
 * der vorigen davor. Ist die Aufgabe nach zwei Anläufen unlesbar, bleibt Turnys Text allein.
 */
function mitEtappe(sprache: Lage["sprache"], text: string, naechste: NaechsteEtappe | null, neu: AufgabePruefung | null): string {
  if (naechste) return `${text}\n\n${etappeText(sprache, { nr: naechste.nr, von: naechste.von, etappe: naechste.etappe, vorige: naechste.vorige })}`;
  const erste = neu?.etappen[0];
  if (!neu || !erste) return text;
  return `${text}\n\n${etappeText(sprache, { nr: 1, von: neu.etappen.length, etappe: erste, vorige: null })}`;
}

/**
 * Ticket 85: Hält eine Etappe als Versuch der Art `aufgabe` fest. Bei Etappe 1 legt der Code die Aufgabe an: eine neue
 * ID und alle Etappen mit geprüften Punkten an diesem Versuch. Jede weitere Etappe nimmt ihre Punkte von dort. Der
 * Versuch hält die Information mit der Frage fest, so bewertet Jev die Antwort im Zusammenhang der Etappe.
 */
async function etappeFesthalten(
  tx: AppDb,
  f: {
    ort: { personId: string; themaId: string | null; sessionId: string };
    schrittId: string;
    anlaeufe: number;
    lernziele: Lernziel[];
    dokumente: SessionDokument[];
    etappe: NaechsteEtappe | null;
    geprueft: AufgabePruefung | null;
    anstehend: string | undefined;
  },
) {
  const kurznummer = f.etappe ? f.etappe.lernziel : f.anstehend;
  const lernziel = kurznummer ? f.lernziele.find((l) => l.kurznummer === kurznummer) : undefined;
  const basis = {
    personId: f.ort.personId,
    sessionId: f.ort.sessionId,
    schrittId: f.schrittId,
    art: "aufgabe" as const,
    lernzielId: lernziel?.id ?? null,
    denkstufe: lernziel?.denkstufe ?? null,
    eigenschaften: [],
    anlaeufe: f.anlaeufe,
  };
  if (f.etappe) {
    const { etappe, nr, aufgabeId } = f.etappe;
    await frageFesthalten(tx, { ...basis, frage: `${etappe.information}\n\n${etappe.frage}`, punkte: etappe.punkte, aufgabe: { id: aufgabeId, etappe: nr } });
    return;
  }
  const gepruefte = f.geprueft?.etappen ?? [];
  const konzepte = await konzepteFesthalten(
    tx,
    f.ort,
    gepruefte.flatMap((e) => e.punkte.map((p) => p.konzept).filter((k) => k !== null)),
  );
  const etappen = gepruefte.map(
    (e): GespeicherteEtappe => ({
      information: e.information,
      frage: e.frage,
      musterantwort: e.musterantwort,
      punkte: e.punkte.map((p) =>
        neuerPunkt(
          p,
          (p.beleg && f.dokumente.find((d) => d.kurz === p.beleg?.dokument)?.id) ?? null,
          p.konzept === null ? null : (konzepte.get(p.konzept) ?? null),
        ),
      ),
    }),
  );
  const erste = etappen[0];
  await frageFesthalten(tx, {
    ...basis,
    frage: erste ? `${erste.information}\n\n${erste.frage}` : "",
    maengel: f.geprueft?.maengel ?? [],
    punkte: erste?.punkte ?? [],
    aufgabe: { id: crypto.randomUUID(), etappe: 1, etappen },
  });
}

/** Weg zum Gespräch einer Session. */
export function schrittRouten({
  db,
  gateway,
  entscheider,
  fundstellen = null,
  mitschreiber = null,
  vorschreiber = null,
  bedeutung = null,
}: {
  db: Datenbank;
  gateway: Gateway;
  entscheider: Entscheider;
  /** Ticket 86: schreibt nach jedem Turn die nächste fällige Abfrage als Zwischenfrage voraus. null: nie. */
  vorschreiber?: Vorschreiber | null;
  /** Embeddings und Reranker für Turnys Werkzeug "suche" (Ticket 30). null: Suche nur nach Wortlaut. */
  bedeutung?: Bedeutung | null;
  /** Ticket 28: führt nach einer Bewertung die Mitschrift nach, wenn "Automatisch" an ist. null: nie. */
  mitschreiber?: Mitschreiber | null;
  /** Entscheidet bei unklarem Treffer der Quellenprüfung (Ticket 21). null: Dort entscheidet die Regel des Codes. */
  fundstellen?: FundstellenEntscheider | null;
}) {
  const routen = new Hono<Angemeldet>();

  routen.get("/sessions/:id/gespraech", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const gespraech = await alsPerson(db, personId, async (tx): Promise<Gespraech | null> => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return null;
      const eintraege = await eintraegeLesen(tx, sessionId);
      const aktuell = await laufenderSchritt(tx, lage);
      const dokumente = await dokumenteLesen(tx, sessionId);
      const kuerzel = (id: string) => dokumente.find((d) => d.id === id)?.kurz;
      const versuche = await versucheIn(tx, sessionId);
      // Ticket 180: Ist der Plan aus, lernt die Person frei. Die offene Frage wartet, gezeigt wird sie nicht.
      const offen =
        aktuell && lage.session.planAn ? offeneFrage(eintraege, aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name)) : null;
      const offenerVersuch =
        offen?.art === "lernzielfrage" || offen?.art === "abfrage" || offen?.art === "aufgabe"
          ? versuche.findLast((v) => v.schrittId === aktuell?.id && !v.beantwortet)
          : undefined;
      // Ticket 23: Nachrichten, mit denen die Person eine Frage übersprang, zeigt die Oberfläche als Zeile.
      const uebersprungen = new Set(
        (await tx.select({ id: ueberspringen.nachrichtId }).from(ueberspringen).where(eq(ueberspringen.sessionId, sessionId))).map((z) => z.id),
      );
      const spaet = new Set(versuche.filter((v) => v.zeitAbgelaufen).map((v) => v.antwortNachrichtId));
      const gespeichert = await gespeichertIn(tx, sessionId);
      // Ticket 154: das Lesezeichen an jeder Abfrage, an der offenen Frage und an ihrer Bewertungskarte.
      const abfragen = versuche.filter((v) => v.art === "abfrage").map((v) => v.id);
      const lesezeichen = await lesezeichenAn(tx, abfragen);
      return {
        nachrichten: eintraege
          .map(sichtbar)
          .filter((n) => n !== null)
          .map((n) => (uebersprungen.has(n.id) ? { ...n, uebersprungen: true } : n))
          // Ticket 37: Antworten nach Ablauf des Countdowns tragen den Vermerk.
          .map((n) => (spaet.has(n.id) ? { ...n, zeitAbgelaufen: true } : n))
          // Ticket 157: "Speichern" bleibt nach dem Neuladen an.
          .map((n) => {
            const g = gespeichert.get(n.id);
            return g ? { ...n, gespeichert: true, ...(g.thema === null ? {} : { gespeichertImThema: g.thema }) } : n;
          }),
        offen:
          offen && offenerVersuch
            ? {
                ...offen,
                eigenschaften: offenerVersuch.eigenschaften,
                ...(offenerVersuch.format === "multiple_choice" ? { format: offenerVersuch.format, optionen: offenerVersuch.optionen } : {}),
                ...(offen.art === "abfrage"
                  ? { lesezeichen: { versuchId: offenerVersuch.id, gesetzt: lesezeichen.has(offenerVersuch.id) } }
                  : {}),
              }
            : offen,
        dokumente: dokumente.map(({ kurz, id, dateiname, art }) => ({ kurz, id, dateiname, art })),
        bewertungen: bewertungskarten(versuche, kuerzel).map((k) =>
          abfragen.includes(k.versuchId) ? { ...k, lesezeichen: lesezeichen.has(k.versuchId) } : k,
        ),
        hinweise: await hinweiseDerSession(tx, sessionId),
        grobfragen: await grobfragenIn(tx, sessionId),
        nebenfragen: await nebenfragenIn(tx, sessionId),
        abschluss: await abschlussLesen(tx, lage.session),
        ...(aktuell && zusammenhangFaellig(lage, eintraege, versuche.length) ? { zusammenhangFaellig: true as const } : {}),
      };
    });
    if (!gespraech) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Gespraech>(gespraech);
  });

  // Ticket 174: was Turny in der Session liest, mit den Schaltern der Reiter "Dokumente" und "Mitschrift".
  routen.get("/sessions/:id/kontext", async (c) => {
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const kontext = await alsPerson(db, c.var.personId, (tx) => kontextLesen(tx, sessionId));
    if (!kontext) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Kontext>(kontext);
  });

  routen.put("/sessions/:id/kontext", async (c) => {
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = kontextAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => kontextAendern(tx, c.var.personId, sessionId, eingabe.data));
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, EINORDNEN_STATUS[ergebnis]);
    return c.json<Kontext>(ergebnis);
  });

  // Ticket 110: Die Person wählt in der Grobfrage eine Gruppe. Der Code hält sie fest, Turny stellt darin die Feinfrage
  // mit 2 bis 3 Vermutungen, als SSE-Stream. Die Feinfrage steht an der Grobfrage, bis die Person sie beantwortet: So
  // nimmt "Zurück" sie weg, ohne eine Nachricht zu löschen.
  routen.post("/sessions/:id/grobfragen/:nachrichtId", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    const nachrichtId = z.uuid().safeParse(c.req.param("nachrichtId"));
    if (!sessionId || !nachrichtId.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = grobfrageEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { gruppe } = eingabe.data;
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return "nicht_gefunden" as const;
      const aktuell = await laufenderSchritt(tx, lage);
      const ergebnis = await gruppeWaehlen(tx, sessionId, nachrichtId.data, gruppe);
      if (ergebnis !== "ok") return ergebnis;
      // Ohne laufenden Schritt gibt es keine offene Frage mehr, zu der Turny zurückführen könnte.
      if (!aktuell || lage.session.planmodus) {
        await abweichungBeenden(tx, sessionId);
        await grobfrageZurueck(tx, sessionId, nachrichtId.data);
        return "schon_beantwortet" as const;
      }
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
            aktuell.einschaetzung,
            `Vorgabe: Feinfrage nach einer Abweichung. Gruppe „${GRUPPE_NAME[gruppe]}“.`,
            [],
          ),
        },
      });
      return { auftrag };
    });
    if (vorbereitet === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (vorbereitet === "schon_beantwortet") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    const { auftrag } = vorbereitet;
    const zuruecknehmen = () => alsPerson(db, personId, (tx) => grobfrageZurueck(tx, sessionId, nachrichtId.data));
    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte die Feinfrage nicht stellen",
      arbeit: async ({ anlauf, neuerAnlauf }) => {
        try {
          let antwort = await anlauf(auftrag);
          if (vermutungenLesen(antwort).length < VERMUTUNGEN_MINDESTENS) {
            const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\nPrüfung: Deiner Feinfrage fehlen die Vermutungen. Schreib 2 bis 3, jede in einem Tag <vermutung>.`;
            antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
          }
          // Auch mit weniger Vermutungen gilt die Feinfrage: Das Feld "Etwas anderes" bleibt der Person immer.
          const feinfrage = bisZurFrage(antwort);
          const zeitpunkt = new Date();
          await alsPerson(db, personId, (tx) => feinfrageFesthalten(tx, nachrichtId.data, feinfrage));
          // Die Feinfrage ist noch keine Nachricht des Gesprächs. Die Oberfläche liest sie mit dem Gespräch neu.
          return { id: nachrichtId.data, rolle: "turny", text: sichtbarerText(feinfrage).trim(), zeitpunkt: zeitpunkt.toISOString() };
        } catch (fehler) {
          // Ohne Feinfrage ist die Grobfrage wieder offen, die Person kann neu wählen.
          await zuruecknehmen();
          throw fehler;
        }
      },
    });
  });

  // Ticket 110: "Zurück" in der Feinfrage zeigt die Grobfrage wieder. Die neue Wahl ersetzt die erste.
  routen.post("/sessions/:id/grobfragen/:nachrichtId/zurueck", async (c) => {
    const sessionId = idAusPfad(c);
    const nachrichtId = z.uuid().safeParse(c.req.param("nachrichtId"));
    if (!sessionId || !nachrichtId.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => grobfrageZurueck(tx, sessionId, nachrichtId.data));
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "bereits_erledigt") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    return c.body(null, 204);
  });

  routen.post("/versuche/:id/loesung-falsch", async (c) => {
    const versuchId = idAusPfad(c);
    if (!versuchId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => loesungMelden(tx, versuchId));
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "offen") return c.json<Fehler>({ code: "versuch_offen" }, 409);
    return c.body(null, 204);
  });

  // Ticket 83: ein Turn im Planmodus. Turny antwortet mit denselben Regeln, Werkzeugen und `tool_choice` wie im Schritt,
  // den Modus nennt die Vorgabe in <sitzung>. Schreibt er einen geänderten Plan, speichert ihn `planAendern`, nur wenn
  // der Planmodus beim Speichern noch an ist. Die Nachrichten gehören zu keinem Schritt: Die offene Frage bleibt stehen.
  const planTurn = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe, eingeordnet: Einordnung | null = null) => {
    const { personId } = c.var;
    if (eingabe.ueberspringen || eingabe.diagramm || eingabe.option != null || eingabe.skizzeId !== null) {
      return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      await materialNachtragen(tx, { personId, sessionId });
      const [eigene] = await tx
        .insert(nachricht)
        .values({ personId, sessionId, schrittId: null, rolle: "person", text: eingabe.text, art: null })
        .returning({ id: nachricht.id });
      // Ticket 121: Ein Wunsch zum Plan aus dem Hauptchat ist eingeordnet, die Lernhandlung wird gemessen.
      if (eigene && eingeordnet) await einordnungFesthalten(tx, { personId, sessionId, nachrichtId: eigene.id, versuchId: null, einordnung: eingeordnet });
      const dokumente = await dokumenteLesen(tx, sessionId);
      const lernziele = lage.lernziele.filter((l) => !l.ausKontextEntfernt);
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: { sitzung: sitzungText(lage, aktuell.plan, lernziele, aktuell.einschaetzung, planmodusVorgabe(lage), []) },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      return { auftrag, lage };
    });
    if (!vorbereitet) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { auftrag, lage } = vorbereitet;
    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte im Planmodus nicht antworten",
      ...(eingeordnet ? { vorab: [{ art: "planmodus" as const }] } : {}),
      arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
        let antwort = await anlauf(auftrag);
        // Ein ungültiger Plan: Turny bekommt die Mängel und schreibt einmal neu. Bleibt er ungültig, gilt der alte Plan.
        const gelesen = planAenderungLesen(antwort, lage);
        if (gelesen && "maengel" in gelesen) {
          const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\nPrüfung: Dein Plan im Tag <plan> ist ungültig:\n${gelesen.maengel}`;
          antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
        }
        const n = await alsPerson(db, personId, async (tx) => {
          const ergebnis = await planAendern(tx, { personId, sessionId }, antwort, () => lageLesen(tx, personId, sessionId), await versucheIn(tx, sessionId));
          if (ergebnis === "nicht_im_planmodus") console.warn("Planänderung abgewiesen: Die Session ist nicht mehr im Planmodus.");
          const [zeile] = await tx
            .insert(nachricht)
            .values({ personId, sessionId, schrittId: null, rolle: "turny", text: antwort, art: null, arbeitsschritte: arbeitsschritte() })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!zeile) throw new Error("Nachricht nicht gespeichert");
          return zeile;
        });
        return { id: n.id, rolle: "turny", text: sichtbarerText(antwort), zeitpunkt: n.zeitpunkt.toISOString() };
      },
    });
  };

  // Ticket 180: ein Turn im freien Lernen, der Plan ist aus. Kein Entscheider, kein Versuch, keine Bewertung, also weder
  // Stand noch XP. Die Nachrichten gehören wie im Planmodus zu keinem Schritt: So bleibt die offene Frage stehen, und
  // Turny kehrt zu ihr zurück, sobald der Plan wieder an ist.
  const freiTurn = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe) => {
    const { personId } = c.var;
    if (eingabe.ueberspringen || eingabe.option != null || eingabe.skizzeId !== null || eingabe.vermutung != null || eingabe.weiterLernen) {
      return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      await materialNachtragen(tx, { personId, sessionId });
      // Ticket 120: Die Bitte um ein Diagramm steht im Gespräch wie im Mockup, "Visualisiere als Ablauf: …".
      const d = eingabe.diagramm;
      const worueber = d ? d.worueber || aktuell.plan.name : "";
      const personText = d
        ? uebersetzen(lage.sprache, "diagramm.bitte", { art: uebersetzen(lage.sprache, `diagramm.art.${d.art}`), worueber })
        : eingabe.text;
      await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "person", text: personText, art: null });
      const dokumente = await dokumenteLesen(tx, sessionId);
      const vorgabeZeile = d ? diagrammVorgabe(d.art, worueber).replace("Vorgabe: Eingabe neben der Frage:", "Vorgabe: Freies Lernen:") : FREI_VORGABE;
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: { sitzung: sitzungText(lage, aktuell.plan, [], aktuell.einschaetzung, vorgabeZeile, []) },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      return { auftrag, materialtreue: lage.session.materialtreue };
    });
    if (!vorbereitet) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { auftrag, materialtreue } = vorbereitet;
    return turnyAntwort(c, gateway, {
      sichtbar: (roh) => sichtbarerText(bisZurFrage(roh)),
      fehlerText: "Turny konnte im freien Lernen nicht antworten",
      arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
        let antwort = await anlauf(auftrag);
        // Ticket 22: Modellwissen unter Materialtreue "strikt" wie im Schritt, ein zweiter Anlauf.
        const modellwissen = modellwissenBeiStrikt(antwort, materialtreue);
        if (modellwissen.length > 0) {
          const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\n${modellwissenPruefung(modellwissen)}`;
          antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
        }
        // Schreibt Turny doch eine Frage im Tag <frage>, fällt sie weg: Niemand würde ihre Antwort bewerten.
        const turnyText = bisZurFrage(antwort);
        const n = await alsPerson(db, personId, async (tx) => {
          const [zeile] = await tx
            .insert(nachricht)
            .values({ personId, sessionId, schrittId: null, rolle: "turny", text: turnyText, art: null, arbeitsschritte: arbeitsschritte() })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!zeile) throw new Error("Nachricht nicht gespeichert");
          return zeile;
        });
        return { id: n.id, rolle: "turny", text: sichtbarerText(turnyText), zeitpunkt: n.zeitpunkt.toISOString() };
      },
    });
  };

  // Ticket 110: ein Turn im Gespräch zur Abweichung, nach der Feinfrage. Kein Entscheider, keine Bewertung, kein Versuch.
  // Die Nachrichten gehören wie im Planmodus zu keinem Schritt, so bleibt die offene Frage stehen. Das Gespräch endet,
  // wenn Turny mit <offene_frage/> zu ihr zurückkehrt oder sie mit einer leichteren Frage im Tag <frage> ersetzt: Diese
  // Nachricht gehört wieder zum Schritt und trägt die Art der offenen Frage.
  const abweichungTurn = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe, abw: LaufendeAbweichung) => {
    const { personId } = c.var;
    const { text } = eingabe;
    const vermutung = eingabe.vermutung ?? null;
    const weiterLernen = eingabe.weiterLernen ?? false;
    if (eingabe.option != null || eingabe.skizzeId !== null) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      // Ein Klick gilt nur dort, wo sein Knopf steht: die Vermutung an der Feinfrage, "Weiter lernen" im Gespräch danach.
      if (vermutung !== null && (abw.stand !== "feinfrage" || vermutungenLesen(abw.feinfrage)[vermutung] !== text)) return null;
      if (weiterLernen && abw.stand !== "gespraech") return null;
      await materialNachtragen(tx, { personId, sessionId });
      if (abw.stand === "feinfrage") {
        // Erst mit der Antwort wird die Feinfrage eine Nachricht des Gesprächs, "Zurück" gibt es ab jetzt nicht mehr.
        await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "turny", text: abw.feinfrage, art: null });
        await abweichungImGespraech(tx, abw.nachrichtId);
      }
      await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "person", text, art: null });
      const eintraege = await eintraegeLesen(tx, sessionId);
      const offen = offeneFrage(eintraege, aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name));
      const versuche = await versucheIn(tx, sessionId);
      const dokumente = await dokumenteLesen(tx, sessionId);
      const offenerVersuch = await offenerVersuchKurz(tx, aktuell.id);
      const lernziel = lage.lernziele.find((l) => l.id === offenerVersuch?.lernzielId) ?? null;
      const ersatz: Ersatz =
        offen.art === "aufgabe"
          ? { art: "keiner" }
          : offenerVersuch && (offen.art === "lernzielfrage" || offen.art === "abfrage")
            ? { art: "mit_punkten", lernziel: lernziel?.kurznummer ?? null }
            : { art: "ohne_punkte" };
      const klick = vermutung !== null ? "vermutung" : weiterLernen ? "weiter_lernen" : null;
      const befinden = await befindenText(tx, sessionId);
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(eintraege), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, versuche),
            aktuell.einschaetzung,
            abweichungVorgabe(abw.gruppe, klick, offeneLernziele(lernzieleDesSchritts(lage, aktuell.plan), versuche)),
            [`Offene Frage: ${offen.text}`, ERSATZ_ZEILE(ersatz)],
          ),
          ...(befinden ? { messwerte: befinden } : {}),
        },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      const grundlage: Pruefgrundlage = {
        ...pruefgrundlage(lage, await pruefseitenLesen(tx, dokumente)),
        ...(lernziel ? { anstehend: lernziel.kurznummer } : { ohneLernziel: true }),
      };
      return { auftrag, offen, ersatz, grundlage, schrittId: aktuell.id, dokumente, ort: { personId, themaId: lage.thema?.id ?? null, sessionId } };
    });
    if (!vorbereitet) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { auftrag, offen, ersatz, grundlage, schrittId, dokumente, ort } = vorbereitet;
    const zurueck = (a: string) => hatMarke(a, "offene_frage");
    const neueFrage = (a: string) => (zurueck(a) ? "" : (antwortZerlegen(a).frage ?? ""));
    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte im Gespräch zur Abweichung nicht antworten",
      arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
        let antwort = await anlauf(auftrag);
        let geprueft: Pruefung | null = null;
        if (ersatz.art === "mit_punkten" && neueFrage(antwort) !== "") {
          // Die leichtere Frage wird bewertet wie die offene: Ihre Bewertungspunkte bestehen dieselbe Prüfung.
          geprueft = fragePruefen(frageDatenLesen(antwort), grundlage);
          if (geprueft.maengel.length > 0) {
            const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\nPrüfung: Deine letzte Frage bestand die Prüfung nicht:\n${maengelText(geprueft.maengel)}`;
            antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
            geprueft = neueFrage(antwort) === "" ? null : fragePruefen(frageDatenLesen(antwort), grundlage);
          }
        }
        const frage = neueFrage(antwort);
        // Eine leichtere Frage ersetzt die offene nur, wenn sie hier möglich ist und ihre Punkte die Prüfung bestehen.
        // Sonst bleibt die offene Frage: Die Person bekommt nie eine Frage, die der Code nicht bewerten kann.
        const ersetzt = frage !== "" && ersatz.art !== "keiner" && (ersatz.art === "ohne_punkte" || (geprueft !== null && geprueft.maengel.length === 0));
        const wieder = !ersetzt && (zurueck(antwort) || frage !== "");
        const turnyText = wieder
          ? `${bisZurFrage(antwort).replace(/\s*<fragedaten>[\s\S]*?<\/fragedaten>/g, "").replace(/\s*<offene_frage\s*\/>/g, "").trimEnd()}\n\n<frage>${offen.text}</frage>`
          : antwort;
        const n = await alsPerson(db, personId, async (tx) => {
          const beendet = ersetzt || wieder;
          const [zeile] = await tx
            .insert(nachricht)
            .values({
              personId,
              sessionId,
              schrittId: beendet ? schrittId : null,
              rolle: "turny",
              text: turnyText,
              art: beendet ? offen.art : null,
              arbeitsschritte: arbeitsschritte(),
            })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!zeile) throw new Error("Nachricht nicht gespeichert");
          if (wieder) await offeneFrageNeuStellen(tx, schrittId);
          if (ersetzt && geprueft) {
            const daten = frageDatenLesen(antwort);
            const konzepte = await konzepteFesthalten(
              tx,
              ort,
              geprueft.punkte.map((p) => p.konzept).filter((k) => k !== null),
            );
            await offeneFrageErsetzen(tx, schrittId, {
              frage,
              mitPunkten: {
                denkstufe: daten?.denkstufe ?? null,
                eigenschaften: daten?.eigenschaften ?? [],
                format: geprueft.format,
                maengel: geprueft.maengel,
                punkte: geprueft.punkte.map((p) =>
                  neuerPunkt(
                    p,
                    (p.beleg && dokumente.find((d) => d.kurz === p.beleg?.dokument)?.id) ?? null,
                    p.konzept === null ? null : (konzepte.get(p.konzept) ?? null),
                  ),
                ),
              },
            });
          } else if (ersetzt) await offeneFrageErsetzen(tx, schrittId, { frage });
          if (beendet) await abweichungBeenden(tx, sessionId);
          return zeile;
        });
        return { id: n.id, rolle: "turny", text: sichtbarerText(turnyText), zeitpunkt: n.zeitpunkt.toISOString() };
      },
    });
  };

  // Die Person beantwortet die offene Frage, Turny antwortet als SSE-Stream wie in POST /api/turny.
  // Ihre Antwort ist gespeichert, bevor das Modell gerufen wird. Turnys Antwort mit der Art der nächsten Frage,
  // sobald sie ganz ist.
  // Ticket 23: Überspringt die Person die Frage, läuft derselbe Turn mit `ueberspringen` statt einer Antwort.
  const turn = async (c: Context<Angemeldet>, eingabe: Turneingabe) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { text, sicherheit, neuFuerMich, option, skizzeId, ueberspringen: grund } = eingabe;
    // Ticket 83: Im Planmodus bespricht die Person den Plan. Kein Entscheider, keine Bewertung, kein Stand.
    const modus = await alsPerson(db, personId, async (tx) => {
      const s = await sessionLesen(tx, sessionId);
      return s?.planmodus ? "plan" : s?.planAn === false ? "frei" : null;
    });
    if (modus === "plan") return planTurn(c, sessionId, eingabe);
    // Ticket 180: Ist der Plan aus, lernt die Person frei.
    if (modus === "frei") return freiTurn(c, sessionId, eingabe);
    // Ticket 110: Läuft eine Abweichung, gehört die Eingabe zu ihrem Gespräch. Überspringen und die Bitte um ein Diagramm
    // beenden es, die Person geht dann im Schritt weiter.
    const abw = await alsPerson(db, personId, async (tx) => {
      const laufend = await laufendeAbweichung(tx, sessionId);
      if (laufend && (grund || eingabe.diagramm)) {
        await abweichungBeenden(tx, sessionId);
        return null;
      }
      return laufend;
    });
    if (abw) return abweichungTurn(c, sessionId, eingabe, abw);
    if (eingabe.vermutung != null || eingabe.weiterLernen) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    // Jede Eingabe geht zuerst an den Entscheider (Ticket 19). Er bekommt die offene Frage dazu.
    const frage = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      return offeneFrage(await eintraegeLesen(tx, sessionId), aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name)).text;
    });
    let einordnung: Einordnung | null = null;
    // Ticket 23: Ein Überspringen ist keine Eingabe in Worten, der Entscheider ordnet es nicht ein. Ticket 120: Die Bitte
    // um ein Diagramm über "Visualisieren als …" ist schon eingeordnet.
    // Ticket 24: Eine Skizze ist immer eine Antwort. Der Entscheider sähe nur ihren Begleittext, oft nur "Skizze".
    if (eingabe.diagramm) einordnung = EINORDNUNG_DIAGRAMM;
    else if (frage !== null && !grund && skizzeId === null) {
      try {
        einordnung = await entscheider.einordnen({ personId, sessionId, frage, text });
      } catch (fehler) {
        const pause = pausiertAntwort(c, fehler);
        if (pause) return pause;
        // Ohne Einordnung gilt die Eingabe als Antwort, wie vor dem Entscheider, und bleibt ohne Lernhandlung.
        console.error("Entscheider konnte die Eingabe nicht einordnen:", fehler);
      }
    }

    // Ticket 121: Eine Nebenfrage öffnet das Feld der Nebenfrage, die Bitte um ein Diagramm ohne Art die Auswahl
    // "Visualisieren als …", beide mit dem Text der Eingabe und ohne Nachricht im Hauptchat. Ein Wunsch zum Plan schaltet
    // den Planmodus an, und Turny antwortet darin auf ihn.
    // Die Bitte aus "Visualisieren als …" nennt ihre Art schon in `eingabe.diagramm`.
    let weg = eingabe.diagramm ? "visualisierung" : einordnung ? wegDerEingabe(einordnung) : "antwort";
    if (weg === "nebenfrage_feld" || weg === "auswahl") {
      return einEreignis(c, { art: "turny_fragen", weg: weg === "auswahl" ? "diagramm" : "nebenfrage", text });
    }
    if (weg === "planmodus") {
      if (await alsPerson(db, personId, (tx) => planmodusAnschalten(tx, personId, sessionId))) {
        return planTurn(c, sessionId, { ...eingabe, option: null }, einordnung);
      }
      weg = "sonstiges";
    }

    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: 404 as const };
      const aktuell = await laufenderSchritt(tx, lage);
      if (!aktuell) return { fehler: 400 as const };
      // Ticket 23: Eine Option gibt es nur zu einer offenen Multiple-Choice-Frage und nur unter ihren Optionen.
      // Ticket 122: Dort ist sie Pflicht, ausser bei "Weiss nicht".
      if (!(await optionPasst(tx, aktuell.id, option, sicherheit))) return { fehler: 400 as const };
      // Ticket 24: Die Skizze muss der Person gehören. Row-Level Security zeigt fremde nicht. Ticket 131: Als Antwort
      // zeichnet die Person selbst. Die Skizze ist neu gezeichnet oder im Gespräch ergänzt, also nicht unter Skizzen
      // und noch an keiner Nachricht.
      const [mitSkizze] =
        skizzeId === null
          ? []
          : await tx
              .select({ png: skizze.vorschau })
              .from(skizze)
              .leftJoin(nachricht, eq(nachricht.skizzeId, skizze.id))
              .where(and(eq(skizze.id, skizzeId), eq(skizze.unterSkizzen, false), isNull(nachricht.id)));
      if (skizzeId !== null && !mitSkizze) return { fehler: 400 as const };
      const neu = async (
        rolle: VerlaufRolle,
        inhalt: string,
        art: FrageArt | null,
        wert: Sicherheit | null = null,
        anhang: string | null = null,
      ) => {
        const [n] = await tx
          .insert(nachricht)
          .values({ personId, sessionId, schrittId: aktuell.id, rolle, text: inhalt, art, sicherheit: wert, skizzeId: anhang })
          .returning({ id: nachricht.id });
        if (!n) throw new Error("Nachricht nicht gespeichert");
        return n.id;
      };

      const dokumente = await dokumenteLesen(tx, sessionId);
      let eintraege = await eintraegeLesen(tx, sessionId);
      const offen = offeneFrage(eintraege, aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name));
      if (!eintraege.some((e) => e.schrittId === aktuell.id)) {
        // Erster Turn im Schritt: Material und Einschätzung kommen in den Verlauf, damit der nächste Turn mit demselben
        // Anfang beginnt. Das Material bleibt für alle Schritte im Verlauf (session-material.ts).
        await materialNachtragen(tx, { personId, sessionId });
        await neu("turny", `<frage>${offen.text}</frage>`, "einschaetzung");
      } else {
        // Ticket 174: was seither über "Dokument hinzufügen" dazukam.
        await materialNachtragen(tx, { personId, sessionId });
      }
      if (einordnung && weg !== "antwort") {
        // Die Eingabe beantwortet die offene Frage nicht (Ticket 19). Sie bleibt ohne Art, Versuch und Bewertung, und die
        // Frage bleibt offen: Was danach von Turny oder vom Code kommt, endet wieder mit ihr.
        // Ticket 120: Die Bitte um ein Diagramm steht im Gespräch wie im Mockup, "Visualisiere als Ablauf: …".
        const d = eingabe.diagramm;
        const worueber = d ? d.worueber || aktuell.plan.name : "";
        const personText = d
          ? uebersetzen(lage.sprache, "diagramm.bitte", { art: uebersetzen(lage.sprache, `diagramm.art.${d.art}`), worueber })
          : text;
        const nachrichtId = await neu("person", personText, null, sicherheit);
        await einordnungFesthalten(tx, { personId, sessionId, nachrichtId, versuchId: null, einordnung });
        // Motivationale Abweichung: Der Code zeigt die Grobfrage, ohne Turny zu rufen.
        if (weg === "grobfrage") return { grobfrage: nachrichtId };
        const wieder = `<frage>${offen.text}</frage>`;
        if (weg === "pause") {
          // Wunsch nach Pause: Der Code antwortet selbst, ohne Turny.
          const pause = `${PAUSE[lage.sprache]}\n\n${wieder}`;
          const [n] = await tx
            .insert(nachricht)
            .values({ personId, sessionId, schrittId: aktuell.id, rolle: "turny", text: pause, art: offen.art })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!n) throw new Error("Nachricht nicht gespeichert");
          return { vomCode: { id: n.id, rolle: "turny" as const, text: sichtbarerText(pause), zeitpunkt: n.zeitpunkt.toISOString() } };
        }
        const nebenbei: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
          personId,
          sessionId,
          zweck: "gespraech",
          regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
          rahmen: rahmenDerSession(lage),
          wechselnd: {
            sitzung: sitzungText(
              lage,
              aktuell.plan,
              lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
              aktuell.einschaetzung,
              d
                ? diagrammVorgabe(d.art, worueber)
                : weg === "visualisierung"
                  ? diagrammVorgabe(einordnung.diagrammArt ?? "ablauf", null)
                  : NEBEN_DER_FRAGE[weg],
              [],
            ),
          },
        });
        return {
          nebenbei: {
            auftrag: nebenbei,
            wieder,
            art: offen.art,
            schrittId: aktuell.id,
            materialtreue: lage.session.materialtreue,
            neuGestellt: weg === "frage_unklar",
          },
        };
      }
      // Bei Multiple Choice steht die gewählte Option vor dem Denkweg, wie im Mockup: "B · …".
      const personText = grund
        ? UEBERSPRUNGEN_TEXT[lage.sprache](grund)
        : option === null
          ? text
          : `${optionBuchstabe(option)} · ${text}`;
      let einschaetzung = aktuell.einschaetzung;
      if (offen.art === "einschaetzung" && !grund) {
        einschaetzung = text;
        await tx.update(schritt).set({ einschaetzung }).where(eq(schritt.id, aktuell.id));
      }
      const nachrichtId = await neu("person", personText, offen.art, sicherheit, skizzeId);
      // Antwort und Sicherheit stehen im Versuch, bevor Turny gerufen wird und lange vor jeder Bewertung.
      const beantwortet = grund
        ? await ueberspringenFesthalten(tx, { personId, sessionId, schrittId: aktuell.id, nachrichtId, art: offen.art, ...grund }).then(() => null)
        : await antwortFesthalten(tx, aktuell.id, { text, sicherheit, nachrichtId, option, skizzeId });
      if (einordnung) {
        await einordnungFesthalten(tx, { personId, sessionId, nachrichtId, versuchId: beantwortet?.id ?? null, einordnung });
      }
      const zuBewerten = beantwortet && ARTEN_MIT_PUNKTEN.includes(beantwortet.art) && beantwortet.punkte.length > 0 ? beantwortet : null;
      eintraege = await eintraegeLesen(tx, sessionId);

      // Gezählt an den Antworten der Person: Antwortet Turny auf eine Eingabe neben der Frage, trägt auch seine Nachricht
      // die Art der offenen Frage.
      const proben = eintraege.filter((e) => e.schrittId === aktuell.id && e.rolle === "person" && e.art === "probe").length;
      // Was als Nächstes kommt, bestimmt `naechsterZug` (zug.ts): hier vor der Bewertung, unten noch einmal danach.
      const seiten = await pruefseitenLesen(tx, dokumente);
      const zuglage: Zuglage = {
        lage,
        schritt: aktuell.plan,
        einschaetzung,
        offen: offen.art,
        proben,
        eingabe: grund ? { uebersprungen: grund.gruende } : { neuFuerMich },
        versuche: await versucheIn(tx, sessionId),
        abfrageVersuche: await abfrageVersucheIn(tx, sessionId),
        vorausgeschrieben: await vorausgeschriebenIn(tx, sessionId),
        grundlage: pruefgrundlage(lage, seiten),
        zusammenhang: imZusammenhang(eintraege, aktuell.id, offen.art),
        bewertet: null,
      };
      const zug = naechsterZug(zuglage);
      // Ticket 26: die Antwort auf die Energiefrage als Hintergrundzeile.
      const befindenZeile = await befindenText(tx, sessionId);
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(eintraege), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: {
          sitzung: zug.sitzung,
          messwerte: [grund ? ueberspringMesswerte(grund) : messwerteText(sicherheit), befindenZeile].filter(Boolean).join("\n"),
        },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      const ort = { personId, themaId: lage.thema?.id ?? null, sessionId };
      return {
        auftrag,
        zug,
        zuglage,
        sprache: lage.sprache,
        schrittId: aktuell.id,
        dokumente,
        seiten,
        lernziele: lage.lernziele,
        zuBewerten,
        skizzePng: mitSkizze?.png ?? null,
        ort,
        materialtreue: lage.session.materialtreue,
      };
    });
    if ("fehler" in vorbereitet) {
      return vorbereitet.fehler === 404
        ? c.json<Fehler>({ code: "nicht_gefunden" }, 404)
        : c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const { grobfrage, vomCode, nebenbei: neben } = vorbereitet;
    if (grobfrage !== undefined || vomCode !== undefined) {
      return einEreignis(c, grobfrage !== undefined ? { art: "grobfrage", nachrichtId: grobfrage } : { art: "fertig", nachricht: vomCode });
    }
    if (neben !== undefined) {
      const { auftrag: nebenbei, wieder, art: offenArt, schrittId: imSchritt, materialtreue, neuGestellt } = neben;
      return turnyAntwort(c, gateway, {
        sichtbar: (roh) => sichtbarerText(bisZurFrage(roh)),
        fehlerText: "Turny konnte auf die Eingabe neben der Frage nicht antworten",
        arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
          let antwort = await anlauf(nebenbei);
          // Ticket 22: Modellwissen unter Materialtreue "strikt" wie im Schritt, ein zweiter Anlauf.
          const modellwissen = modellwissenBeiStrikt(antwort, materialtreue);
          if (modellwissen.length > 0) {
            const sitzung = `${nebenbei.wechselnd?.sitzung ?? ""}\n${modellwissenPruefung(modellwissen)}`;
            antwort = await neuerAnlauf({ ...nebenbei, wechselnd: { ...nebenbei.wechselnd, sitzung } });
            if (modellwissenBeiStrikt(antwort, materialtreue).length > 0) {
              console.warn("Modellwissen bei Materialtreue strikt nach zwei Anläufen gezeigt, mit Marke.");
            }
          }
          // Gespeichert mit der offenen Frage dahinter, wie beim Hinweis: So bleibt sie die Frage, auf die Turny wartet.
          // Ticket 121: Ist die Frage unklar, stellt Turny sie neu, und seine neue Fassung ist die offene Frage. Die
          // Bewertung bleibt bei der Frage des Versuchs und ihren Punkten.
          const neueFassung = neuGestellt ? /<frage>([^]*?)<\/frage>/.exec(antwort)?.[1]?.trim() : undefined;
          const turnyText = `${bisZurFrage(antwort)}\n\n${neueFassung ? `<frage>${neueFassung}</frage>` : wieder}`;
          const n = await alsPerson(db, personId, async (tx) => {
            const [zeile] = await tx
              .insert(nachricht)
              .values({ personId, sessionId, schrittId: imSchritt, rolle: "turny", text: turnyText, art: offenArt, arbeitsschritte: arbeitsschritte() })
              .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
            if (!zeile) throw new Error("Nachricht nicht gespeichert");
            return zeile;
          });
          return { id: n.id, rolle: "turny", text: sichtbarerText(turnyText), zeitpunkt: n.zeitpunkt.toISOString() };
        },
      });
    }
    const { schrittId, sprache, dokumente, seiten, lernziele, zuBewerten, skizzePng, zuglage, ort, materialtreue } = vorbereitet;
    let { auftrag, zug } = vorbereitet;
    let nach: NachBewertung | null = null;
    /** Ticket 109: die offenen Punkte der bewerteten Antwort mit ihrem Urteil, für die Prüfung "Lösung verraten". */
    let offenMitUrteil: Verratsfall["offen"] = [];

    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte im Schritt nicht antworten",
      arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
        // Die Antwort auf eine Lernzielfrage oder Schleife bewertet Turny zuerst Punkt für Punkt. Die Bewertung steht
        // fest, bevor Turny im Gespräch darauf antwortet, und geht ihm in <messwerte> mit. Sitzt noch nicht alles,
        // folgt statt der Vermutung die Schleife oder der zweite Ausgang.
        if (zuBewerten) {
          // Ticket 20: In der Schleife urteilt Jev parallel zur Bewertung, ob die Antwort Fortschritt brachte. Ohne sein
          // Urteil leitet der Code den Fortschritt aus den Punkten ab.
          const fortschritt =
            zuBewerten.art === "schleife" && entscheider.fortschrittBeurteilen
              ? entscheider.fortschrittBeurteilen({ personId, sessionId, frage: zuBewerten.frage, offen: zuBewerten.punkte, antwort: text })
              : Promise.resolve(null);
          const bewertung = await antwortBewerten(gateway, {
            personId,
            sessionId,
            frage: zuBewerten.frage,
            punkte: zuBewerten.punkte,
            antwort: text,
            ...(skizzePng ? { skizze: skizzePng } : {}),
            sicherheit,
            hinweise: zuBewerten.hinweise,
            frageArt: zuBewerten.frageArt,
            erklaert: zuBewerten.erklaert,
            ...(zuBewerten.art === "schleife" ? { schleife: { vorherVorhanden: zuBewerten.vorherVorhanden } } : {}),
            ...(zuBewerten.mc ? { mc: zuBewerten.mc } : {}),
          }, entscheider).catch((fehler: unknown) => {
            if (!(fehler instanceof FormFehler)) throw fehler;
            console.warn("Antwort ohne Bewertung, das Urteil hatte zweimal nicht die verlangte Form:", fehler.message);
            return null;
          });
          if (bewertung) {
            // Ticket 121: Ob die Antwort ein eigener Versuch war, sagt Jevs Urteil über den Fortschritt, sonst die Einordnung.
            const urteil = await fortschritt;
            const eigenerVersuch = urteil?.eigenerVersuch ?? einordnung?.eigenerVersuch ?? null;
            const { festgehalten, versucheDanach, abfrageDanach } = await alsPerson(db, personId, async (tx) => ({
              festgehalten: await bewertungFesthalten(
                tx,
                { id: zuBewerten.id, lernzielId: zuBewerten.lernzielId, kette: zuBewerten.kette, sicherheit },
                bewertung,
                urteil?.fortschritt ?? null,
                eigenerVersuch,
              ),
              versucheDanach: await versucheIn(tx, sessionId),
              abfrageDanach: await abfrageVersucheIn(tx, sessionId),
            }));
            nach = festgehalten;
            offenMitUrteil = festgehalten.offen.map((p) => ({
              wortlaut: p.wortlaut,
              urteil: bewertung.punkte.find((u) => zuBewerten.punkte[u.nr - 1] === p.wortlaut)?.urteil ?? null,
            }));
            const messwerte = [
              auftrag.wechselnd?.messwerte ?? "",
              bewertungText(bewertung),
              ...(eigenerVersuch === false ? [KEIN_VERSUCH] : []),
              ...(zuBewerten.art === "abfrage" ? [ABFRAGE_BEWERTET] : []),
            ].join("\n");
            // Nach einer Bewertung kann ein Lernziel abgeschlossen sein. Dann sieht Turny schon das nächste (Ticket 93).
            // War es das letzte des Schritts, endet der Schritt (Ticket 95), oder es kommt zuerst die Abfrage (Ticket 86).
            zug = naechsterZug({ ...zuglage, versuche: versucheDanach, abfrageVersuche: abfrageDanach, bewertet: festgehalten });
            auftrag = { ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung: zug.sitzung, messwerte } };
          }
        }
        const { art, wechsel, pruefung: grundlage } = zug;
        let antwort = await anlauf(auftrag);
        let anlaeufe = 1;
        // Ticket 85: Eine neue Aufgabe prüft der Code Etappe für Etappe wie eine Frage, die nächste Etappe nicht mehr.
        const neueAufgabe = art === "aufgabe" && !zug.etappe;
        const pruefen = (a: string) =>
          grundlage && !neueAufgabe ? { frage: fragePruefen(frageDatenLesen(a), grundlage), aufgabe: null } : { frage: null, aufgabe: grundlage && aufgabePruefen(aufgabeLesen(a), grundlage) };
        let { frage: geprueft, aufgabe: aufgabeGeprueft }: { frage: Pruefung | null; aufgabe: AufgabePruefung | null } = pruefen(antwort);
        const maengel = () => geprueft?.maengel ?? aufgabeGeprueft?.maengel ?? [];
        // Fällt die Frage durch, fordert der Code einmal eine neue an. Fällt auch sie durch, erscheint sie trotzdem
        // (01-architektur.md, "Prüfung einer Frage vor der Anzeige"). Die Mängel bleiben im Versuch. Ticket 22: Ebenso
        // bei Modellwissen unter Materialtreue "strikt", im selben zweiten Anlauf.
        const modellwissen = modellwissenBeiStrikt(antwort, materialtreue);
        if (maengel().length > 0 || modellwissen.length > 0) {
          const zeilen = [
            ...(maengel().length > 0
              ? [`Prüfung: Deine letzte ${neueAufgabe ? "Aufgabe" : "Frage"} bestand die Prüfung nicht:\n${maengelText(maengel())}`]
              : []),
            ...(modellwissen.length > 0 ? [modellwissenPruefung(modellwissen)] : []),
          ];
          const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\n${zeilen.join("\n")}`;
          antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
          anlaeufe = 2;
          if (grundlage) {
            ({ frage: geprueft, aufgabe: aufgabeGeprueft } = pruefen(antwort));
            if (maengel().length > 0) {
              console.warn(`${neueAufgabe ? "Aufgabe" : "Frage"} nach zwei Anläufen trotz Mängeln gezeigt:`, JSON.stringify(maengel()));
            }
          }
          if (modellwissenBeiStrikt(antwort, materialtreue).length > 0) {
            console.warn("Modellwissen bei Materialtreue strikt nach zwei Anläufen gezeigt, mit Marke.");
          }
        }
        // Ticket 89: Fehlt in der Schleife der Hinweis-Tag, fordert der Code die Antwort einmal neu an. Fehlt er wieder,
        // gilt der Text als Hinweis mit Ersatz-Kategorie. Ticket 109: Auf demselben Weg, im selben zweiten Anlauf, wenn
        // Jev urteilt, dass die Antwort die Lösung verrät. Verrät auch der zweite Anlauf sie, erscheint er, und der Turn
        // zählt als "gesagt" statt als Hinweis.
        const verratPruefen = (a: string): Promise<Verratsurteil | null> =>
          art === "schleife" && zuBewerten && nach && entscheider.verratPruefen
            ? entscheider.verratPruefen({ personId, sessionId, frage: zuBewerten.frage, antwort: text, offen: offenMitUrteil, turny: a })
            : Promise.resolve(null);
        let verrat = await verratPruefen(antwort);
        const ohneHinweis = (a: string) => art === "schleife" && hinweisErwartet(nach) && hinweisLesen(a) === null;
        if (ohneHinweis(antwort) || verrat?.verraten) {
          const zeilen = [...(ohneHinweis(antwort) ? [OHNE_HINWEIS] : []), ...(verrat?.verraten ? [VERRATEN] : [])];
          const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\n${zeilen.join("\n")}`;
          antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
          verrat = await verratPruefen(antwort);
          if (ohneHinweis(antwort)) console.warn("Schleife nach zwei Anläufen ohne Hinweis-Tag, der Text gilt als Hinweis.");
          if (verrat?.verraten) console.warn("Schleife verrät nach zwei Anläufen die Lösung, der Turn zählt als gesagt.");
        }
        // Ticket 95: Beim Wechsel gehört Turnys Antwort zum neuen Schritt und endet mit der Frage nach der Einschätzung,
        // die der Code stellt. Nach dem letzten Schritt endet sie ohne Frage, und es läuft kein Schritt mehr.
        // Ticket 94: Nach der Frage zum Zusammenhang beginnt der laufende Schritt ebenso mit der Einschätzung.
        const turnyText = wechsel
          ? wechsel.naechster
            ? `${bisZurFrage(antwort)}\n\n<frage>${EINSCHAETZUNG[sprache](wechsel.naechster.name)}</frage>`
            : bisZurFrage(antwort)
          : art === "einschaetzung"
            ? `${bisZurFrage(antwort)}\n\n<frage>${EINSCHAETZUNG[sprache](zuglage.schritt.name)}</frage>`
            : art === "aufgabe"
              ? mitEtappe(sprache, bisZurFrage(antwort), zug.etappe ?? null, aufgabeGeprueft)
              : zug.vorausgeschrieben
                ? `${bisZurFrage(antwort)}\n\n<frage>${zug.vorausgeschrieben.frage}</frage>`
                : antwort;
        const geprueftQuellen = await quellenPruefen(turnyText, { seiten, entscheider: fundstellen, ort: { personId, sessionId } });
        const gespeichert = await alsPerson(db, personId, async (tx) => {
          let zuSchritt = schrittId;
          if (wechsel) {
            await tx
              .update(schritt)
              .set({ status: wechsel.ausgelassen ? "ausgelassen" : "erledigt" })
              .where(
                and(
                  eq(schritt.sessionId, sessionId),
                  eq(schritt.nr, wechsel.erledigt.nr),
                ),
              );
            // Ticket 27: Nach dem letzten Schritt folgt die Nacherzählung. Abgeschlossen ist die Session erst nach der
            // Reibungsfrage (abschluss.ts).
            if (!wechsel.naechster) {
              await tx
                .update(session)
                .set({
                  abschliessenAm: sql`coalesce(${session.abschliessenAm}, now())`,
                })
                .where(eq(session.id, sessionId));
            }
            if (wechsel.naechster) {
              const [neu] = await tx
                .update(schritt)
                .set({ status: "laeuft" })
                .where(and(eq(schritt.sessionId, sessionId), eq(schritt.nr, wechsel.naechster.nr)))
                .returning({ id: schritt.id });
              if (!neu) throw new Error("Nächster Schritt nicht gefunden");
              zuSchritt = neu.id;
            }
          }
          const [n] = await tx
            .insert(nachricht)
            .values({
              personId,
              sessionId,
              schrittId: zuSchritt,
              rolle: "turny",
              text: turnyText,
              art: wechsel && !wechsel.naechster ? null : art,
              fundstellen: geprueftQuellen,
              arbeitsschritte: arbeitsschritte(),
            })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!n) throw new Error("Nachricht nicht gespeichert");
          if (art === "schleife" && zuBewerten && nach) {
            // Eine Schleife fragt die offenen Punkte der Antwort davor ab. Ihr Hinweis gehört zu ihr, mit der Kategorie,
            // die Turny nennt. Fehlt sie, setzt der Code die aus der festen Reihenfolge. Pro Turn zählt ein Hinweis
            // (Ticket 88): Schreibt Turny mehrere, gilt der erste.
            const versuchId = await frageFesthalten(tx, {
              personId,
              sessionId,
              schrittId,
              art,
              frage: antwortZerlegen(antwort).frage ?? "",
              lernzielId: zuBewerten.lernzielId,
              eigenschaften: [],
              anlaeufe: 1,
              ursprungId: zuBewerten.kette,
              punkte: nach.offen,
              ...(verrat ? { verrat } : {}),
            });
            if (verrat?.verraten) {
              await alsGesagtFesthalten(tx, { id: zuBewerten.id, lernzielId: zuBewerten.lernzielId });
            } else if (nach.weiter.art === "schleife") {
              const gelesen = hinweisLesen(antwort);
              await hinweisFesthalten(tx, {
                personId,
                versuchId,
                kette: zuBewerten.kette,
                nachrichtId: n.id,
                kategorie: gelesen?.kategorie ?? nach.weiter.ersatz,
                wortlaut: gelesen?.wortlaut ?? ohneFrage(antwort),
                angefordert: false,
              });
            }
          } else if (art === "aufgabe") {
            await etappeFesthalten(tx, { ort, schrittId, anlaeufe, lernziele, dokumente, etappe: zug.etappe ?? null, geprueft: aufgabeGeprueft, anstehend: zug.pruefung?.anstehend });
          } else if (zug.vorausgeschrieben) {
            // Ticket 154: Die vorausgeschriebene Frage wird die Abfragefrage im Gespräch, mit ihren Bewertungspunkten.
            await tx
              .update(versuch)
              .set({ art: "abfrage", schrittId, gestelltAm: new Date(), anlaeufe })
              .where(eq(versuch.id, zug.vorausgeschrieben.id));
          } else if (ARTEN_MIT_VERSUCH.includes(art)) {
            // Ticket 86: Das Lernziel der Abfragefrage bestimmt der Code.
            await neueFrageFesthalten(tx, {
              ort,
              schrittId,
              art,
              antwort,
              anlaeufe,
              geprueft,
              lernziele,
              dokumente,
              abfrageKurznummer: zug.abfrage?.kurznummer,
              ...(zug.pruefung?.ohneLernziel ? { ohneLernziel: true } : {}),
            });
          }
          return n;
        });
        // Ticket 28: der Hook für die Mitschrift. Er läuft nach der Antwort im Hintergrund und prüft selbst, ob er schreibt.
        if (zuBewerten && nach) mitschreiber?.nachBewertung(personId, sessionId, zuBewerten.id);
        // Ticket 86: Nach jedem Turn kann ein Lernziel als Abfrage fällig geworden sein.
        vorschreiber?.anstossen(personId, sessionId);
        return { id: gespeichert.id, rolle: "turny", text: sichtbarerText(turnyText), zeitpunkt: gespeichert.zeitpunkt.toISOString() };
      },
    });
  };

  // Ticket 83: "Plan ändern" schaltet den Planmodus an, ein zweiter Klick oder "Weiter lernen" wieder aus. Zurück im
  // Schritt steht die offene Frage wieder im Gespräch, wenn im Planmodus etwas gesagt wurde. Läuft kein Schritt mehr
  // oder hat das Abschliessen begonnen, gibt es keinen Planmodus.
  routen.post("/sessions/:id/planmodus", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = planmodusEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { an } = eingabe.data;
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const [s] = await tx.select({ planmodus: session.planmodus }).from(session).where(eq(session.id, sessionId)).for("update");
      const lage = s && (await lageLesen(tx, personId, sessionId));
      if (!lage) return "nicht_gefunden" as const;
      const aktuell = await laufenderSchritt(tx, lage);
      if (an && (lage.session.status !== "laeuft" || lage.abschliessenAm !== null || !aktuell)) return "bereits_erledigt" as const;
      if (lage.session.planmodus !== an) {
        await tx.update(session).set({ planmodus: an }).where(eq(session.id, sessionId));
        // Ticket 110: Mit "Plan anpassen" geht die Person aus dem Gespräch zur Abweichung in den Planmodus.
        if (an) await abweichungBeenden(tx, sessionId);
        const eintraege = await eintraegeLesen(tx, sessionId);
        const zuletzt = eintraege.filter((e) => e.rolle === "person" || e.rolle === "turny").at(-1);
        if (!an && aktuell && zuletzt && zuletzt.schrittId === null) {
          const offen = offeneFrage(eintraege, aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name));
          await tx
            .insert(nachricht)
            .values({ personId, sessionId, schrittId: aktuell.id, rolle: "turny", text: `<frage>${offen.text}</frage>`, art: offen.art });
        }
      }
      return (await sessionLesen(tx, sessionId)) ?? ("nicht_gefunden" as const);
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "bereits_erledigt") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    return c.json<Session>(ergebnis);
  });

  routen.post("/sessions/:id/turny", async (c) => {
    const eingabe = schrittEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return turn(c, { ...eingabe.data, ueberspringen: null });
  });

  // Ticket 120: Diagramm über "Visualisieren als …" (03-lernablauf.md, "Nebenfrage und Visualisieren"). Läuft wie eine
  // Eingabe neben der Frage mit Weiterleitung Visualisierung: im Hauptchat, ohne Bewertung, die offene Frage bleibt.
  routen.post("/sessions/:id/diagramm", async (c) => {
    const eingabe = diagrammEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return turn(c, { text: "", sicherheit: null, neuFuerMich: false, option: null, skizzeId: null, ueberspringen: null, diagramm: eingabe.data });
  });

  // Ticket 120: Nebenfrage über "Turny fragen" (03-lernablauf.md, "Nebenfrage und Visualisieren"). Steht die letzte
  // Nebenfrage noch ohne Gedanken, ist der Text der Gedanke auf Turnys Rückfrage, und Turny antwortet. Sonst beginnt eine
  // neue Nebenfrage, und Turny fragt zurück. Turny sieht das Gespräch mit der Nebenfrage dahinter, das Gespräch selbst
  // bleibt unverändert, die offene Frage auch. Nichts wird bewertet.
  routen.post("/sessions/:id/nebenfragen", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = nebenfrageEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { text } = eingabe.data;
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: 404 as const };
      const aktuell = await laufenderSchritt(tx, lage);
      if (!aktuell) return { fehler: 400 as const };
      const letzte = (await nebenfragenIn(tx, sessionId)).at(-1);
      let neben: Nebenfrage;
      if (letzte && letzte.rueckfrage !== null && letzte.gedanke === null) {
        await tx.update(nebenfrage).set({ gedanke: text }).where(eq(nebenfrage.id, letzte.id));
        neben = { ...letzte, gedanke: text };
      } else {
        const [n] = await tx.insert(nebenfrage).values({ personId, sessionId, frage: text }).returning({ id: nebenfrage.id });
        if (!n) throw new Error("Nebenfrage nicht gespeichert");
        neben = { id: n.id, frage: text, rueckfrage: null, gedanke: null, antwort: null };
      }
      const schritt = neben.gedanke === null ? ("rueckfrage" as const) : ("antwort" as const);
      await materialNachtragen(tx, { personId, sessionId });
      const zusatz: VerlaufsEintrag[] = [{ rolle: "person", text: neben.frage }];
      if (neben.rueckfrage !== null && neben.gedanke !== null) {
        zusatz.push({ rolle: "turny", text: neben.rueckfrage }, { rolle: "person", text: neben.gedanke });
      }
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
            aktuell.einschaetzung,
            NEBENFRAGE_VORGABE[schritt],
            [],
          ),
        },
      }, zusatz);
      return { auftrag, id: neben.id, schritt };
    });
    if ("fehler" in vorbereitet) {
      return vorbereitet.fehler === 404
        ? c.json<Fehler>({ code: "nicht_gefunden" }, 404)
        : c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const { auftrag, id, schritt: teil } = vorbereitet;
    return turnyAntwort(c, gateway, {
      sichtbar: (roh) => ohneFrageTag(sichtbarerText(roh)),
      fehlerText: "Turny konnte auf die Nebenfrage nicht antworten",
      arbeit: async ({ anlauf }) => {
        const antwort = await anlauf(auftrag);
        const fertig = ohneFrageTag(sichtbarerText(antwort)).trim();
        const zeitpunkt = await alsPerson(db, personId, async (tx) => {
          const [z] = await tx
            .update(nebenfrage)
            .set(teil === "rueckfrage" ? { rueckfrage: fertig } : { antwort: fertig })
            .where(eq(nebenfrage.id, id))
            .returning({ zeitpunkt: nebenfrage.zeitpunkt });
          if (!z) throw new Error("Nebenfrage nicht gespeichert");
          return z.zeitpunkt;
        });
        return { id, rolle: "turny", text: fertig, zeitpunkt: zeitpunkt.toISOString() };
      },
    });
  });

  // Ticket 23: Die Person überspringt die offene Frage mit Gründen (03-lernablauf.md, "Überspringen"). Sie zählt nicht
  // als Versuch. Turny antwortet wie auf eine Antwort, als SSE-Stream, mit den Gründen in <messwerte>.
  routen.post("/sessions/:id/ueberspringen", async (c) => {
    const eingabe = ueberspringenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return turn(c, { text: "", sicherheit: null, neuFuerMich: false, option: null, skizzeId: null, ueberspringen: eingabe.data });
  });

  // Ticket 172: Nachfrage bei Stille (04-oberflaeche.md, "Heatmap"). Die Oberfläche ruft den Weg, wenn die Person einige
  // Minuten nichts geschrieben hat. Turny fragt über das Modell in einem Satz nach, bezogen auf die offene Frage. Derselbe
  // Aufruf frischt den Prompt-Cache auf. Gespeichert wie ein Hinweis, mit der offenen Frage dahinter, so bleibt sie offen.
  // Ohne laufenden Schritt, im Planmodus und beim Abschliessen gibt es keine offene Frage und darum keine Nachfrage.
  routen.post("/sessions/:id/nachfrage", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: 404 as const };
      const s = lage.session;
      const aktuell = s.status === "laeuft" && !s.planmodus && lage.abschliessenAm === null ? await laufenderSchritt(tx, lage) : null;
      if (!aktuell) return { fehler: 409 as const };
      const offen = offeneFrage(await eintraegeLesen(tx, sessionId), aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name));
      await materialNachtragen(tx, { personId, sessionId });
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
            aktuell.einschaetzung,
            NACHFRAGE_VORGABE,
            [],
          ),
        },
      });
      return { auftrag, offen, schrittId: aktuell.id };
    });
    if ("fehler" in vorbereitet) {
      return vorbereitet.fehler === 404
        ? c.json<Fehler>({ code: "nicht_gefunden" }, 404)
        : c.json<Fehler>({ code: "keine_offene_frage" }, 409);
    }
    const { auftrag, offen, schrittId } = vorbereitet;

    return turnyAntwort(c, gateway, {
      sichtbar: ohneFrage,
      fehlerText: "Turny konnte nicht nachfragen",
      arbeit: async ({ anlauf }) => {
        const wortlaut = ohneFrage(await anlauf(auftrag));
        const text = `${wortlaut}\n<frage>${offen.text}</frage>`;
        const n = await alsPerson(db, personId, async (tx) => {
          const [zeile] = await tx
            .insert(nachricht)
            .values({ personId, sessionId, schrittId, rolle: "turny", text, art: offen.art })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!zeile) throw new Error("Nachricht nicht gespeichert");
          return zeile;
        });
        return { id: n.id, rolle: "turny", text: sichtbarerText(text), zeitpunkt: n.zeitpunkt.toISOString() };
      },
    });
  });

  // Ticket 94: die Frage zum Zusammenhang der Schritte, die erste Inhaltsfrage der Session (03-lernablauf.md, "Ablauf einer
  // Session" Punkt 2). Die Oberfläche ruft den Weg, sobald das Gespräch sie als fällig meldet, also nach dem Plan und vor
  // dem ersten Schritt. Turny stellt sie als Stream wie ein Turn, im laufenden Schritt und ohne Lernziel. Ihre Antwort
  // läuft danach durch Bewertung und Schleife wie eine Lernzielfrage, dann beginnt der Schritt mit der Einschätzung
  // (`naechsterZug`). Ist sie nicht fällig, ist die Antwort 204.
  routen.post("/sessions/:id/zusammenhang", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: "nicht_gefunden" as const };
      // Die Sperre auf dem laufenden Schritt hält eine zweite gleichzeitige Anfrage hier an, bis diese fertig vorbereitet ist.
      const aktuell = await laufenderSchritt(tx, lage);
      const eintraege = await eintraegeLesen(tx, sessionId);
      if (!aktuell || !zusammenhangFaellig(lage, eintraege, (await versucheIn(tx, sessionId)).length)) return { ohneFrage: true as const };
      await materialNachtragen(tx, { personId, sessionId });
      const dokumente = await dokumenteLesen(tx, sessionId);
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: { sitzung: zusammenhangSitzung(lage, aktuell.plan) },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      const seiten = await pruefseitenLesen(tx, dokumente);
      return {
        auftrag,
        schrittId: aktuell.id,
        grundlage: { ...pruefgrundlage(lage, seiten), verlangt: ["big_picture" as const], ohneLernziel: true },
        seiten,
        dokumente,
        lernziele: lage.lernziele,
        ort: { personId, themaId: lage.thema?.id ?? null, sessionId },
        materialtreue: lage.session.materialtreue,
      };
    });
    if (vorbereitet.fehler !== undefined) return c.json<Fehler>({ code: vorbereitet.fehler }, 404);
    if (vorbereitet.ohneFrage) return c.body(null, 204);
    const { auftrag, schrittId, grundlage, seiten, dokumente, lernziele, ort, materialtreue } = vorbereitet;

    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte die Frage zum Zusammenhang nicht stellen",
      arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
        // Wie beim Turn: Fällt die Frage durch oder zeigt sie Modellwissen unter Materialtreue "strikt", fordert der Code
        // einmal eine neue an.
        let antwort = await anlauf(auftrag);
        let anlaeufe = 1;
        let geprueft = fragePruefen(frageDatenLesen(antwort), grundlage);
        const modellwissen = modellwissenBeiStrikt(antwort, materialtreue);
        if (geprueft.maengel.length > 0 || modellwissen.length > 0) {
          const zeilen = [
            ...(geprueft.maengel.length > 0 ? [`Prüfung: Deine letzte Frage bestand die Prüfung nicht:\n${maengelText(geprueft.maengel)}`] : []),
            ...(modellwissen.length > 0 ? [modellwissenPruefung(modellwissen)] : []),
          ];
          const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\n${zeilen.join("\n")}`;
          antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
          anlaeufe = 2;
          geprueft = fragePruefen(frageDatenLesen(antwort), grundlage);
          if (geprueft.maengel.length > 0) {
            console.warn("Frage zum Zusammenhang nach zwei Anläufen trotz Mängeln gezeigt:", JSON.stringify(geprueft.maengel));
          }
        }
        const fundstellenGeprueft = await quellenPruefen(antwort, { seiten, entscheider: fundstellen, ort: { personId, sessionId } });
        const n = await alsPerson(db, personId, async (tx) => {
          const [zeile] = await tx
            .insert(nachricht)
            .values({
              personId,
              sessionId,
              schrittId,
              rolle: "turny",
              text: antwort,
              art: "lernzielfrage",
              fundstellen: fundstellenGeprueft,
              arbeitsschritte: arbeitsschritte(),
            })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!zeile) throw new Error("Nachricht nicht gespeichert");
          await neueFrageFesthalten(tx, { ort, schrittId, art: "lernzielfrage", antwort, anlaeufe, geprueft, lernziele, dokumente, ohneLernziel: true });
          return zeile;
        });
        return { id: n.id, rolle: "turny", text: sichtbarerText(antwort), zeitpunkt: n.zeitpunkt.toISOString() };
      },
    });
  });

  // Ticket 27: Abschliessen (03-lernablauf.md, "Ablauf einer Session" Punkt 6). Offene Schritte sind ab jetzt ausgelassen,
  // und die Nacherzählung beginnt. Abgeschlossen ist die Session erst nach der Reibungsfrage (Entscheid vom 14.12.2026). Fehlt der Session noch eine integrative oder Transferfrage, stellt Turny sie im
  // laufenden Schritt, als Stream wie ein Turn, und der Schritt endet nach ihr (siehe `schrittwechsel`). Sonst endet
  // der laufende Schritt gleich, und die Antwort ist 204. Danach folgt die Nacherzählung, siehe abschluss.ts.
  routen.post("/sessions/:id/abschliessen", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const vorher = await lageLesen(tx, personId, sessionId);
      if (!vorher) return { fehler: "nicht_gefunden" as const };
      if (vorher.session.status !== "laeuft" || vorher.abschliessenAm !== null)
        return { fehler: "bereits_erledigt" as const };
      const abschliessenAm = new Date();
      await tx
        .update(session)
        // Ticket 83: Mit dem Abschliessen endet auch der Planmodus.
        .set({ abschliessenAm, planmodus: false })
        .where(eq(session.id, sessionId));
      await tx
        .update(schritt)
        .set({ status: "ausgelassen" })
        .where(
          and(eq(schritt.sessionId, sessionId), eq(schritt.status, "offen")),
        );
      const lage: Lage = {
        ...vorher,
        abschliessenAm,
        session: {
          ...vorher.session,
          plan:
            vorher.session.plan?.map((p) =>
              p.status === "offen"
                ? { ...p, status: "ausgelassen" as const }
                : p,
            ) ?? null,
        },
      };
      const aktuell = await laufenderSchritt(tx, lage);
      if (!aktuell) return { ohneFrage: true as const };
      const versuche = await versucheIn(tx, sessionId);
      const steuerung = steuern({
        fragen: gestellteFragen(versuche),
        schrittLernziele: [],
        anstehend: null,
        schritte: lage.session.plan?.length ?? 0,
        letzterSchritt: true,
        abschluss: true,
        regler: lage.session.regler,
      });
      if (steuerung.verlangt.length === 0) {
        const offen = anstehendesLernziel(lernzieleDesSchritts(lage, aktuell.plan), versuche) !== null;
        await tx.update(schritt).set({ status: offen ? "ausgelassen" : "erledigt" }).where(eq(schritt.id, aktuell.id));
        return { ohneFrage: true as const };
      }
      const dokumente = await dokumenteLesen(tx, sessionId);
      await materialNachtragen(tx, { personId, sessionId });
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: {
          sitzung: sitzungText(lage, aktuell.plan, lernzieleDesPlans(lage), aktuell.einschaetzung, "Vorgabe: Abschlussfrage.", steuerung.zeilen),
        },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      const seiten = await pruefseitenLesen(tx, dokumente);
      return {
        auftrag,
        schritt: { id: aktuell.id, offen: anstehendesLernziel(lernzieleDesSchritts(lage, aktuell.plan), versuche) !== null },
        grundlage: { ...pruefgrundlage(lage, seiten), verlangt: steuerung.verlangt },
        seiten,
        dokumente,
        lernziele: lage.lernziele,
        ort: { personId, themaId: lage.thema?.id ?? null, sessionId },
      };
    });
    if (vorbereitet.fehler !== undefined) {
      return c.json<Fehler>({ code: vorbereitet.fehler }, vorbereitet.fehler === "nicht_gefunden" ? 404 : 409);
    }
    if (vorbereitet.ohneFrage) return c.body(null, 204);
    const { auftrag, schritt: imSchritt, grundlage, seiten, dokumente, lernziele, ort } = vorbereitet;

    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte die Abschlussfrage nicht stellen",
      // Ohne Abschlussfrage endet der Schritt gleich, damit die Nacherzählung trotzdem kommt.
      beiFehler: () =>
        alsPerson(db, personId, (tx) =>
          tx.update(schritt).set({ status: imSchritt.offen ? "ausgelassen" : "erledigt" }).where(eq(schritt.id, imSchritt.id)),
        ),
      arbeit: async ({ anlauf, neuerAnlauf, arbeitsschritte }) => {
        // Wie beim Turn: Fällt die Frage durch, fordert der Code einmal eine neue an.
        let antwort = await anlauf(auftrag);
        let anlaeufe = 1;
        let geprueft = fragePruefen(frageDatenLesen(antwort), grundlage);
        if (geprueft.maengel.length > 0) {
          const sitzung = `${auftrag.wechselnd?.sitzung ?? ""}\nPrüfung: Deine letzte Frage bestand die Prüfung nicht:\n${maengelText(geprueft.maengel)}`;
          antwort = await neuerAnlauf({ ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung } });
          anlaeufe = 2;
          geprueft = fragePruefen(frageDatenLesen(antwort), grundlage);
          if (geprueft.maengel.length > 0) console.warn("Abschlussfrage nach zwei Anläufen trotz Mängeln gezeigt:", JSON.stringify(geprueft.maengel));
        }
        const fundstellenGeprueft = await quellenPruefen(antwort, { seiten, entscheider: fundstellen, ort: { personId, sessionId } });
        const n = await alsPerson(db, personId, async (tx) => {
          const [zeile] = await tx
            .insert(nachricht)
            .values({
              personId,
              sessionId,
              schrittId: imSchritt.id,
              rolle: "turny",
              text: antwort,
              art: "lernzielfrage",
              fundstellen: fundstellenGeprueft,
              arbeitsschritte: arbeitsschritte(),
            })
            .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
          if (!zeile) throw new Error("Nachricht nicht gespeichert");
          await neueFrageFesthalten(tx, { ort, schrittId: imSchritt.id, art: "lernzielfrage", antwort, anlaeufe, geprueft, lernziele, dokumente });
          return zeile;
        });
        return { id: n.id, rolle: "turny", text: sichtbarerText(antwort), zeitpunkt: n.zeitpunkt.toISOString() };
      },
    });
  });

  return routen;
}

/** Ticket 86: schreibt Abfragen als Zwischenfrage voraus (03-lernablauf.md, "Zwischenfrage"). */
export interface Vorschreiber {
  /**
   * Schreibt im Hintergrund zu jedem fälligen Lernziel eine Abfragefrage, wenn noch keine bereitliegt (Ticket 154).
   * Wirft nie.
   */
  anstossen: (personId: string, sessionId: string) => void;
  /** Wartet, bis alles geschrieben ist, was für diese Session läuft. Für Tests. */
  fertig: (sessionId: string) => Promise<void>;
}

/**
 * Baut den Vorschreiber. Pro Session schreibt er nacheinander, so liegt pro Lernziel höchstens eine Frage bereit. Die Frage
 * kommt vom Lehrmodell mit den Regeln des Schritts, damit sie wie eine Abfrage im Gespräch geprüft und bewertet wird.
 */
export function vorschreiberErstellen({
  db,
  gateway,
  bedeutung = null,
}: {
  db: Datenbank;
  gateway: Gateway;
  /** Embeddings und Reranker für Turnys Werkzeug "suche" (Ticket 30). null: Suche nur nach Wortlaut. */
  bedeutung?: Bedeutung | null;
}): Vorschreiber {
  const laufend = new Map<string, Promise<void>>();

  /** Schreibt die Frage zum nächsten Lernziel ohne bereitliegende. true: Eine Frage liegt neu bereit. */
  async function schreiben(personId: string, sessionId: string): Promise<boolean> {
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const dran = await vorzuschreiben(tx, personId, sessionId);
      if (!dran) return null;
      const { lage, lernziel, davor } = dran;
      const plan = lage.session.plan?.find((p) => p.nr === dran.schritt.nr) ?? null;
      const dokumente = await dokumenteLesen(tx, sessionId);
      const zeile = abfrageVorgabe({ kurznummer: lernziel.kurznummer, wortlaut: lernziel.wortlaut, davor }, "Abfrage als Zwischenfrage");
      const auftrag: Auftrag = await turnyImKontext(db, tx, lage, alsVerlauf(await eintraegeLesen(tx, sessionId)), {
        personId,
        sessionId,
        zweck: "gespraech",
        regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITT_REGELN}`,
        rahmen: rahmenDerSession(lage),
        wechselnd: { sitzung: sitzungText(lage, plan, [lernziel], dran.schritt.einschaetzung, zeile, []) },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: dran.schritt.id }, dokumente, bedeutung)),
      });
      const grundlage: Pruefgrundlage = { ...pruefgrundlage(lage, await pruefseitenLesen(tx, dokumente)), verlangt: [], anstehend: lernziel.kurznummer };
      return { auftrag, grundlage, lernziel, dokumente, schrittId: dran.schritt.id, themaId: lage.thema?.id ?? null };
    });
    if (!vorbereitet) return false;
    const { auftrag, grundlage, lernziel, dokumente, schrittId, themaId } = vorbereitet;
    const antwort = await gateway.antworten(auftrag, async () => {});
    const daten = frageDatenLesen(antwort);
    const frage = antwortZerlegen(antwort).frage ?? "";
    if (!daten || frage === "" || daten.format === "multiple_choice") {
      console.warn("Abfrage als Zwischenfrage ohne Fragedaten, ohne Frage oder als Multiple Choice, verworfen.");
      return false;
    }
    const geprueft = fragePruefen(daten, grundlage);
    await alsPerson(db, personId, async (tx) => {
      const konzepte = await konzepteFesthalten(
        tx,
        { personId, themaId, sessionId },
        geprueft.punkte.map((p) => p.konzept).filter((k) => k !== null),
      );
      await frageFesthalten(tx, {
        personId,
        sessionId,
        schrittId,
        art: "zwischenfrage",
        frage,
        lernzielId: lernziel.id,
        denkstufe: daten.denkstufe ?? lernziel.denkstufe,
        eigenschaften: daten.eigenschaften,
        maengel: geprueft.maengel,
        punkte: geprueft.punkte.map((p) =>
          neuerPunkt(
            p,
            (p.beleg && dokumente.find((d) => d.kurz === p.beleg?.dokument)?.id) ?? null,
            p.konzept === null ? null : (konzepte.get(p.konzept) ?? null),
          ),
        ),
      });
    });
    return true;
  }

  /** Ticket 154: für jedes fällige Lernziel eine Frage, eines nach dem anderen. Die Grenze fängt einen Fehler im Code ab. */
  async function alleSchreiben(personId: string, sessionId: string): Promise<void> {
    for (let i = 0; i < 20 && (await schreiben(personId, sessionId)); i++);
  }

  return {
    anstossen: (personId, sessionId) => {
      const davor = laufend.get(sessionId) ?? Promise.resolve();
      const diese = davor
        .then(() => alleSchreiben(personId, sessionId))
        .catch((fehler: unknown) => {
          console.error("Turny konnte die Abfrage als Zwischenfrage nicht vorausschreiben:", fehler);
        });
      laufend.set(sessionId, diese);
      void diese.then(() => {
        if (laufend.get(sessionId) === diese) laufend.delete(sessionId);
      });
    },
    fertig: async (sessionId) => {
      while (laufend.has(sessionId)) await laufend.get(sessionId);
    },
  };
}
