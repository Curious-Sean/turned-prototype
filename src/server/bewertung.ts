import { z } from "zod";
import { Abgebrochen, type Auftrag, type Gateway } from "./gateway";
import { REGELN_FUER_ALLE } from "./turny";
import type { Versuch } from "./versuch";
import { optionBuchstabe, type Bewertungskarte, type Ergebnis, type Sicherheit, type Stand, type Urteil, type VersuchArt } from "../shared/schemas";

// Bewertung einer Antwort, Ticket 16. Siehe 03-lernablauf.md, "Bewertung" und "XP". Geurteilt wird pro
// Bewertungspunkt: vorhanden, fehlt oder falsch, dazu, ob ein richtiges Ergebnis auf einer ganz falschen Begründung
// steht. Das Lehrmodell urteilt in einem Aufruf über alles. Der Code leitet daraus Ergebnis, Stand und XP ab.

/** Über dieser Sicherheit ist ein falscher Punkt eine Fehlvorstellung (GLOSSARY.md, "Fehlvorstellung"). */
const SCHWELLE_FEHLVORSTELLUNG = 50;
/** Bis zu dieser Sicherheit ist ein richtiges Ergebnis wackelig. Startwert ohne Evidenz, 03-lernablauf.md. */
const SCHWELLE_WACKELIG = 70;

/** XP pro Stand nach dem Versuch, Startwerte ohne Evidenz aus 03-lernablauf.md, "XP". */
const XP_OHNE_HILFE = 10;
const XP_OHNE_HILFE_SOFORT = 6;
const XP_MIT_HINWEIS = 6;
const XP_MIT_HINWEIS_MINDESTENS = 2;
const XP_GESAGT_ODER_FALSCH = 1;

export interface Urteile {
  /** Das Urteil zu jedem Bewertungspunkt, in der Reihenfolge der Punkte. */
  urteile: Urteil[];
  /** Ein richtiges Ergebnis steht auf einer ganz falschen Begründung. Zählt als falsch, weil es geraten sein kann. */
  begruendungFalsch: boolean;
  /** Die Sicherheit der Person. null: "Weiss nicht". */
  sicherheit: Sicherheit | null;
  /** So viele Hinweise bekam die Person zu dieser Frage. */
  hinweise: number;
  /** Ticket 84: die Art der Frage, mit der die Kette begann. Bei einer Schleife die Lernzielfrage davor. */
  frageArt: VersuchArt;
  /**
   * Ticket 84: Turny hat im Schritt vor dieser Frage den Inhalt erklärt, und die Person hat danach nicht "Kann ich
   * schon" gewählt. Siehe `erklaertVorDerFrage` in versuch.ts.
   */
  erklaert: boolean;
  /** Nur bei einer Schleife: ob ein Punkt der Kette schon vor dieser Antwort vorhanden war. */
  schleife?: { vorherVorhanden: boolean };
  /** Nur bei Multiple Choice (Ticket 23): ob die gewählte Option die richtige ist. Die Urteile gelten dem Denkweg. */
  optionRichtig?: boolean;
}

export interface Folgen {
  ergebnis: Ergebnis;
  stand: Stand;
  xp: number;
  /** Ein falscher Punkt bei Sicherheit über 50 %. */
  fehlvorstellung: boolean;
  /** Richtig, aber bei Sicherheit 70 % oder weniger. Kommt bald in anderer Form wieder. */
  wackelig: boolean;
  /** Eine Schleifenantwort, die keinen offenen Punkt trifft und nichts Falsches sagt (Ticket 89). */
  keinFortschritt: boolean;
}

/** Ergebnis, Stand und XP aus den Urteilen pro Punkt, nach den Tabellen in 03-lernablauf.md. */
export function bewertungFolgen(u: Urteile): Folgen {
  const keinFortschritt = u.schleife !== undefined && !u.begruendungFalsch && u.urteile.every((x) => x === "fehlt");
  const ergebnis = u.optionRichtig === false ? "falsch" : keinFortschritt ? (u.schleife?.vorherVorhanden ? "teilweise" : "falsch") : ergebnisAus(u);
  const stand = standAus(ergebnis, u.hinweise, u.frageArt, u.erklaert);
  return {
    ergebnis,
    stand,
    xp: xpAus(stand, u.hinweise),
    ...merkmale(ergebnis, u.urteile, u.sicherheit, u.optionRichtig === false),
    keinFortschritt,
  };
}

/**
 * Ticket 156: Die Person bewertet sich selbst, in der Zwischenfrage und beim Wiederholen, ohne Hinweis und ohne
 * Erklärung davor. Stand und XP wie nach einer Bewertung durch Turny (03-lernablauf.md, "Zwischenfrage"), wackelig wie
 * sonst. Eine Fehlvorstellung erkennt die Selbstbewertung nicht: Die Person gibt nur genannt oder nicht genannt an.
 */
export function selbstbewertungFolgen(ergebnis: Ergebnis, sicherheit: Sicherheit | null, frageArt: VersuchArt): Folgen {
  const stand = standAus(ergebnis, 0, frageArt, false);
  return { ergebnis, stand, xp: xpAus(stand, 0), fehlvorstellung: false, wackelig: merkmale(ergebnis, [], sicherheit).wackelig, keinFortschritt: false };
}

/** Ticket 156: das Ergebnis aus der Checkliste. Alle Punkte abgehakt ist richtig, keiner falsch, sonst teilweise. */
export function ergebnisAusCheckliste(urteile: Urteil[]): Ergebnis {
  return ergebnisAus({ urteile, begruendungFalsch: false });
}

/** `optionFalsch`: Bei Multiple Choice ist die gewählte Option falsch, eine falsche Aussage im Ergebnis (GLOSSARY.md). */
function merkmale(ergebnis: Ergebnis, urteile: (Urteil | null)[], sicherheit: Sicherheit | null, optionFalsch = false) {
  return {
    fehlvorstellung: (urteile.includes("falsch") || optionFalsch) && (sicherheit ?? 0) > SCHWELLE_FEHLVORSTELLUNG,
    wackelig: ergebnis === "richtig" && sicherheit !== null && sicherheit <= SCHWELLE_WACKELIG,
  };
}

/**
 * Die Karten für das Gespräch, eine pro abgeschlossener Frage (03-lernablauf.md, "Ist der Versuch abgeschlossen"). Eine
 * Frage ist die Lernzielfrage mit ihren Schleifen. Die Karte steht bei der letzten bewerteten Antwort und zeigt deren
 * Ergebnis, Stand und XP, dazu die Punkte der Frage mit ihrem letzten Urteil. "Lösung scheint falsch" meldet die
 * Lernzielfrage. `kuerzel` gibt zur ID eines Dokuments sein Kürzel in der Session.
 */
export function bewertungskarten(versuche: Versuch[], kuerzel: (dokumentId: string) => string | undefined): Bewertungskarte[] {
  const karten: Bewertungskarte[] = [];
  for (const frage of versuche) {
    if (frage.ursprungId !== null || !frage.abgeschlossen) continue;
    const bewertet = [frage, ...versuche.filter((v) => v.ursprungId === frage.id)].filter((v) => v.ergebnis !== null);
    const letzte = bewertet.at(-1);
    if (!letzte?.ergebnis || letzte.stand === null || letzte.xp === null || letzte.antwortNachrichtId === null) continue;
    const urteil = new Map<string, Urteil>();
    for (const v of bewertet) for (const p of v.punkte) if (p.urteil !== null) urteil.set(p.wortlaut, p.urteil);
    karten.push({
      versuchId: frage.id,
      nachrichtId: letzte.antwortNachrichtId,
      ergebnis: letzte.ergebnis,
      stand: letzte.stand,
      xp: letzte.xp,
      fehlvorstellung: bewertet.some((v) => v.ergebnis !== null && merkmaleVon(v).fehlvorstellung),
      wackelig: merkmaleVon(letzte).wackelig,
      ...(frage.format === "multiple_choice" && frage.richtigeOption !== null
        ? { option: { optionen: frage.optionen, richtig: frage.richtigeOption, gewaehlt: frage.option } }
        : {}),
      punkte: frage.punkte.map((p) => {
        const dokument = p.dokumentId === null ? undefined : kuerzel(p.dokumentId);
        const weitere = p.weitereBelege.flatMap((b) => {
          const kurz = kuerzel(b.dokumentId);
          return kurz === undefined ? [] : [{ dokument: kurz, seite: b.seite, zeitmarke: b.zeitmarke }];
        });
        return {
          nr: p.nr,
          wortlaut: p.wortlaut,
          urteil: urteil.get(p.wortlaut) ?? p.urteil,
          beleg: dokument === undefined ? null : { dokument, seite: p.seite, zeitmarke: p.zeitmarke },
          ...(weitere.length > 0 ? { weitereBelege: weitere } : {}),
        };
      }),
      loesungGemeldet: frage.loesungGemeldet,
    });
  }
  return karten;
}

/** Ticket 33: Der bewertete Versuch ist eine Fehlvorstellung, für "Meine Fehler". */
export function istFehlvorstellung(v: Versuch): boolean {
  return v.ergebnis !== null && merkmaleVon(v).fehlvorstellung;
}

function merkmaleVon(v: Versuch) {
  return merkmale(
    v.ergebnis ?? "falsch",
    v.punkte.map((p) => p.urteil),
    v.sicherheit,
    v.format === "multiple_choice" && v.option !== v.richtigeOption,
  );
}

/**
 * Ergebnis nach der Tabelle in 03-lernablauf.md, "Bewertung". Eine Schleife fragt nur die offenen Punkte. Trifft ihre
 * Antwort keinen und sagt nichts Falsches, ist das kein Fortschritt (Ticket 89): Das Ergebnis gilt für die ganze Kette,
 * teilweise, wenn vorher schon ein Punkt vorhanden war, sonst falsch wie schon davor. Siehe `bewertungFolgen`.
 */
function ergebnisAus({ urteile, begruendungFalsch }: Pick<Urteile, "urteile" | "begruendungFalsch">): Ergebnis {
  if (begruendungFalsch || !urteile.includes("vorhanden")) return "falsch";
  return urteile.every((x) => x === "vorhanden") ? "richtig" : "teilweise";
}

/**
 * Stand nach dem Versuch. Teilweise zählt wie im Mockup als "mit Hinweis". "Gesagt" setzt der zweite Ausgang der
 * Free-Recall-Schleife, siehe `bewertungFesthalten`. Ticket 84: Richtig ohne Hinweis ist "ohne Hilfe sofort" nur bei
 * einer Lernzielfrage oder Etappe einer Aufgabe (Ticket 85) nach Turnys Erklärung im Schritt, sonst "ohne Hilfe später" (03-lernablauf.md, "Ohne Hilfe sofort
 * oder später"). Eine wegen "Frage zu eng" neu gestellte Frage zählt wie die Lernzielfrage, mit der ihre Kette begann.
 */
function standAus(ergebnis: Ergebnis, hinweise: number, frageArt: VersuchArt, erklaert: boolean): Stand {
  switch (ergebnis) {
    case "richtig":
      if (hinweise > 0) return "hinted";
      return (frageArt === "lernzielfrage" || frageArt === "aufgabe") && erklaert ? "unaided_now" : "unaided";
    case "teilweise":
      return "hinted";
    case "falsch":
      return "wrong";
  }
}

function xpAus(stand: Stand, hinweise: number): number {
  switch (stand) {
    case "retained":
    case "unaided":
    case "selbst":
      return XP_OHNE_HILFE;
    case "unaided_now":
      return XP_OHNE_HILFE_SOFORT;
    case "hinted":
      return Math.max(XP_MIT_HINWEIS_MINDESTENS, XP_MIT_HINWEIS - hinweise);
    case "told":
    case "wrong":
      return XP_GESAGT_ODER_FALSCH;
    case "open":
      return 0;
  }
}

/**
 * Regeln für das Urteil pro Punkt. Turny sieht dabei nur Frage, Bewertungspunkte und Antwort, nicht das Gespräch:
 * Gemessen wird an den Punkten, die vor der Antwort feststanden (03-lernablauf.md, "Kein Nachgeben").
 */
export const BEWERTUNG_REGELN = `Auftrag: eine Antwort Punkt für Punkt beurteilen.
Wozu: Die Person hat eine Frage aus dem Kopf beantwortet. Was die richtige Antwort enthält, stand vor ihrer Antwort fest, als nummerierte Bewertungspunkte. Aus deinem Urteil pro Punkt berechnet der Code Ergebnis, Stand und XP. Danach gibt Turny im Gespräch die Rückmeldung.

Die Nachricht nennt die Frage, die Bewertungspunkte und die Antwort. Bei Multiple Choice nennt sie dazu die Optionen und die gewählte Option, und die Antwort ist der Denkweg der Person: Die Option prüft der Code, du beurteilst den Denkweg an den Punkten. Hängt ein Bild an der Nachricht, ist es eine Skizze der Person und gehört zu ihrer Antwort: Was die Skizze zeigt, zählt wie geschriebener Text. Miss die Antwort an jedem Punkt einzeln, mit genau einem dieser Urteile:
- "vorhanden": Die Antwort trifft die Aussage des Punkts, auch in eigenen Worten, mit anderen Begriffen oder knapper.
- "fehlt": Die Antwort sagt zu diesem Punkt nichts.
- "nicht_gefragt": Die Antwort sagt zu diesem Punkt nichts, und die Frage verlangt ihn nicht: Wer genau das beantwortet, wonach die Frage fragt, kommt nicht auf diesen Punkt. Miss das am Wortlaut der Frage. Der Code stellt die Frage dann neu.
- "falsch": Die Antwort sagt zu diesem Punkt etwas, das ihm widerspricht. Dazu gehören "aussage", die falsche Stelle der Antwort im Wortlaut, und "ursache", deine Vermutung in einem Satz, woher der Fehler kommt, etwa eine Verwechslung mit einem Nachbarbegriff.

"begruendungFalsch" ist true, wenn die Antwort beim richtigen Ergebnis landet, ihre Begründung aber ganz falsch ist. So ein Ergebnis kann geraten sein. Sonst ist es false.

Fertig ist das Urteil, wenn jeder Bewertungspunkt genau ein Urteil hat, jedes Urteil "falsch" Aussage und Ursache nennt und "begruendungFalsch" dasteht.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const BEWERTUNG_FORM = `{"punkte":[{"nr":1,"urteil":"vorhanden"},{"nr":2,"urteil":"falsch","aussage":"...","ursache":"..."}],"begruendungFalsch":false}`;

/** Was Turny zum Urteilen bekommt. */
export interface Bewertungsauftrag {
  personId: string;
  sessionId: string;
  frage: string;
  /** Der Wortlaut der Bewertungspunkte, in ihrer Reihenfolge. Nummer 1 ist der erste. */
  punkte: string[];
  antwort: string;
  /** Ticket 24: das PNG der Skizze, die die Person mit der Antwort schickte. */
  skizze?: Uint8Array;
  /** Ticket 278: die weiteren eingefügten Bilder der Antwort. */
  weitereBilder?: Uint8Array[];
  sicherheit: Sicherheit | null;
  /** So viele Hinweise bekam die Person in der Kette bis zu dieser Antwort. */
  hinweise: number;
  /** Ticket 84: die Art der Frage, mit der die Kette begann, und ob Turny vorher im Schritt erklärt hat. */
  frageArt: VersuchArt;
  erklaert: boolean;
  /** Nur bei einer Schleife: ob ein Punkt der Kette schon vor dieser Antwort vorhanden war. */
  schleife?: { vorherVorhanden: boolean };
  /** Nur bei Multiple Choice (Ticket 23): Optionen, richtige und gewählte Option ab 0. `antwort` ist der Denkweg. */
  mc?: { optionen: string[]; richtig: number; gewaehlt: number | null };
  /** Ticket 379: Die Person bricht ab. Die Bewertung endet dann mit `Abgebrochen`, ohne ein Urteil. */
  abbruch?: AbortSignal;
}

/**
 * Das Urteil zu einem Punkt. `aussage` und `ursache` nur bei falsch. `nichtGefragt`: Der Punkt fehlt, weil die Frage
 * nicht nach ihm fragte (Ticket 89, "Frage zu eng"). Er zählt nicht für das Ergebnis, die Frage wird neu gestellt.
 */
export interface PunktUrteil {
  nr: number;
  urteil: Urteil;
  aussage: string | null;
  ursache: string | null;
  nichtGefragt: boolean;
}

export interface Bewertung extends Folgen {
  punkte: PunktUrteil[];
  /** Ein richtiges Ergebnis steht auf einer ganz falschen Begründung. */
  begruendungFalsch: boolean;
  /** Nur bei Multiple Choice: der Buchstabe der gewählten Option, null ohne Wahl, und ob sie richtig ist. */
  option?: { buchstabe: string | null; richtig: boolean };
}

const text = z.string().trim().min(1).max(1000);

/** Das Urteil des Lehrmodells. */
interface Lehrmodellurteil {
  punkte: ({ nr: number; urteil: "vorhanden" | "fehlt" | "nicht_gefragt" } | { nr: number; urteil: "falsch"; aussage: string; ursache: string })[];
  begruendungFalsch: boolean;
}

/**
 * Was das Lehrmodell liefern muss: jeder der `anzahl` Punkte genau einmal, bei falsch mit Aussage und Ursache, und
 * `begruendungFalsch`. `z.union` statt `z.discriminatedUnion`: Daraus wird im
 * JSON-Schema anyOf statt oneOf, und nur anyOf nimmt jeder Anbieter im Modus für strukturierte Ausgabe an.
 */
function urteilSchemaFuer(anzahl: number): z.ZodType<Lehrmodellurteil> {
  const nummern = Array.from({ length: anzahl }, (_, i) => i + 1);
  const punkte = z
    .array(
      z.union([
        z.object({ nr: z.number().int(), urteil: z.enum(["vorhanden", "fehlt", "nicht_gefragt"]) }),
        z.object({ nr: z.number().int(), urteil: z.literal("falsch"), aussage: text, ursache: text }),
      ]),
    )
    .refine(
      (p) => p.length === nummern.length && p.every((x, i) => p.findIndex((y) => y.nr === x.nr) === i && nummern.includes(x.nr)),
      { error: `Genau diese Bewertungspunkte brauchen je ein Urteil: ${nummern.join(", ")}` },
    );
  return z.object({ punkte, begruendungFalsch: z.boolean() });
}

/** Die Nachricht zur Bewertung: Frage, Bewertungspunkte und Antwort. */
export function bewertungLage(a: Bewertungsauftrag): string {
  const punkte = a.punkte.map((p, i) => `${String(i + 1)}. ${p}`).join("\n");
  return `Frage:\n${a.frage}\n\nBewertungspunkte:\n${punkte}\n\n${antwortTeil(a)}`;
}

/** Die Antwort der Person, bei Multiple Choice mit Optionen, gewählter Option und Denkweg. */
function antwortTeil(a: Bewertungsauftrag): string {
  return a.mc
    ? `Optionen:\n${a.mc.optionen.map((o, i) => `${optionBuchstabe(i)}. ${o}`).join("\n")}\n\nGewählte Option: ${a.mc.gewaehlt === null ? "keine" : optionBuchstabe(a.mc.gewaehlt)}\n\nDenkweg der Person:\n${a.antwort}`
    : `Antwort der Person:\n${a.antwort}`;
}

/** Der Auftrag "Bewertung" an das Lehrmodell. */
function bewertungAuftrag(a: Bewertungsauftrag): Auftrag {
  return {
    personId: a.personId,
    sessionId: a.sessionId,
    zweck: "bewertung",
    regeln: `${REGELN_FUER_ALLE}\n\n${BEWERTUNG_REGELN}`,
    form: BEWERTUNG_FORM,
    rahmen: "",
    verlauf: [
      {
        rolle: "person",
        text: bewertungLage(a),
        ...(a.skizze ? { bild: { png: a.skizze } } : {}),
        ...(a.weitereBilder?.length ? { weitereBilder: a.weitereBilder.map((png) => ({ png })) } : {}),
      },
    ],
    ...(a.abbruch ? { abbruch: a.abbruch } : {}),
  };
}

/**
 * Ob der Code "nicht gefragt" annimmt (Ticket 89, "Frage zu eng"). Sonst gilt der Punkt als fehlend. Die Grenzen
 * halten Turny davon ab, eine Lücke damit wegzuerklären: Das Urteil fällt ohne das Gespräch, nur an Frage, Punkten und
 * Antwort. Es gilt nur für die Antwort auf die Lernzielfrage, die der Code vor der Anzeige geprüft hat, also einmal pro
 * Kette; Schleifenfragen lassen den Inhalt bewusst offen. Es gilt nicht, wenn die Antwort etwas Falsches sagt, und
 * nicht, wenn danach kein gefragter Punkt übrig bliebe.
 */
function zuEngAnnehmen(a: Bewertungsauftrag, urteile: (Urteil | "nicht_gefragt")[]): boolean {
  return a.schleife === undefined && !urteile.includes("falsch") && urteile.some((u) => u !== "nicht_gefragt");
}

/**
 * Das Lehrmodell urteilt pro Bewertungspunkt und darüber, ob ein richtiges Ergebnis auf ganz falscher Begründung steht.
 * Der Code leitet Ergebnis, Stand und XP ab. Wirft wie `Gateway.geformt`.
 */
export async function antwortBewerten(gateway: Gateway, a: Bewertungsauftrag): Promise<Bewertung> {
  const { punkte: roh, begruendungFalsch } = await gateway.geformt(bewertungAuftrag(a), urteilSchemaFuer(a.punkte.length));
  if (a.abbruch?.aborted) throw new Abgebrochen();
  const inReihe = roh.toSorted((x, y) => x.nr - y.nr);
  const zuEng = zuEngAnnehmen(a, inReihe.map((p) => p.urteil));
  const punkte = inReihe.map(
    (p): PunktUrteil => ({
      nr: p.nr,
      urteil: p.urteil === "nicht_gefragt" ? "fehlt" : p.urteil,
      aussage: p.urteil === "falsch" ? p.aussage : null,
      ursache: p.urteil === "falsch" ? p.ursache : null,
      nichtGefragt: zuEng && p.urteil === "nicht_gefragt",
    }),
  );
  const folgen = bewertungFolgen({
    urteile: punkte.filter((p) => !p.nichtGefragt).map((p) => p.urteil),
    begruendungFalsch,
    sicherheit: a.sicherheit,
    hinweise: a.hinweise,
    frageArt: a.frageArt,
    erklaert: a.erklaert,
    ...(a.schleife ? { schleife: a.schleife } : {}),
    ...(a.mc ? { optionRichtig: a.mc.gewaehlt === a.mc.richtig } : {}),
  });
  const option = a.mc && {
    buchstabe: a.mc.gewaehlt === null ? null : optionBuchstabe(a.mc.gewaehlt),
    richtig: a.mc.gewaehlt === a.mc.richtig,
  };
  return { ...folgen, punkte, begruendungFalsch, ...(option ? { option } : {}) };
}

/** Die Bewertung für Turnys Rückmeldung in <messwerte>: Ergebnis und Urteil pro Punkt, bei falsch Aussage und Ursache. */
export function bewertungText(b: Bewertung): string {
  const zusatz = [b.fehlvorstellung ? "Fehlvorstellung" : null, b.wackelig ? "wackelig" : null].filter((x) => x !== null);
  return [
    b.keinFortschritt
      ? "Bewertung der letzten Antwort: kein Fortschritt. Sie trifft keinen offenen Punkt und sagt nichts Falsches."
      : `Bewertung der letzten Antwort: ${b.ergebnis}${zusatz.length > 0 ? ` (${zusatz.join(", ")})` : ""}`,
    ...(b.option
      ? [
          b.option.buchstabe === null
            ? "Multiple Choice. Gewählte Option: keine. Die Punkte gelten dem Denkweg."
            : `Multiple Choice. Gewählte Option: ${b.option.buchstabe}, ${b.option.richtig ? "richtig" : "falsch"}. Die Punkte gelten dem Denkweg.`,
        ]
      : []),
    ...b.punkte.map(
      (p) =>
        `Punkt ${String(p.nr)}: ${p.urteil}${p.nichtGefragt ? ", die Frage fragt nicht danach" : ""}${p.urteil === "falsch" ? `. Aussage der Person: "${p.aussage ?? ""}". Vermutete Ursache: ${p.ursache ?? ""}` : ""}`,
    ),
  ].join("\n");
}
