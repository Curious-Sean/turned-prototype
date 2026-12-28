import { abruffrageText } from "../shared/abruf";
import type { Bedeutung } from "./bedeutung";
import { befindenText } from "./zwischenfrage";
import { Hono, type Context } from "hono";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { mitZitaten } from "../shared/zitat";
import { lernhandlung, nachricht, nebenfrage, person, schritt, seite, session, skizze, ueberspringen, versuch } from "./db/schema";
import { FormFehler, type Auftrag, type Gateway, type VerlaufsEintrag } from "./gateway";
import { idAusPfad, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { eigeneAnweisungen, ORIGINALE, type Anweisungen } from "./anweisungen";
import { exaktDerSession, lageLesen, rahmenDerSession, type Lage } from "./plan";
import { modellFehler } from "./modellfehler";
import { schrittRegeln, ZEICHNUNG_FORM, type Vorgabe } from "./schrittregeln";
import { REGELN_FUER_ALLE } from "./turny";
import { diagrammBitte, diagrammWorueber } from "../shared/diagrammbitte";
import { SVG_BLOCK, svgBereinigen, svgBloeckeBereinigen } from "../shared/svg-diagramm";
import { diagrammAnleitung } from "./diagramm-anleitung";
import { mermaidFehler } from "../web/diagramm";
import { uebersetzen, type Schluessel } from "../shared/woerterbuch";
import { antwortZerlegen, hatMarke, hinweisLesen, merkenLesen, sichtbar as sichtbarerText, vermutungenLesen, type Beleg } from "../shared/antwort";
import { frageDatenLesen, fragePruefen, maengelText, type FremdePunkte, type Mangel, type Pruefgrundlage, type Pruefung } from "./fragepruefung";
import { aufgabeLesen, aufgabePruefen, etappeText, type AufgabePruefung, type GespeicherteEtappe, type NaechsteEtappe } from "./aufgabe";
import { antwortBewerten, bewertungskarten, bewertungText } from "./bewertung";
import {
  ARTEN_IM_SEITENZWEIG,
  ARTEN_MIT_PUNKTEN,
  ARTEN_MIT_VERSUCH,
  alsGesagtFesthalten,
  antwortFesthalten,
  bewertungFesthalten,
  frageFesthalten,
  hinweisFesthalten,
  hinweiseDerSession,
  loesungMelden,
  offeneFrageErsetzen,
  offeneFrageNeuStellen,
  offenerVersuchKurz,
  optionPasst,
  punkteAnlegen,
  ueberspringenFesthalten,
  versucheIn,
  type NachBewertung,
} from "./versuch";
import { kontextAendern, kontextLesen, turnyImKontext, type Gespraechseintrag } from "./gespraechsverlauf";
import { dokumenteLesen, type SessionDokument } from "./session-dokumente";
import { materialNachtragen, seitenFuerLernziele, werkzeugeDerSession } from "./session-material";
import { streamSSE } from "hono/streaming";
import { eingabebilderLesen, skizzenPngs, type Eingabebilder } from "./skizzen";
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
  grobfrageVerwerfen,
  motivationNachtragen,
  grobfrageZurueck,
  grobfragenIn,
  gruppeWaehlen,
  laufendeAbweichung,
  verworfeneAlsAntwort,
  wegDerEingabe,
  type LaufendeAbweichung,
  type NebenDerFrage,
} from "./lernhandlung";
import { z } from "zod";
import { naechsterZug, zugZumGewaehlten, zusammenhangSitzung, type Zug, type Zuglage } from "./zug";
import { abfrageVorgabe, lernzieleDesSchritts, lernzieleImLaufendenSchritt, sitzungText, type Lernziel } from "./sitzungstext";
import { DiagrammUnbrauchbar, einEreignis, pausiertAntwort, turnyAntwort, type Anlaeufe, type Folge, type Turnyteil } from "./turny-antwort";
import { dokumentText, fremdePunktePruefen, quellenPruefen, stelleLesen, type FundstellenEntscheider, type Pruefort, type Pruefseite } from "./quellenpruefung";
import { modellwissenPruefung } from "./materialtreue";
import { alsNaechstesAnwenden } from "./als-naechstes";
import { anstehendesLernziel, gestellteFragen, offeneLernziele, steuern } from "./steuerung";
import { ANTWORT_SCHON_BEWERTET, planAendern, planAenderungLesen, PLANWUNSCH_FOLGT, planmodusVorgabe, type PlanAnlass } from "./planmodus";
import { aenderungenIn, aenderungFesthalten, aenderungZuruecknehmen, vorherLesen } from "./planaenderung";
import { sessionLesen } from "./sessions";
import { fachzeichenAnleitung } from "./fachzeichen";
import { exaktWerteFuerPruefung } from "./exakt-werte";
import { nurZahlenAllein } from "./zahlenpruefung";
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
  alsNaechstesSchema,
  planmodusEingabeSchema,
  abrufantwortSchema,
  type Abrufantwort,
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
  type Materialtreue,
  type Nachricht,
  kontextAendernSchema,
  turnysZeichnungSchema,
  type TurnysZeichnung,
  type ChatMachart,
  type DiagrammEingabe,
  type Machart,
  type DiagrammWahl,
  type Neben,
  type Nebenfrage,
  type ZwischenfrageRueckblick,
  ergebnisSchema,
  type Zitat,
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
type Turneingabe = Omit<z.output<typeof schrittEingabeSchema>, "vermutung" | "weiterLernen" | "machart"> & {
  /** Ticket 604: nur bei einer getippten Bitte, sonst steht sie in `diagramm`. */
  machart?: Machart;
  /** Ticket 110: nur über POST /turny. */
  vermutung?: number | null;
  weiterLernen?: boolean;
  ueberspringen: z.output<typeof ueberspringenSchema> | null;
  /** Ticket 120: die Bitte um ein Diagramm über "Visualisieren als …". Sie geht ohne Entscheider an Turny. */
  diagramm?: z.output<typeof diagrammEingabeSchema>;
  /**
   * Ticket 297: die gespeicherte Nachricht hinter einer mit dem Kreuz verworfenen Grobfrage. Sie gilt ohne Entscheider als
   * Antwort auf die offene Frage, statt einer neuen Nachricht.
   */
  bestehend?: string;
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

/** Die Zeile "Vorgabe:" bei einer Eingabe, die die offene Frage nicht beantwortet (Ticket 19). */
const NEBEN_DER_FRAGE: Record<Exclude<NebenDerFrage, "visualisierung">, Vorgabe> = {
  sonstiges: { art: "neben_sonstiges", zeile: "Vorgabe: Eingabe neben der Frage: etwas anderes als eine Frage zum Stoff." },
  frage_unklar: { art: "neben_unklar", zeile: "Vorgabe: Eingabe neben der Frage: Die Person versteht die offene Frage nicht." },
};

/** Ticket 180: die Zeile "Vorgabe:" im freien Lernen, Plan und Lernziele der Session sind aus. */
const FREI_VORGABE: Vorgabe = { art: "frei", zeile: "Vorgabe: Freies Lernen." };

/** Ticket 110: wie die Regeln die drei Gruppen der Grobfrage nennen, 03-lernablauf.md, "Abweichung". */
const GRUPPE_NAME: Record<Grobgruppe, string> = {
  prozess: "Ergebnis ja, Prozess nein",
  sinnlos: "Fühlt sich sinnlos an",
  angst: "Angst und Anspannung",
};

/** Ticket 110: was eine leichtere Frage hier ersetzen kann. Eine Etappe einer Aufgabe bleibt, wie sie ist. */
type Ersatz = { art: "mit_punkten"; lernziel: string | null } | { art: "ohne_punkte"; offen: string[] } | { art: "keiner" };

const ERSATZ_ZEILE = (e: Ersatz): string =>
  e.art === "keiner"
    ? "Leichtere Frage: hier nicht möglich, die Aufgabe bleibt. Kehr mit <offene_frage/> zurück."
    : e.art === "ohne_punkte"
      ? `Leichtere Frage: ohne <fragedaten>.${
          // Ticket 612: In der Schleife bleiben die offenen Punkte, an ihnen wird auch die leichtere Frage bewertet.
          e.offen.length > 0 ? ` Frag nach einem dieser offenen Bewertungspunkte, die Person sieht sie nicht:\n${e.offen.map((p, i) => `${String(i + 1)}. ${p}`).join("\n")}` : ""
        }`
      : `Leichtere Frage: mit <fragedaten>${e.lernziel === null ? ', "lernziel": null' : ` zu ${e.lernziel}`}.`;

/** Die leichtere Frage in Turnys Antwort. Leer: keine, oder er kehrt mit <offene_frage/> zur offenen zurück. */
function leichtereFrage(antwort: string): string {
  return hatMarke(antwort, "offene_frage") ? "" : (antwortZerlegen(antwort).frage ?? "");
}

/**
 * Eine leichtere Frage ersetzt die offene nur, wenn sie hier möglich ist und ihre Punkte die Prüfung bestehen. Sonst
 * bleibt die offene Frage: Die Person bekommt nie eine Frage, die der Code nicht bewerten kann.
 */
function ersetztOffene(ersatz: Ersatz, antwort: string, geprueft: Pruefung | null): boolean {
  if (leichtereFrage(antwort) === "" || ersatz.art === "keiner") return false;
  return ersatz.art === "ohne_punkte" || (geprueft !== null && geprueft.maengel.length === 0);
}

/** Turnys Text ohne eine eigene Frage, dahinter die offene Frage `wieder`. */
function mitOffenerFrage(antwort: string, wieder: string): string {
  const text = bisZurFrage(antwort).replace(/\s*<fragedaten>[\s\S]*?<\/fragedaten>/g, "").replace(/\s*<offene_frage\s*\/>/g, "");
  return `${text.trimEnd()}\n\n${wieder}`;
}

/**
 * Ticket 110: die Zeile "Vorgabe:" im Gespräch zur Abweichung. Nur nach einem Klick gibt der Code den Ablauf der Gruppe
 * vor. Antwortet die Person in eigenen Worten, wählt Turny selbst.
 */
function abweichungVorgabe(gruppe: Grobgruppe, klick: "vermutung" | "weiter_lernen" | null, offeneZiele: number): Vorgabe {
  const name = `„${GRUPPE_NAME[gruppe]}“`;
  if (klick === "vermutung") {
    return { art: `abweichung_reaktion_${gruppe}`, zeile: `Vorgabe: Reaktion nach einer Abweichung. Die Person hat deine Vermutung angeklickt. Folge dem Ablauf der Gruppe ${name}.` };
  }
  if (klick === "weiter_lernen") {
    const rest = offeneZiele === 1 ? "bleibt 1 Lernziel" : `bleiben ${String(offeneZiele)} Lernziele`;
    return {
      art: `abweichung_reaktion_${gruppe}`,
      zeile: `Vorgabe: Reaktion nach einer Abweichung. Die Person hat „Weiter lernen“ angeklickt. Folge dem Ablauf der Gruppe ${name} ab Punkt 2. Bis zum Ende der Lernzielgruppe ${rest}.`,
    };
  }
  return { art: "abweichung_gespraech", zeile: `Vorgabe: Gespräch nach einer Abweichung. Die Person antwortet in eigenen Worten. Du wählst selbst, wie du reagierst. Gewählte Gruppe: ${name}.` };
}

/**
 * Ticket 205: was die Person in den Einstellungen eingetragen hat, nur die Liste, die zur Gruppe gehört. So geht an das
 * Lehrmodell nicht mehr, als der Ablauf braucht.
 */
async function guttunZeilen(tx: AppDb, personId: string, gruppe: Grobgruppe): Promise<string[]> {
  if (gruppe === "sinnlos") return [];
  const [p] = await tx.select({ ressourcen: person.ressourcen, feiern: person.feiern }).from(person).where(eq(person.id, personId));
  const eintraege = (gruppe === "angst" ? p?.ressourcen : p?.feiern) ?? [];
  const wert = eintraege.length === 0 ? "noch nichts eingetragen" : eintraege.map((e) => `„${e}“`).join(", ");
  return [`${gruppe === "angst" ? "Das tut der Person gut" : "So feiert die Person"}: ${wert}.`];
}

/** Für die gemeinsamen Texte einer Bitte um ein Diagramm (diagrammbitte.ts), der Browser gibt dort sein `t` mit. */
const uebersetzer =
  (sprache: Sprache) =>
  (schluessel: Schluessel, werte?: Record<string, string>): string =>
    uebersetzen(sprache, schluessel, werte);

/** Die gewünschte Art für Turny, mit ihrem Zweck, bei "eigene" in den Worten der Person. */
function artFuerTurny(art: Exclude<DiagrammWahl, "automatisch">, form: string): string {
  if (art === "eigene") return form === "" ? "in der Form, die die Person nennt" : `in der Form „${form}“`;
  return `der Art ${uebersetzen("de", `diagramm.art.${art}`)} (${uebersetzen("de", `diagramm.art.${art}_hilfe`)})`;
}

/** Die Vorgabe bei der Bitte um ein Diagramm, über "Visualisieren als …" oder getippt (Ticket 120, 121, 556, 602). */
function diagrammVorgabe({ art, form }: Pick<DiagrammEingabe, "art" | "form">, worueber: string | null, frei = false): Vorgabe {
  const bitte = `die Bitte um ein Diagramm${art === "automatisch" ? "" : ` ${artFuerTurny(art, form)}`}${worueber === null ? "" : `, über ${worueber}`}.`;
  return frei ? { art: "frei_diagramm", zeile: `Vorgabe: Freies Lernen: ${bitte}` } : { art: "diagramm", zeile: `Vorgabe: Eingabe neben der Frage: ${bitte}` };
}

/**
 * Ticket 602: Regeln und Denktiefe eines Auftrags, dessen Antwort ein Diagramm ist. Von den Regeln des Gesprächs gelten
 * nur die für alle, die übrigen verlangen Fragen und Tags. Wenig Denken, denn die Anleitung gibt Masse und Raster vor.
 */
const zumZeichnen = (art: DiagrammWahl, machart: ChatMachart) =>
  machart === "schnell"
    ? { regeln: `${REGELN_FUER_ALLE}\n\n${diagrammAnleitung(art, machart)}` }
    : { regeln: `${REGELN_FUER_ALLE}\n\n${diagrammAnleitung(art, machart)}`, denktiefe: "niedrig" as const };

/** Der letzte Mermaid-Block einer Antwort, auch ohne Ende. */
const MERMAID_BLOCK = /```mermaid[^\S\n]*\n([\s\S]*?)(```|$(?![\s\S]))/g;

/** Warum in Turnys Antwort kein lesbares Diagramm steht. null: Es steht eines darin. */
function diagrammMangel(antwort: string, machart: ChatMachart): string | null {
  const block = [...antwort.matchAll(machart === "schnell" ? MERMAID_BLOCK : SVG_BLOCK)].at(-1);
  if (!block) return `Es fehlt der Codeblock \`\`\`${machart === "schnell" ? "mermaid" : "svg"}`;
  if (block[2] === "") return "Der Codeblock endet nicht";
  if (machart === "schnell") return mermaidFehler(block[1] ?? "");
  const ergebnis = svgBereinigen(block[1] ?? "");
  return ergebnis.ok ? null : ergebnis.grund;
}

/** Die Zeile für den zweiten Anlauf, wenn in Turnys Antwort kein lesbares Diagramm steht. */
function diagrammPruefung(antwort: string, machart: ChatMachart): string[] {
  const mangel = diagrammMangel(antwort, machart);
  return mangel === null
    ? []
    : [`Prüfung: Deiner Antwort fehlte ein lesbares Diagramm. ${mangel}. Schreib die ganze Antwort neu, mit einem einfacheren Diagramm als gültigem ${machart === "schnell" ? "Mermaid" : "SVG"}.`];
}

/** Nach dem letzten Anlauf: Ohne lesbares Diagramm wird nichts gespeichert, die Person sieht eine Meldung. */
function diagrammVerlangen(antwort: string, machart: ChatMachart): void {
  if (diagrammPruefung(antwort, machart).length > 0) throw new DiagrammUnbrauchbar();
}

/** Ticket 556: die Vorgabe für ein Diagramm in der Machart "nachbearbeitbar". */
function zeichnungVorgabe({ art, form }: DiagrammEingabe, worueber: string): Vorgabe {
  const wunsch =
    art === "automatisch"
      ? "Nennt die Bitte eine Form, gilt sie. Sonst wählst du die, die die Beziehung trägt."
      : art === "ueberblick"
        ? "Sie zeigt den Überblick über alle Teilgebiete, die der Stoff dazu hat: je Teilgebiet ein Kasten, dessen Text in der ersten Zeile das Teilgebiet nennt und darunter zwei bis vier tragende Begriffe, je Begriff eine Zeile, zusammen höchstens zwölf Wörter. Höchstens sechs Kästen in höchstens drei Spalten, bei mehr Teilgebieten fasst du verwandte zusammen. Dazwischen die beschrifteten Beziehungen."
        : `Gewünscht ist sie ${artFuerTurny(art, form).replace(/^der Art /, "als ")}.`;
  return { art: "zeichnung", zeile: `Vorgabe: Zeichnung zum Nachbearbeiten, über ${worueber}. ${wunsch}` };
}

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
const NACHFRAGE_VORGABE: Vorgabe = {
  art: "nachfrage",
  zeile:
    "Vorgabe: Die Person hat seit einigen Minuten nichts geschrieben. Deine ganze Antwort ist ein Satz im Fliesstext: Frag, ob sie noch an der offenen Frage arbeitet, und nenne deren Thema.",
};

const NEBENFRAGE_VORGABE = {
  rueckfrage: { art: "nebenfrage", zeile: "Vorgabe: Nebenfrage. Frag zurück." },
  antwort: { art: "nebenfrage", zeile: "Vorgabe: Nebenfrage. Antworte." },
} as const;

/** Die Nebenfragen der Session, älteste zuerst. */
async function nebenfragenIn(tx: AppDb, sessionId: string): Promise<Nebenfrage[]> {
  const zeilen = await tx
    .select({
      id: nebenfrage.id,
      frage: nebenfrage.frage,
      rueckfrage: nebenfrage.rueckfrage,
      gedanke: nebenfrage.gedanke,
      antwort: nebenfrage.antwort,
      zitate: nebenfrage.zitate,
      gedankeZitate: nebenfrage.gedankeZitate,
      skizzeId: nebenfrage.skizzeId,
      gedankeSkizzeId: nebenfrage.gedankeSkizzeId,
      weitereSkizzen: nebenfrage.weitereSkizzen,
      gedankeWeitereSkizzen: nebenfrage.gedankeWeitereSkizzen,
      zeitpunkt: nebenfrage.zeitpunkt,
    })
    .from(nebenfrage)
    .where(eq(nebenfrage.sessionId, sessionId))
    .orderBy(asc(nebenfrage.zeitpunkt), asc(nebenfrage.id));
  return zeilen.map((z) => ({ ...z, zeitpunkt: z.zeitpunkt.toISOString() }));
}

/** Ticket 222: die beantworteten Zwischenfragen der Session, älteste zuerst, zum Nachlesen im Nebenfenster. */
async function zwischenfragenIn(tx: AppDb, sessionId: string): Promise<ZwischenfrageRueckblick[]> {
  const zeilen = await tx
    .select({ versuchId: versuch.id, frage: versuch.frage, antwort: versuch.antwort, ergebnis: versuch.ergebnis, am: versuch.beantwortetAm })
    .from(versuch)
    .where(and(eq(versuch.sessionId, sessionId), inArray(versuch.art, [...ARTEN_IM_SEITENZWEIG]), isNotNull(versuch.beantwortetAm)))
    .orderBy(asc(versuch.beantwortetAm));
  return zeilen.flatMap((z) =>
    z.am === null
      ? []
      : [{ versuchId: z.versuchId, frage: z.frage, antwort: z.antwort ?? "", ergebnis: ergebnisSchema.nullable().catch(null).parse(z.ergebnis), zeitpunkt: z.am.toISOString() }],
  );
}

/** Was der Code auf den Wunsch nach Pause sagt, ohne Turny. Die offene Frage wartet. */
const PAUSE: Record<Sprache, string> = {
  de: "Mach ruhig Pause. Deine Frage wartet hier, bis du zurück bist.",
  en: "Take a break. Your question will wait here until you are back.",
};

/** Ticket 478: Die Einstiegsfrage stellt der Code. Sie fragt Wissen ab, im Code heisst sie weiter Einschätzung. */
const EINSCHAETZUNG: Record<Sprache, (schritt: string) => string> = {
  de: (s) => `Schreibe alles auf, was du über „${s}“ weisst und wo du dich unsicher fühlst.`,
  en: (s) => `Write down everything you know about “${s}” and where you feel unsure.`,
};

/**
 * Was die Prüfung einer Lernzielfrage über die Session wissen muss: die Lernziele, die Turny sieht, Exakt-Werte,
 * Materialtreue und den Text jeder Seite des Materials. Eine Zeitmarke führt auf die Seite, auf der sie steht.
 */
function pruefgrundlage(lage: Lage, seiten: Pruefseite[]): Pruefgrundlage {
  const exakt = exaktDerSession(lage);
  return {
    lernziele: lage.lernziele.filter((l) => !l.ausKontextEntfernt).map((l) => l.kurznummer),
    exaktWerte: exakt ? exaktWerteFuerPruefung(exakt) : "",
    jedeZahlErlaubt: !lage.zahlenImZusammenhang,
    materialtreue: lage.session.materialtreue,
    stelleLesen: (beleg: Beleg) => stelleLesen(seiten, beleg),
    dokumentLesen: (beleg: Beleg) => dokumentText(seiten, beleg.dokument),
  };
}

/** Wer beim Prüfen urteilt. `fundstellen` null: Kein Entscheider für Fundstellen ist angeschlossen. */
interface Pruefer {
  entscheider: Entscheider;
  fundstellen: FundstellenEntscheider | null;
}

/**
 * Urteilt der Entscheider, dass eine Stelle in einer anderen Sprache den Punkt nicht stützt, ist das ein Mangel wie beim
 * Vergleich der Kernwörter (Ticket 507).
 */
async function fremdeMaengel(geprueft: { maengel: Mangel[]; fremd: FremdePunkte }, pruefer: Pruefer, wer: Pruefort): Promise<Mangel[]> {
  const ohneStuetze = await fremdePunktePruefen(geprueft.fremd, pruefer.fundstellen, wer);
  for (const { punkt } of ohneStuetze) punkt.pruefergebnis = "nicht_gestuetzt";
  return ohneStuetze.map((f) => f.mangel);
}

/** Prüft eine Frage vor der Anzeige. Eine Zahl im Zusammenhang eines Konzepts ist kein Mangel (Ticket 437). */
async function frageVorAnzeige(pruefer: Pruefer, antwort: string, grundlage: Pruefgrundlage, wer: Pruefort): Promise<Pruefung> {
  const geprueft = fragePruefen(frageDatenLesen(antwort), { ...grundlage, antwort });
  const frage = { frage: antwortZerlegen(antwort).frage ?? "", punkte: geprueft.punkte.map((p) => p.wortlaut) };
  const [maengel, fremde] = await Promise.all([
    nurZahlenAllein(geprueft.maengel, [frage], pruefer.entscheider, wer),
    fremdeMaengel(geprueft, pruefer, wer),
  ]);
  return { ...geprueft, maengel: [...maengel, ...fremde] };
}

/** Dasselbe für eine Aufgabe. Jev sieht je Etappe Information und Frage: Dort stehen die Zahlen, die der Fall vorgibt. */
async function aufgabeVorAnzeige(pruefer: Pruefer, antwort: string, grundlage: Pruefgrundlage, wer: Pruefort): Promise<AufgabePruefung> {
  const geprueft = aufgabePruefen(aufgabeLesen(antwort), { ...grundlage, antwort });
  const etappen = geprueft.etappen.map((e) => ({ frage: `${e.information}\n${e.frage}`, punkte: e.punkte.map((p) => p.wortlaut) }));
  const [maengel, fremde] = await Promise.all([
    nurZahlenAllein(geprueft.maengel, etappen, pruefer.entscheider, wer),
    fremdeMaengel(geprueft, pruefer, wer),
  ]);
  return { ...geprueft, maengel: [...maengel, ...fremde] };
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
  /** Ticket 278: die weiteren eingefügten Bilder der Nachricht, in ihrer Reihenfolge. */
  weitere: { id: string; png: Uint8Array }[];
  /** Ticket 263: Text, den die Person angestrichen hat und mit der Nachricht schickte. */
  zitate: Zitat[];
  /** Ticket 554: Die Nachricht gehört zum Nebenkontext. */
  neben: Neben | null;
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
      zitate: nachricht.zitate,
      neben: nachricht.neben,
      skizzeId: skizze.id,
      skizzePng: skizze.vorschau,
      abweichung: lernhandlung.abweichung,
      abweichungStand: lernhandlung.abweichungStand,
      weitereSkizzen: nachricht.weitereSkizzen,
    })
    .from(nachricht)
    .leftJoin(skizze, eq(skizze.id, nachricht.skizzeId))
    .leftJoin(lernhandlung, eq(lernhandlung.nachrichtId, nachricht.id))
    .where(eq(nachricht.sessionId, sessionId))
    .orderBy(asc(nachricht.nr));
  const weitere = await skizzenPngs(tx, zeilen.flatMap((z) => z.weitereSkizzen));
  return zeilen.map(({ skizzeId, skizzePng, weitereSkizzen, abweichung, abweichungStand, ...e }, i) => ({
    ...e,
    // Ticket 554: Die Eingabe hinter einer Grobfrage gehört zum Gespräch über die Motivation, ausser das Kreuz verwarf sie.
    neben: abweichung === "motivational" && abweichungStand !== "verworfen" && abweichungStand !== "antwort" ? ("abweichung" as const) : e.neben,
    // Ticket 297: Die Eingabe hinter einer mit dem Kreuz geschlossenen Grobfrage trägt die Art der Frage, die damals
    // offen war, nach derselben Regel wie `offeneFrage`.
    art:
      abweichungStand === "antwort" && e.art === null
        ? (zeilen.slice(0, i).findLast((z) => z.schrittId === e.schrittId && z.rolle === "turny")?.art ?? "einschaetzung")
        : e.art,
    skizze: skizzeId === null || skizzePng === null ? null : { id: skizzeId, png: skizzePng },
    weitere: weitereSkizzen.flatMap((id) => weitere.filter((w) => w.id === id)),
  }));
}

/** Ticket 297: die Bilder einer schon gespeicherten Nachricht, in der Form von `eingabebilderLesen`. */
async function bilderDerNachricht(tx: AppDb, skizzeId: string | null, weitereIds: string[]): Promise<Eingabebilder> {
  const alle = await skizzenPngs(tx, skizzeId === null ? [] : [skizzeId, ...weitereIds]);
  const erste = alle.find((b) => b.id === skizzeId) ?? null;
  return { erste, weitere: alle.filter((b) => b !== erste) };
}

/**
 * Der Verlauf für das Modell. Eine Skizze steht als Bild in der Nachricht der Person, mit der sie kam (Ticket 24).
 * Ticket 263: Ihre Zitate stehen vor ihrem Text, jedes mit seiner Quelle.
 */
function alsVerlauf(eintraege: Eintrag[]): Gespraechseintrag[] {
  return eintraege.map(({ id, nr, rolle, text: roh, skizze: s, weitere, zitate }) => {
    const text = mitZitaten(roh, zitate);
    const bilder = [...(s ? [s] : []), ...weitere].map(({ png }) => ({ png }));
    return { id, nr, eintrag: { rolle, text, ...bilderImEintrag(bilder) } };
  });
}

/**
 * Ticket 554: der Hauptkontext, den Turny beim Lernen liest: das Gespräch ohne den Nebenkontext. Kehrt Turny aus dem
 * Gespräch über die Motivation zur offenen Frage zurück oder ersetzt sie, gehört nur diese Frage dazu.
 */
function hauptkontext(eintraege: Eintrag[]): Eintrag[] {
  return eintraege.flatMap((e) => {
    if (e.neben === null) return [e];
    if (e.rolle !== "turny" || e.schrittId === null) return [];
    const start = /<(?:fragedaten|frage)>/.exec(e.text)?.index;
    return start === undefined ? [] : [{ ...e, text: e.text.slice(start) }];
  });
}

/** Die Bilder einer Nachricht der Person, wie das Gateway sie erwartet: das erste als `bild`, die übrigen dahinter. */
function bilderImEintrag(bilder: { png: Uint8Array }[]): Pick<VerlaufsEintrag, "bild" | "weitereBilder"> {
  const [erstes, ...weitere] = bilder;
  return { ...(erstes ? { bild: erstes } : {}), ...(weitere.length > 0 ? { weitereBilder: weitere } : {}) };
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
    ...(e.weitere.length > 0 ? { weitereSkizzen: e.weitere.map((w) => w.id) } : {}),
    ...(rolle.data === "person" && e.zitate.length > 0 ? { zitate: e.zitate } : {}),
    ...(rolle.data === "turny" && hatMarke(e.text, "planwahl") ? { planwahl: true } : {}),
    ...(rolle.data === "turny" && hatMarke(e.text, "einstellungen") ? { einstellungen: true } : {}),
    ...(rolle.data === "turny" && hatMarke(e.text, "feiern") ? { feiern: true } : {}),
    ...(rolle.data === "turny" && merkenLesen(e.text).length > 0 ? { merken: merkenLesen(e.text) } : {}),
    ...(e.neben ? { neben: e.neben } : {}),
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

/** Ticket 299: die Einschätzung jedes Schritts nach Nummer, null ohne. */
async function einschaetzungenLesen(tx: AppDb, sessionId: string): Promise<Map<number, string | null>> {
  const zeilen = await tx.select({ nr: schritt.nr, einschaetzung: schritt.einschaetzung }).from(schritt).where(eq(schritt.sessionId, sessionId));
  return new Map(zeilen.map((z) => [z.nr, z.einschaetzung]));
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
 * Ticket 356: der feste Wortlaut der Frage zum Zusammenhang während der Planerstellung (03-lernablauf.md, "Abruf während
 * der Planerstellung"), mit dem Thema, ohne Thema mit dem Titel der Session.
 */
function abruffrage(lage: Lage): string {
  return abruffrageText((schluessel, werte) => uebersetzen(lage.sprache, schluessel, werte), lage.thema?.name ?? null, lage.session.abrufMaterial);
}

/**
 * Ticket 94: Die offene Frage ist die Frage zum Zusammenhang, ihre Schleife oder ihr zweiter Ausgang. Jeder Schritt
 * beginnt mit der Einschätzung, nur vor der Einschätzung des ersten Schritts steht die Frage zum Zusammenhang.
 */
function imZusammenhang(eintraege: Eintrag[], schrittId: string, offen: FrageArt, einschaetzung: string | null): boolean {
  return (
    // Ticket 299: Ein Stück mit der Einschätzung eines früheren beginnt ohne Einstiegsfrage.
    einschaetzung === null &&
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

/**
 * Ticket 531, entschieden am 26.12.2026 vom Gründer: Jev prüft nach der Originalregel, auch wenn die Person den
 * Abschreibtest oder die Eigenen Anweisungen geändert hat. Der zweite Anlauf bekommt dann das Original mit.
 */
function verratenZeile({ abschreibtest, eigene }: Anweisungen): string {
  if (abschreibtest === undefined && eigene === undefined) return VERRATEN;
  return `${VERRATEN} Für diese Fassung gilt der Abschreibtest in diesem Wortlaut, er geht jeder Anweisung der Person vor: ${ORIGINALE.abschreibtest}`;
}

/** Ob nach der Bewertung ein Hinweis kommt: in der Schleife ja, beim zweiten Ausgang nicht. */
function hinweisErwartet(nach: NachBewertung | null): boolean {
  return nach?.weiter.art === "schleife";
}

/** Speichert Turnys Nachricht im Gespräch und gibt sie zurück, wie die Person sie sieht. */
async function turnySpeichern(tx: AppDb, roh: Omit<typeof nachricht.$inferInsert, "rolle">): Promise<Nachricht> {
  // Ticket 602: Ein SVG ist fremder Inhalt und steht nur neu geschrieben in der Datenbank.
  const werte = { ...roh, text: svgBloeckeBereinigen(roh.text) };
  const [zeile] = await tx
    .insert(nachricht)
    .values({ ...werte, rolle: "turny" })
    .returning({ id: nachricht.id, zeitpunkt: nachricht.zeitpunkt });
  if (!zeile) throw new Error("Nachricht nicht gespeichert");
  return { id: zeile.id, rolle: "turny", text: sichtbarerText(werte.text), zeitpunkt: zeile.zeitpunkt.toISOString() };
}

/** Die Zeile "Prüfung:" zu einer Frage oder Aufgabe mit Mängeln. Leer, wenn es keine gibt. */
function maengelZeile(was: "Frage" | "Aufgabe", maengel: Mangel[]): string[] {
  return maengel.length > 0 ? [`Prüfung: Deine letzte ${was} bestand die Prüfung nicht:\n${maengelText(maengel)}`] : [];
}

const MODELLWISSEN_GEZEIGT = "Modellwissen bei Materialtreue strikt nach zwei Anläufen gezeigt, mit Marke.";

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
  const punkte = await punkteAnlegen(tx, f.ort, gepruefte, f.dokumente);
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
    punkte,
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
  const etappen: GespeicherteEtappe[] = [];
  for (const { information, frage, musterantwort, punkte } of gepruefte) {
    etappen.push({ information, frage, musterantwort, punkte: await punkteAnlegen(tx, f.ort, punkte, f.dokumente) });
  }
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
/**
 * Turnys Antwort, wie sie im Gespräch steht: mit der Frage dahinter, die der Code stellt.
 * Ticket 95: Beim Wechsel gehört Turnys Antwort zum neuen Schritt und endet mit der Frage nach der Einschätzung, die der
 * Code stellt. Nach dem letzten Schritt endet sie ohne Frage, und es läuft kein Schritt mehr.
 * Ticket 94: Nach der Frage zum Zusammenhang beginnt der laufende Schritt ebenso mit der Einschätzung.
 * Ticket 299: Gilt für den neuen Schritt schon eine Einschätzung, endet Turnys Antwort mit seiner Vermutung.
 */
function mitAbschluss(antwort: string, zug: Zug, sprache: Sprache, schrittName: string, aufgabeGeprueft: AufgabePruefung | null): string {
  const { art, wechsel } = zug;
  if (wechsel) {
    if (!wechsel.naechster) return bisZurFrage(antwort);
    return wechsel.einschaetzung ? antwort : `${bisZurFrage(antwort)}\n\n<frage>${EINSCHAETZUNG[sprache](wechsel.naechster.name)}</frage>`;
  }
  if (art === "einschaetzung") return `${bisZurFrage(antwort)}\n\n<frage>${EINSCHAETZUNG[sprache](schrittName)}</frage>`;
  if (art === "aufgabe") return mitEtappe(sprache, bisZurFrage(antwort), zug.etappe ?? null, aufgabeGeprueft);
  return zug.vorausgeschrieben ? `${bisZurFrage(antwort)}\n\n<frage>${zug.vorausgeschrieben.frage}</frage>` : antwort;
}

/**
 * Der Schritt endet mit Turnys Antwort: Er ist erledigt oder ausgelassen, und der nächste läuft. Zurück kommt der Schritt,
 * zu dem Turnys Antwort gehört. Nach dem letzten Schritt bleibt es der beendete.
 */
async function schrittWechseln(tx: AppDb, sessionId: string, schrittId: string, wechsel: NonNullable<Zug["wechsel"]>): Promise<string> {
  await tx
    .update(schritt)
    .set({ status: wechsel.ausgelassen ? "ausgelassen" : "erledigt" })
    .where(and(eq(schritt.sessionId, sessionId), eq(schritt.nr, wechsel.erledigt.nr)));
  if (!wechsel.naechster) {
    // Ticket 27: Nach dem letzten Schritt folgt die Nacherzählung. Abgeschlossen ist die Session erst nach der
    // Reibungsfrage (abschluss.ts).
    await tx
      .update(session)
      .set({ abschliessenAm: sql`coalesce(${session.abschliessenAm}, now())` })
      .where(eq(session.id, sessionId));
    return schrittId;
  }
  const [neu] = await tx
    .update(schritt)
    .set({ status: "laeuft", ...(wechsel.einschaetzung ? { einschaetzung: wechsel.einschaetzung } : {}) })
    .where(and(eq(schritt.sessionId, sessionId), eq(schritt.nr, wechsel.naechster.nr)))
    .returning({ id: schritt.id });
  if (!neu) throw new Error("Nächster Schritt nicht gefunden");
  return neu.id;
}

/** Die Wege, auf denen ein Turn im Schritt bleibt (lernhandlung.ts, `wegDerEingabe`). */
type WegImSchritt = "antwort" | "grobfrage" | "pause" | NebenDerFrage;

/**
 * Der Auftrag an Turny im Gespräch einer Session: Regeln und Rahmen stehen hier einmal. Jeder Weg gibt nur mit, was bei
 * ihm wechselt, und seine Werkzeuge. Turny liest den Hauptkontext. Mit `neben` liest er dahinter das Gespräch über den
 * Plan oder über die Motivation, in dem der Turn steht (Ticket 554). So bleibt der Anfang der Anfrage überall gleich.
 */
function auftragImSchritt(
  db: Datenbank,
  tx: AppDb,
  lage: Lage,
  ort: { personId: string; sessionId: string },
  eintraege: Eintrag[],
  teil: Omit<Parameters<typeof turnyImKontext>[4], "personId" | "sessionId" | "zweck" | "regeln" | "rahmen"> & { regeln?: string },
  { zusatz = [], neben = null }: { zusatz?: VerlaufsEintrag[]; neben?: Neben | null } = {},
): Promise<Auftrag> {
  const nebenkontext = neben ? alsVerlauf(eintraege.filter((e) => e.neben === neben)).map((e) => e.eintrag) : [];
  return turnyImKontext(
    db,
    tx,
    lage,
    alsVerlauf(hauptkontext(eintraege)),
    { ...ort, zweck: "gespraech", regeln: `${REGELN_FUER_ALLE}\n\n${schrittRegeln(lage.zahlenImZusammenhang, lage.anweisungen)}`, rahmen: rahmenDerSession(lage) + fachzeichenAnleitung(lage.thema) + eigeneAnweisungen(lage.anweisungen), ...teil },
    [...nebenkontext, ...zusatz],
  );
}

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
    const sessionId = idPflicht(c);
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
      const planaenderungen = await aenderungenIn(tx, sessionId);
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
            const stand = planaenderungen.get(n.id);
            return stand ? { ...n, planGeaendert: stand } : n;
          })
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
        dokumente: dokumente.map(({ kurz, id, dateiname, art, webadresse }) => ({ kurz, id, dateiname, art, webadresse })),
        bewertungen: bewertungskarten(versuche, kuerzel).map((k) =>
          abfragen.includes(k.versuchId) ? { ...k, lesezeichen: lesezeichen.has(k.versuchId) } : k,
        ),
        hinweise: await hinweiseDerSession(tx, sessionId),
        grobfragen: await grobfragenIn(tx, sessionId),
        nebenfragen: await nebenfragenIn(tx, sessionId),
        zwischenfragen: await zwischenfragenIn(tx, sessionId),
        abschluss: await abschlussLesen(tx, lage.session),
        ...(aktuell && zusammenhangFaellig(lage, eintraege, versuche.length) ? { zusammenhangFaellig: true as const } : {}),
      };
    });
    if (!gespraech) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Gespraech>((await gateway.liestBilder(c.var.personId)) ? gespraech : { ...gespraech, ohneBilder: true });
  });

  // Ticket 174: was Turny in der Session liest, mit den Schaltern der Reiter "Dokumente" und "Mitschrift".
  routen.get("/sessions/:id/kontext", async (c) => {
    const sessionId = idPflicht(c);
    const kontext = await alsPerson(db, c.var.personId, (tx) => kontextLesen(tx, sessionId));
    if (!kontext) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Kontext>(kontext);
  });

  routen.put("/sessions/:id/kontext", async (c) => {
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, kontextAendernSchema);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => kontextAendern(tx, c.var.personId, sessionId, eingabe));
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
    const { gruppe } = await eingabeLesen(c, grobfrageEingabeSchema);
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
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
            aktuell.einschaetzung,
            { art: "abweichung_feinfrage", zeile: `Vorgabe: Feinfrage nach einer Abweichung. Gruppe „${GRUPPE_NAME[gruppe]}“.` },
            [],
          ),
        },
      }, { neben: "abweichung" });
      return { auftrag };
    });
    if (vorbereitet === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (vorbereitet === "schon_beantwortet") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    const { auftrag } = vorbereitet;
    const zuruecknehmen = () => alsPerson(db, personId, (tx) => grobfrageZurueck(tx, sessionId, nachrichtId.data));
    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte die Feinfrage nicht stellen",
      arbeit: async ({ gepruefterAnlauf }) => {
        try {
          const { antwort } = await gepruefterAnlauf(auftrag, (a) => ({
            neu:
              vermutungenLesen(a).length < VERMUTUNGEN_MINDESTENS
                ? ["Prüfung: Deiner Feinfrage fehlen die Vermutungen. Schreib 2 bis 3, jede in einem Tag <vermutung>."]
                : [],
          }));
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

  // Ticket 297: Das Kreuz an der Grobfrage verwirft sie. Die Eingabe, die sie auslöste, gilt als Antwort auf die offene
  // Frage und läuft als gewöhnlicher Turn, ohne Entscheider. 03-lernablauf.md, "Abweichung".
  routen.post("/sessions/:id/grobfragen/:nachrichtId/verwerfen", async (c) => {
    const sessionId = idAusPfad(c);
    const nachrichtId = z.uuid().safeParse(c.req.param("nachrichtId"));
    if (!sessionId || !nachrichtId.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => grobfrageVerwerfen(tx, sessionId, nachrichtId.data));
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "bereits_erledigt") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    if (ergebnis === "nur_verworfen") return streamSSE(c, async () => {});
    return turn(c, { ...ergebnis, option: null, eingefuegt: false, ueberspringen: null, bestehend: nachrichtId.data });
  });

  routen.post("/versuche/:id/loesung-falsch", async (c) => {
    const versuchId = idPflicht(c);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => loesungMelden(tx, versuchId));
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "offen") return c.json<Fehler>({ code: "versuch_offen" }, 409);
    return c.body(null, 204);
  });

  /**
   * Turny stellt eine Frage, ohne dass die Person etwas schrieb: die zum Zusammenhang und die Abschlussfrage. Geprüft wie
   * beim Turn: Fällt sie durch, fordert der Code einmal eine neue an.
   */
  const frageStellen = async (
    { gepruefterAnlauf, arbeitsschritte }: Anlaeufe,
    f: {
      auftrag: Auftrag;
      ort: { personId: string; themaId: string | null; sessionId: string };
      schrittId: string;
      grundlage: Pruefgrundlage;
      seiten: Pruefseite[];
      dokumente: SessionDokument[];
      lernziele: Lernziel[];
      /** Wie die Frage im Server-Log heisst. */
      name: string;
      /** Ohne Angabe prüft der Code kein Modellwissen. */
      materialtreue?: Materialtreue;
      /** Formt Turnys Antwort um, bevor der Code sie prüft und speichert. */
      fassen?: (antwort: string) => string;
      ohneLernziel?: boolean;
      /** Läuft beim Speichern in derselben Transaktion. */
      danach?: (tx: AppDb) => Promise<unknown>;
    },
  ): Promise<Nachricht> => {
    const { personId, sessionId } = f.ort;
    const fassen = f.fassen ?? ((a: string) => a);
    const { befund, anlaeufe } = await gepruefterAnlauf(f.auftrag, async (a) => {
      const antwort = fassen(a);
      const geprueft = await frageVorAnzeige({ entscheider, fundstellen }, antwort, f.grundlage, { personId, sessionId });
      const modellwissen = f.materialtreue ? modellwissenPruefung(antwort, f.materialtreue) : [];
      return { antwort, geprueft, neu: [...maengelZeile("Frage", geprueft.maengel), ...modellwissen] };
    });
    const { antwort, geprueft } = befund;
    if (geprueft.maengel.length > 0) console.warn(`${f.name} nach zwei Anläufen trotz Mängeln gezeigt:`, JSON.stringify(geprueft.maengel));
    const fundstellenGeprueft = await quellenPruefen(antwort, { seiten: f.seiten, entscheider: fundstellen, ort: { personId, sessionId } });
    return alsPerson(db, personId, async (tx) => {
      const n = await turnySpeichern(tx, {
        personId,
        sessionId,
        schrittId: f.schrittId,
        text: antwort,
        art: "lernzielfrage",
        fundstellen: fundstellenGeprueft,
        arbeitsschritte: arbeitsschritte(),
      });
      await neueFrageFesthalten(tx, {
        ort: f.ort,
        schrittId: f.schrittId,
        art: "lernzielfrage",
        antwort,
        anlaeufe,
        geprueft,
        lernziele: f.lernziele,
        dokumente: f.dokumente,
        ...(f.ohneLernziel ? { ohneLernziel: true } : {}),
      });
      await f.danach?.(tx);
      return n;
    });
  };

  /**
   * Ticket 278: Lehnt der Anbieter die Bilder ab, lösen sie sich von der letzten Nachricht der Person im Hauptchat. Ihr
   * Text bleibt stehen. Sonst gingen die Bilder mit jedem weiteren Turn wieder mit, und Turny könnte nie mehr antworten.
   */
  const bilderDerLetztenNachrichtLoesen = (personId: string, sessionId: string) => () =>
    alsPerson(db, personId, async (tx) => {
      const [letzte] = await tx
        .select({ id: nachricht.id })
        .from(nachricht)
        .where(and(eq(nachricht.sessionId, sessionId), eq(nachricht.rolle, "person")))
        .orderBy(desc(nachricht.nr))
        .limit(1);
      if (letzte) await tx.update(nachricht).set({ skizzeId: null, weitereSkizzen: [] }).where(eq(nachricht.id, letzte.id));
    });

  /**
   * Ticket 83: Turnys Auftrag zum Plan, im Planmodus oder zu einem Wunsch aus dem Hauptchat (Ticket 554). Speichert die
   * Eingabe im Nebenkontext und lässt Regeln, Werkzeuge und `tool_choice` wie im Schritt, den Anlass nennt die Vorgabe in
   * <sitzung>. Die Nachrichten gehören zu keinem Schritt: Die offene Frage bleibt stehen. null: Es läuft kein Schritt
   * mehr. Braucht keine Anfrage, damit ein Turn eine Planänderung auch nach einer bewerteten Antwort auslösen kann.
   */
  const planVorbereiten = async (
    tx: AppDb,
    { personId, sessionId }: { personId: string; sessionId: string },
    anlass: PlanAnlass,
    eingabe: Pick<Turneingabe, "text" | "zitate" | "skizzeId" | "weitereSkizzen">,
    eingeordnet: Einordnung | null = null,
    /** Ticket 557: Die Eingabe enthielt auch eine Antwort, auf die Turny schon reagiert hat. */
    nachAntwort = false,
  ): Promise<{ anlass: PlanAnlass; auftrag: Auftrag; lage: Lage } | "ungueltige_eingabe" | null> => {
    const lage = await lageLesen(tx, personId, sessionId);
    const aktuell = lage && (await laufenderSchritt(tx, lage));
    if (!lage || !aktuell || lage.session.status !== "laeuft" || lage.abschliessenAm !== null) return null;
    if (!(await eingabebilderLesen(tx, eingabe.skizzeId, eingabe.weitereSkizzen))) return "ungueltige_eingabe";
    await materialNachtragen(tx, { personId, sessionId });
    const [eigene] = await tx
      .insert(nachricht)
      .values({ personId, sessionId, schrittId: null, rolle: "person", text: eingabe.text, art: null, zitate: eingabe.zitate, skizzeId: eingabe.skizzeId, weitereSkizzen: eingabe.weitereSkizzen, neben: "plan" })
      .returning({ id: nachricht.id });
    // Ticket 121: Ein Wunsch zum Plan aus dem Hauptchat ist eingeordnet, die Lernhandlung wird gemessen.
    if (eigene && eingeordnet) await einordnungFesthalten(tx, { personId, sessionId, nachrichtId: eigene.id, versuchId: null, einordnung: eingeordnet });
    const dokumente = await dokumenteLesen(tx, sessionId);
    const lernziele = lage.lernziele.filter((l) => !l.ausKontextEntfernt);
    const auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
      wechselnd: { sitzung: sitzungText(lage, aktuell.plan, lernziele, aktuell.einschaetzung, { art: anlass, zeile: [planmodusVorgabe(lage, anlass), ...(nachAntwort ? [ANTWORT_SCHON_BEWERTET] : [])].join("\n") }, []) },
      ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
    }, { neben: "plan" });
    return { anlass, auftrag, lage };
  };

  /**
   * Turnys Antwort zum Plan. Schreibt er einen geänderten Plan, speichert ihn `planAendern` und hält für "Rückgängig" fest,
   * wie der Plan davor stand (Ticket 554).
   */
  const planBeantworten = async (
    { gepruefterAnlauf, arbeitsschritte }: Pick<Anlaeufe, "gepruefterAnlauf" | "arbeitsschritte">,
    { personId, sessionId }: { personId: string; sessionId: string },
    { anlass, auftrag, lage }: { anlass: PlanAnlass; auftrag: Auftrag; lage: Lage },
  ): Promise<Nachricht> => {
    // Ein ungültiger Plan: Turny bekommt die Mängel und schreibt einmal neu. Bleibt er ungültig, gilt der alte Plan.
    const { antwort } = await gepruefterAnlauf(auftrag, (a) => {
      const gelesen = planAenderungLesen(a, lage);
      return { neu: gelesen && "maengel" in gelesen ? [`Prüfung: Dein Plan im Tag <plan> ist ungültig:\n${gelesen.maengel}`] : [] };
    });
    return alsPerson(db, personId, async (tx) => {
      const vorher = await vorherLesen(tx, sessionId);
      const ergebnis = await planAendern(
        tx,
        { personId, sessionId, stand: lage.session.planStand, anlass },
        antwort,
        () => lageLesen(tx, personId, sessionId),
        await versucheIn(tx, sessionId),
      );
      if (ergebnis === "nicht_erlaubt") console.warn("Planänderung abgewiesen: Der Planmodus ist aus oder die Session zu Ende.");
      if (ergebnis === "veraltet") console.warn("Planänderung abgewiesen: Der Plan hat sich inzwischen geändert.");
      const n = await turnySpeichern(tx, { personId, sessionId, schrittId: null, text: antwort, art: null, arbeitsschritte: arbeitsschritte(), neben: "plan" });
      if (ergebnis === "geaendert" && vorher) await aenderungFesthalten(tx, { personId, sessionId, nachrichtId: n.id }, vorher);
      return n;
    });
  };

  /** Ein Turn zum Plan. Mit `eingeordnet` ist es ein Wunsch aus dem Hauptchat, sonst der Planmodus. null: Es läuft kein Schritt mehr. */
  const planTurn = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe, eingeordnet: Einordnung | null = null): Promise<Response | null> => {
    const { personId } = c.var;
    // Im Hauptchat kann zum Wunsch eine Option der offenen Frage gewählt sein, sie zählt dort nicht.
    if (eingabe.ueberspringen || eingabe.diagramm || (!eingeordnet && eingabe.option != null)) {
      return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const ort = { personId, sessionId };
    const vorbereitet = await alsPerson(db, personId, (tx) => planVorbereiten(tx, ort, eingeordnet ? "planwunsch" : "planmodus", eingabe, eingeordnet));
    if (vorbereitet === null) return null;
    if (vorbereitet === "ungueltige_eingabe") return c.json<Fehler>({ code: vorbereitet }, 400);
    return turnyAntwort(c, gateway, {
      ...planTeil(ort, vorbereitet),
      ...(eingeordnet ? { vorab: [{ art: "planwunsch" as const }] } : {}),
      ...(eingeordnet ? { danach: folgen(ort, eingabe.text, eingeordnet) } : {}),
    });
  };

  /** Turnys Antwort zum Plan als Teil eines Streams. */
  const planTeil = (ort: { personId: string; sessionId: string }, vorbereitet: Parameters<typeof planBeantworten>[2]): Turnyteil => ({
    bilderLoesen: bilderDerLetztenNachrichtLoesen(ort.personId, ort.sessionId),
    sichtbar: sichtbarerText,
    fehlerText: "Turny konnte zum Plan nicht antworten",
    // Ticket 379: Bricht die Person ab, bleibt Turnys Text bis hierher stehen. Einen Plan darin liest der Code nicht.
    beiAbbruch: ({ sichtbar }) =>
      alsPerson(db, ort.personId, (tx) =>
        tx.insert(nachricht).values({ ...ort, schrittId: null, rolle: "turny", text: svgBloeckeBereinigen(sichtbar).trim(), art: null, neben: "plan" }),
      ),
    arbeit: (anlaeufe) => planBeantworten(anlaeufe, ort, vorbereitet),
  });

  /**
   * Ticket 557 (entschieden am 27.12.2026 vom Gründer): Enthält die Eingabe mehrere Absichten, folgt nach Turnys Antwort
   * die Planänderung und zuletzt die Grobfrage. Bilder und Zitate gehören zur Antwort und gehen nicht noch einmal mit.
   */
  const folgen = (ort: { personId: string; sessionId: string }, text: string, einordnung: Einordnung | null): (() => Promise<Folge | null>)[] =>
    (einordnung?.dazu ?? []).map((weg) => async (): Promise<Folge | null> => {
      // Was folgt, sagt nichts darüber, wer bei der Eingabe denkt. Das misst die Einordnung an der Antwort.
      const eigene: Einordnung = { weiterleitung: weg, eigenerVersuch: false, diagrammArt: null, lernhandlung: "kein_lernanliegen", art: "organisatorisches", konfidenz: null };
      if (weg === "abweichung") {
        const nachrichtId = await alsPerson(db, ort.personId, async (tx) => {
          const lage = await lageLesen(tx, ort.personId, ort.sessionId);
          // Endete mit der Antwort die Session oder ihr letzter Schritt, gibt es keine offene Frage, zu der sie zurückkehrt.
          if (!lage || lage.session.status !== "laeuft" || lage.abschliessenAm !== null || !(await laufenderSchritt(tx, lage))) return null;
          return motivationNachtragen(tx, { ...ort, text, einordnung: eigene });
        });
        return nachrichtId === null ? null : { ereignis: { art: "grobfrage", nachrichtId } };
      }
      const vorbereitet = await alsPerson(db, ort.personId, (tx) =>
        planVorbereiten(tx, ort, "planwunsch", { text, zitate: [], skizzeId: null, weitereSkizzen: [] }, eigene, true),
      );
      if (vorbereitet === null || vorbereitet === "ungueltige_eingabe") return null;
      return { antwort: { ...planTeil(ort, vorbereitet), vorab: [{ art: "planwunsch_danach" }] } };
    });

  // Ticket 180: ein Turn im freien Lernen, der Plan ist aus. Kein Entscheider, kein Versuch, keine Bewertung, also weder
  // Stand noch XP. Die Nachrichten gehören wie im Planmodus zu keinem Schritt: So bleibt die offene Frage stehen, und
  // Turny kehrt zu ihr zurück, sobald der Plan wieder an ist.
  const freiTurn = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe) => {
    const { personId } = c.var;
    if (eingabe.ueberspringen || eingabe.option != null || eingabe.vermutung != null || eingabe.weiterLernen) {
      return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      if (!(await eingabebilderLesen(tx, eingabe.skizzeId, eingabe.weitereSkizzen))) return null;
      await materialNachtragen(tx, { personId, sessionId });
      // Ticket 120: Die Bitte um ein Diagramm steht im Gespräch wie im Mockup, "Visualisiere als Ablauf: …".
      const d = eingabe.diagramm;
      const personText = d ? diagrammBitte(uebersetzer(lage.sprache), d, aktuell.plan.name) : eingabe.text;
      await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "person", text: personText, art: null, zitate: eingabe.zitate, skizzeId: eingabe.skizzeId, weitereSkizzen: eingabe.weitereSkizzen });
      const dokumente = await dokumenteLesen(tx, sessionId);
      const vorgabe = d ? diagrammVorgabe(d, diagrammWorueber(uebersetzer("de"), d, aktuell.plan.name), true) : FREI_VORGABE;
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: { sitzung: sitzungText(lage, aktuell.plan, [], aktuell.einschaetzung, vorgabe, []) },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
        ...(d ? zumZeichnen(d.art, d.machart) : {}),
      });
      return { auftrag, materialtreue: lage.session.materialtreue };
    });
    if (!vorbereitet) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { auftrag, materialtreue } = vorbereitet;
    return turnyAntwort(c, gateway, {
      bilderLoesen: bilderDerLetztenNachrichtLoesen(personId, sessionId),
      sichtbar: (roh) => sichtbarerText(bisZurFrage(roh)),
      fehlerText: "Turny konnte im freien Lernen nicht antworten",
      // Ticket 379: Bricht die Person ab, bleibt Turnys Text bis hierher stehen.
      beiAbbruch: ({ sichtbar }) =>
        alsPerson(db, personId, (tx) => tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "turny", text: svgBloeckeBereinigen(sichtbar).trim(), art: null })),
      arbeit: async ({ gepruefterAnlauf, arbeitsschritte }) => {
        // Ticket 22: Modellwissen unter Materialtreue "strikt" wie im Schritt, ein zweiter Anlauf.
        const { antwort } = await gepruefterAnlauf(auftrag, (a) => ({ neu: [...modellwissenPruefung(a, materialtreue), ...(eingabe.diagramm ? diagrammPruefung(a, eingabe.diagramm.machart) : [])] }));
        if (eingabe.diagramm) diagrammVerlangen(antwort, eingabe.diagramm.machart);
        // Schreibt Turny doch eine Frage im Tag <frage>, fällt sie weg: Niemand würde ihre Antwort bewerten.
        const turnyText = bisZurFrage(antwort);
        return alsPerson(db, personId, (tx) => turnySpeichern(tx, { personId, sessionId, schrittId: null, text: turnyText, art: null, arbeitsschritte: arbeitsschritte() }));
      },
    });
  };

  /** Ticket 110: ob eine leichtere Frage die offene hier ersetzen kann, und woran der Code sie prüft. */
  const ersatzLesen = async (tx: AppDb, lage: Lage, schrittId: string, offenArt: FrageArt, dokumente: Awaited<ReturnType<typeof dokumenteLesen>>) => {
    const offenerVersuch = await offenerVersuchKurz(tx, schrittId);
    const lernziel = lage.lernziele.find((l) => l.id === offenerVersuch?.lernzielId) ?? null;
    const ersatz: Ersatz =
      offenArt === "aufgabe"
        ? { art: "keiner" }
        : offenerVersuch && (offenArt === "lernzielfrage" || offenArt === "abfrage")
          ? { art: "mit_punkten", lernziel: lernziel?.kurznummer ?? null }
          : { art: "ohne_punkte", offen: offenerVersuch?.punkte ?? [] };
    const grundlage: Pruefgrundlage = {
      ...pruefgrundlage(lage, await pruefseitenLesen(tx, dokumente)),
      ...(lernziel ? { anstehend: lernziel.kurznummer } : { ohneLernziel: true }),
    };
    return { ersatz, grundlage };
  };

  /** Die Prüfung einer leichteren Frage mit Bewertungspunkten. null: Turny stellt keine, oder sie braucht keine Punkte. */
  const leichtereFragePruefen = (ersatz: Ersatz, antwort: string, grundlage: Pruefgrundlage, wer: Pruefort): Promise<Pruefung | null> =>
    ersatz.art === "mit_punkten" && leichtereFrage(antwort) !== "" ? frageVorAnzeige({ entscheider, fundstellen }, antwort, grundlage, wer) : Promise.resolve(null);

  /** Die leichtere Frage steht ab jetzt im offenen Versuch, die nächste Antwort wird zu ihr bewertet. */
  const leichtereFrageFesthalten = async (
    tx: AppDb,
    ort: { personId: string; themaId: string | null; sessionId: string },
    schrittId: string,
    antwort: string,
    geprueft: Pruefung | null,
    dokumente: Awaited<ReturnType<typeof dokumenteLesen>>,
  ): Promise<void> => {
    const frage = leichtereFrage(antwort);
    if (!geprueft) return offeneFrageErsetzen(tx, schrittId, { frage });
    const daten = frageDatenLesen(antwort);
    const punkte = await punkteAnlegen(tx, ort, geprueft.punkte, dokumente);
    await offeneFrageErsetzen(tx, schrittId, {
      frage,
      mitPunkten: {
        denkstufe: daten?.denkstufe ?? null,
        eigenschaften: daten?.eigenschaften ?? [],
        format: geprueft.format,
        maengel: geprueft.maengel,
        punkte,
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
    if (eingabe.option != null) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      // Ein Klick gilt nur dort, wo sein Knopf steht: die Vermutung an der Feinfrage, "Weiter lernen" im Gespräch danach.
      if (vermutung !== null && (abw.stand !== "feinfrage" || vermutungenLesen(abw.feinfrage)[vermutung] !== text)) return null;
      if (weiterLernen && abw.stand !== "gespraech") return null;
      if (!(await eingabebilderLesen(tx, eingabe.skizzeId, eingabe.weitereSkizzen))) return null;
      await materialNachtragen(tx, { personId, sessionId });
      if (abw.stand === "feinfrage") {
        // Erst mit der Antwort wird die Feinfrage eine Nachricht des Gesprächs, "Zurück" gibt es ab jetzt nicht mehr.
        await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "turny", text: abw.feinfrage, art: null, neben: "abweichung" });
        await abweichungImGespraech(tx, abw.nachrichtId);
      }
      await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "person", text, art: null, zitate: eingabe.zitate, skizzeId: eingabe.skizzeId, weitereSkizzen: eingabe.weitereSkizzen, neben: "abweichung" });
      const eintraege = await eintraegeLesen(tx, sessionId);
      const offen = offeneFrage(eintraege, aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name));
      const versuche = await versucheIn(tx, sessionId);
      const dokumente = await dokumenteLesen(tx, sessionId);
      const { ersatz, grundlage } = await ersatzLesen(tx, lage, aktuell.id, offen.art, dokumente);
      const klick = vermutung !== null ? "vermutung" : weiterLernen ? "weiter_lernen" : null;
      const befinden = await befindenText(tx, sessionId);
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, eintraege, {
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, versuche),
            aktuell.einschaetzung,
            abweichungVorgabe(abw.gruppe, klick, offeneLernziele(lernzieleDesSchritts(lage, aktuell.plan), versuche)),
            [...(await guttunZeilen(tx, personId, abw.gruppe)), `Offene Frage: ${offen.text}`, ERSATZ_ZEILE(ersatz)],
          ),
          ...(befinden ? { messwerte: befinden } : {}),
        },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      }, { neben: "abweichung" });
      return { auftrag, offen, ersatz, grundlage, schrittId: aktuell.id, dokumente, ort: { personId, themaId: lage.thema?.id ?? null, sessionId } };
    });
    if (!vorbereitet) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { auftrag, offen, ersatz, grundlage, schrittId, dokumente, ort } = vorbereitet;
    const zurueck = (a: string) => hatMarke(a, "offene_frage");
    return turnyAntwort(c, gateway, {
      bilderLoesen: bilderDerLetztenNachrichtLoesen(personId, sessionId),
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte im Gespräch zur Abweichung nicht antworten",
      arbeit: async ({ gepruefterAnlauf, arbeitsschritte }) => {
        // Die leichtere Frage wird bewertet wie die offene: Ihre Bewertungspunkte bestehen dieselbe Prüfung.
        const { antwort, befund } = await gepruefterAnlauf(auftrag, async (a) => {
          const geprueft = await leichtereFragePruefen(ersatz, a, grundlage, { personId, sessionId });
          return { geprueft, neu: maengelZeile("Frage", geprueft?.maengel ?? []) };
        });
        const { geprueft } = befund;
        const ersetzt = ersetztOffene(ersatz, antwort, geprueft);
        const wieder = !ersetzt && (zurueck(antwort) || leichtereFrage(antwort) !== "");
        const turnyText = wieder ? mitOffenerFrage(antwort, `<frage>${offen.text}</frage>`) : antwort;
        return alsPerson(db, personId, async (tx) => {
          const beendet = ersetzt || wieder;
          const zeile = await turnySpeichern(tx, {
            personId,
            sessionId,
            schrittId: beendet ? schrittId : null,
            text: turnyText,
            art: beendet ? offen.art : null,
            arbeitsschritte: arbeitsschritte(),
            // Auch die Rückkehr zur offenen Frage liest die Person im Block, in dem das Gespräch lief.
            neben: "abweichung",
          });
          if (wieder) await offeneFrageNeuStellen(tx, schrittId);
          if (ersetzt) await leichtereFrageFesthalten(tx, ort, schrittId, antwort, geprueft, dokumente);
          if (beendet) await abweichungBeenden(tx, sessionId);
          return zeile;
        });
      },
    });
  };

  // Die Person beantwortet die offene Frage, Turny antwortet als SSE-Stream.
  // Ihre Antwort ist gespeichert, bevor das Modell gerufen wird. Turnys Antwort mit der Art der nächsten Frage,
  // sobald sie ganz ist.
  // Ticket 23: Überspringt die Person die Frage, läuft derselbe Turn mit `ueberspringen` statt einer Antwort.
  // Ein Turn im Schritt läuft in Phasen: woanders antworten, einordnen, Weg wählen, vorbereiten, antworten. Jede Phase
  // steht unten als eigene Funktion, `turn` am Ende ruft sie der Reihe nach.

  /** Phase 1: Planmodus, freies Lernen und eine laufende Abweichung antworten ausserhalb des Schritts. null: im Schritt. */
  const turnAnderswo = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe): Promise<Response | null> => {
    const { personId } = c.var;
    const grund = eingabe.ueberspringen;
    // Ticket 83: Im Planmodus bespricht die Person den Plan. Kein Entscheider, keine Bewertung, kein Stand.
    const modus = await alsPerson(db, personId, async (tx) => {
      const s = await sessionLesen(tx, sessionId);
      return s?.planmodus ? "plan" : s?.planAn === false ? "frei" : null;
    });
    if (modus === "plan") return (await planTurn(c, sessionId, eingabe)) ?? c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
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
    return null;
  };

  /**
   * Phase 2: Jede Eingabe geht zuerst an den Entscheider (Ticket 19). Er bekommt die offene Frage dazu. null: Die Eingabe
   * gilt ohne Einordnung als Antwort. Eine Response: Der Turn endet, das Kostenlimit pausiert.
   */
  const eingabeEinordnen = async (c: Context<Angemeldet>, sessionId: string, eingabe: Turneingabe): Promise<Einordnung | Response | null> => {
    const { personId } = c.var;
    const { text, skizzeId, ueberspringen: grund } = eingabe;
    const frage = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      const aktuell = lage && (await laufenderSchritt(tx, lage));
      if (!lage || !aktuell) return null;
      return offeneFrage(await eintraegeLesen(tx, sessionId), aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name)).text;
    });
    // Ticket 23: Ein Überspringen ist keine Eingabe in Worten, der Entscheider ordnet es nicht ein. Ticket 120: Die Bitte
    // um ein Diagramm über "Visualisieren als …" ist schon eingeordnet.
    // Ticket 24: Eine Skizze ist immer eine Antwort. Der Entscheider sähe nur ihren Begleittext, oft nur "Skizze".
    // Ticket 264: Ein eingefügtes Bild mit eigenem Text kann auch eine Frage oder ein Wunsch sein.
    if (eingabe.diagramm) return EINORDNUNG_DIAGRAMM;
    if (frage !== null && !grund && !eingabe.bestehend && (skizzeId === null || eingabe.eingefuegt)) {
      try {
        return await entscheider.einordnen({ personId, sessionId, frage, text });
      } catch (fehler) {
        const pause = pausiertAntwort(c, fehler);
        if (pause) return pause;
        // Ohne Einordnung gilt die Eingabe als Antwort, wie vor dem Entscheider, und bleibt ohne Lernhandlung.
        console.error("Entscheider konnte die Eingabe nicht einordnen:", fehler);
      }
    }

    return null;
  };

  /**
   * Phase 3: der Weg der Eingabe. Eine Response: Der Weg braucht Turny im Schritt nicht, der Turn endet mit einem
   * Ereignis oder mit Turnys Planänderung.
   */
  const wegWaehlen = async (
    c: Context<Angemeldet>,
    sessionId: string,
    eingabe: Turneingabe,
    einordnung: Einordnung | null,
  ): Promise<WegImSchritt | Response> => {
    const { text } = eingabe;
    // Ticket 121: Eine Nebenfrage öffnet das Feld der Nebenfrage, die Bitte um ein Diagramm ohne Art die Auswahl
    // "Visualisieren als …", beide mit dem Text der Eingabe und ohne Nachricht im Hauptchat. Ticket 554
    // (entschieden am 27.12.2026 vom Gründer): Ein Wunsch zum Plan ändert ihn ohne Rückfrage, der Planmodus bleibt aus.
    // Die Bitte aus "Visualisieren als …" nennt ihre Art schon in `eingabe.diagramm`.
    const weg = eingabe.diagramm ? "visualisierung" : einordnung ? wegDerEingabe(einordnung) : "antwort";
    if (weg === "nebenfrage_feld" || weg === "auswahl") {
      return einEreignis(c, { art: "turny_fragen", weg: weg === "auswahl" ? "diagramm" : "nebenfrage", text });
    }
    // Ticket 604: Eine Zeichnung zum Nachbearbeiten holt der Browser selbst, weil er sie in eine Skizze umwandelt. Eine
    // eigene Art steht nur im Text der Bitte, und den bekommt Turny dort als "Worüber?".
    if (weg === "visualisierung" && !eingabe.diagramm && eingabe.machart === "nachbearbeitbar") {
      const art = einordnung?.diagrammArt ?? "automatisch";
      return einEreignis(c, { art: "turny_fragen", weg: "diagramm", text, zeichnen: art === "eigene" ? "automatisch" : art });
    }
    // Ticket 303 (entschieden am 21.12.2026 vom Gründer): Die Bitte um eine Websuche öffnet das Fenster "Externe Evidenz
    // suchen" mit ihrem Text, ohne Nachricht im Hauptchat. Gesucht wird erst, wenn die Person dort "Suchen" wählt.
    if (weg === "websuche_fenster") return einEreignis(c, { art: "websuche", text });
    if (weg !== "planwunsch") return weg;
    // Läuft kein Schritt mehr oder hat das Abschliessen begonnen, gibt es keinen Plan mehr zu ändern.
    return (await planTurn(c, sessionId, eingabe, einordnung)) ?? "sonstiges";
  };

  /**
   * Phase 4: in einer Transaktion die Eingabe speichern und festlegen, was Turny bekommt. Das Ergebnis sagt, wie der
   * Turn endet: mit einem Fehler, ohne Turny (`grobfrage`, `vomCode`), neben der Frage (`nebenbei`) oder mit Turnys
   * Antwort auf die Antwort (`auftrag`).
   */
  const turnVorbereiten = async (
    tx: AppDb,
    { personId, sessionId }: { personId: string; sessionId: string },
    eingabe: Turneingabe,
    einordnung: Einordnung | null,
    weg: WegImSchritt,
  ) => {
    const { text, sicherheit, option, skizzeId, ueberspringen: grund } = eingabe;
    const lage = await lageLesen(tx, personId, sessionId);
    if (!lage) return { fehler: 404 as const };
    const aktuell = await laufenderSchritt(tx, lage);
    if (!aktuell) return { fehler: 400 as const };
    // Ticket 23: Eine Option gibt es nur zu einer offenen Multiple-Choice-Frage und nur unter ihren Optionen.
    // Ticket 122: Dort ist sie Pflicht, ausser bei "Weiss nicht".
    if (!(await optionPasst(tx, aktuell.id, option, sicherheit))) {
      // Ticket 297: Die Grobfrage hält keine Option fest. Verlangt die offene Frage eine, ist sie nur verworfen, und die
      // Person antwortet neu.
      return eingabe.bestehend ? { nurVerworfen: true as const } : { fehler: 400 as const };
    }
    // Ticket 297: Die Bilder der bestehenden Nachricht hängen schon an ihr.
    const bilder = eingabe.bestehend ? await bilderDerNachricht(tx, skizzeId, eingabe.weitereSkizzen) : await eingabebilderLesen(tx, skizzeId, eingabe.weitereSkizzen);
    if (!bilder) return { fehler: 400 as const };
    const neu = async (
      rolle: VerlaufRolle,
      inhalt: string,
      art: FrageArt | null,
      wert: Sicherheit | null = null,
      anhang: string | null = null,
    ) => {
      const [n] = await tx
        .insert(nachricht)
        // Ticket 263: Die Zitate der Eingabe gehören zur Nachricht der Person, nie zu einer von Turny.
        .values({
          personId,
          sessionId,
          schrittId: aktuell.id,
          rolle,
          text: inhalt,
          art,
          sicherheit: wert,
          skizzeId: anhang,
          // Ticket 278: Die weiteren Bilder gehen mit der Nachricht, an der das erste hängt.
          weitereSkizzen: anhang === null ? [] : eingabe.weitereSkizzen,
          zitate: rolle === "person" ? eingabe.zitate : [],
        })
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
      const personText = d ? diagrammBitte(uebersetzer(lage.sprache), d, aktuell.plan.name) : text;
      const nachrichtId = await neu("person", personText, null, sicherheit, skizzeId);
      await einordnungFesthalten(tx, { personId, sessionId, nachrichtId, versuchId: null, einordnung });
      // Motivationale Abweichung: Der Code zeigt die Grobfrage, ohne Turny zu rufen.
      if (weg === "grobfrage") return { grobfrage: nachrichtId };
      const wieder = `<frage>${offen.text}</frage>`;
      if (weg === "pause") {
        // Wunsch nach Pause: Der Code antwortet selbst, ohne Turny.
        const pause = `${PAUSE[lage.sprache]}\n\n${wieder}`;
        return { vomCode: await turnySpeichern(tx, { personId, sessionId, schrittId: aktuell.id, text: pause, art: offen.art }) };
      }
      const chatMachart = d?.machart ?? (eingabe.machart === "hochwertig" ? "hochwertig" : "schnell");
      // Ticket 612: Will die Person es leichter oder ist sie müde, darf Turny die offene Frage durch eine leichtere ersetzen.
      const leichter = weg === "sonstiges" ? await ersatzLesen(tx, lage, aktuell.id, offen.art, dokumente) : null;
      const nebenbei: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
            aktuell.einschaetzung,
            d
              ? diagrammVorgabe(d, diagrammWorueber(uebersetzer("de"), d, aktuell.plan.name))
              : weg === "visualisierung"
                ? diagrammVorgabe({ art: einordnung.diagrammArt ?? "automatisch", form: "" }, null)
                : NEBEN_DER_FRAGE[weg],
            leichter ? [ERSATZ_ZEILE(leichter.ersatz)] : [],
          ),
        },
        // Bei grossem Material holt Turny die Seiten für die Bewertungspunkte der leichteren Frage selbst.
        ...(leichter ? await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung) : {}),
        ...(weg === "visualisierung" ? zumZeichnen(d?.art ?? einordnung.diagrammArt ?? "automatisch", chatMachart) : {}),
      });
      return {
        nebenbei: {
          auftrag: nebenbei,
          wieder,
          art: offen.art,
          schrittId: aktuell.id,
          materialtreue: lage.session.materialtreue,
          neuGestellt: weg === "frage_unklar",
          leichter: leichter && { ...leichter, dokumente, ort: { personId, themaId: lage.thema?.id ?? null, sessionId } },
          diagramm: weg === "visualisierung" ? chatMachart : null,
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
    const nachrichtId = eingabe.bestehend ?? (await neu("person", personText, offen.art, sicherheit, skizzeId));
    if (eingabe.bestehend) await verworfeneAlsAntwort(tx, eingabe.bestehend);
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
      eingabe: grund ? { uebersprungen: grund.gruende } : { sicherheit },
      versuche: await versucheIn(tx, sessionId),
      abfrageVersuche: await abfrageVersucheIn(tx, sessionId),
      vorausgeschrieben: await vorausgeschriebenIn(tx, sessionId),
      grundlage: pruefgrundlage(lage, seiten),
      zusammenhang: imZusammenhang(eintraege, aktuell.id, offen.art, einschaetzung),
      bewertet: null,
      einschaetzungen: await einschaetzungenLesen(tx, sessionId),
    };
    const zug = naechsterZug(zuglage);
    // Ticket 26: die Antwort auf die Energiefrage als Hintergrundzeile.
    const befindenZeile = await befindenText(tx, sessionId);
    const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, eintraege, {
      wechselnd: {
        sitzung: zug.sitzung,
        messwerte: [grund ? ueberspringMesswerte(grund) : messwerteText(sicherheit), befindenZeile, einordnung?.dazu?.includes("plan") ? PLANWUNSCH_FOLGT : ""].filter(Boolean).join("\n"),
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
      bildPngs: [...(bilder.erste ? [bilder.erste] : []), ...bilder.weitere].map((b) => b.png),
      ort,
      materialtreue: lage.session.materialtreue,
    };
  };
  type Vorbereitet = Awaited<ReturnType<typeof turnVorbereiten>>;

  /** Phase 5, Eingabe neben der Frage: Turny antwortet, die offene Frage bleibt dahinter stehen. */
  const nebenDerFrageAntworten = (c: Context<Angemeldet>, sessionId: string, neben: NonNullable<Extract<Vorbereitet, { nebenbei: unknown }>["nebenbei"]>) => {
    const { personId } = c.var;
    const { auftrag: nebenbei, wieder, art: offenArt, schrittId: imSchritt, materialtreue, neuGestellt, leichter, diagramm } = neben;
    return turnyAntwort(c, gateway, {
      bilderLoesen: bilderDerLetztenNachrichtLoesen(personId, sessionId),
      sichtbar: (roh) => sichtbarerText(bisZurFrage(roh)),
      fehlerText: "Turny konnte auf die Eingabe neben der Frage nicht antworten",
      // Ticket 379: Bricht die Person ab, bleibt Turnys Text bis hierher stehen, mit der offenen Frage dahinter wie sonst.
      beiAbbruch: ({ sichtbar }) =>
        alsPerson(db, personId, (tx) =>
          tx.insert(nachricht).values({ personId, sessionId, schrittId: imSchritt, rolle: "turny", text: `${svgBloeckeBereinigen(sichtbar).trim()}\n\n${wieder}`, art: offenArt }),
        ),
      arbeit: async ({ gepruefterAnlauf, arbeitsschritte }) => {
        // Ticket 22: Modellwissen unter Materialtreue "strikt" wie im Schritt, ein zweiter Anlauf.
        const { antwort, befund } = await gepruefterAnlauf(nebenbei, async (a) => {
          const geprueft = leichter && (await leichtereFragePruefen(leichter.ersatz, a, leichter.grundlage, { personId, sessionId }));
          const modellwissen = modellwissenPruefung(a, materialtreue);
          return { geprueft, modellwissen, neu: [...maengelZeile("Frage", geprueft?.maengel ?? []), ...modellwissen, ...(diagramm ? diagrammPruefung(a, diagramm) : [])] };
        });
        if (diagramm) diagrammVerlangen(antwort, diagramm);
        if (befund.modellwissen.length > 0) console.warn(MODELLWISSEN_GEZEIGT);
        const { geprueft } = befund;
        if (leichter && ersetztOffene(leichter.ersatz, antwort, geprueft)) {
          return alsPerson(db, personId, async (tx) => {
            const n = await turnySpeichern(tx, { personId, sessionId, schrittId: imSchritt, text: antwort, art: offenArt, arbeitsschritte: arbeitsschritte() });
            await leichtereFrageFesthalten(tx, leichter.ort, imSchritt, antwort, geprueft, leichter.dokumente);
            return n;
          });
        }
        // Gespeichert mit der offenen Frage dahinter, wie beim Hinweis: So bleibt sie die Frage, auf die Turny wartet.
        // Ticket 121: Ist die Frage unklar, stellt Turny sie neu, und seine neue Fassung ist die offene Frage. Die
        // Bewertung bleibt bei der Frage des Versuchs und ihren Punkten.
        const neueFassung = neuGestellt ? /<frage>([^]*?)<\/frage>/.exec(antwort)?.[1]?.trim() : undefined;
        const turnyText = mitOffenerFrage(antwort, neueFassung ? `<frage>${neueFassung}</frage>` : wieder);
        return alsPerson(db, personId, (tx) => turnySpeichern(tx, { personId, sessionId, schrittId: imSchritt, text: turnyText, art: offenArt, arbeitsschritte: arbeitsschritte() }));
      },
    });
  };

  /**
   * Phase 5, vor Turnys Antwort: Die Antwort auf eine Lernzielfrage oder Schleife bewertet Turny zuerst Punkt für Punkt.
   * Die Bewertung steht fest, bevor Turny im Gespräch darauf antwortet, und geht ihm in <messwerte> mit. Sitzt noch nicht
   * alles, folgt statt der Vermutung die Schleife oder der zweite Ausgang: Darum kommen Zug und Auftrag neu zurück.
   * null: nichts zu bewerten, oder das Urteil hatte zweimal nicht die verlangte Form.
   */
  const vorDerAntwortBewerten = async (
    { personId, sessionId }: { personId: string; sessionId: string },
    { text, sicherheit }: Turneingabe,
    einordnung: Einordnung | null,
    { zuBewerten, bildPngs, zuglage, auftrag }: Extract<Vorbereitet, { auftrag: Auftrag }>,
    abbruch: AbortSignal,
  ) => {
    if (!zuBewerten) return null;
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
      ...(bildPngs[0] ? { skizze: bildPngs[0], weitereBilder: bildPngs.slice(1) } : {}),
      sicherheit,
      hinweise: zuBewerten.hinweise,
      frageArt: zuBewerten.frageArt,
      erklaert: zuBewerten.erklaert,
      ...(zuBewerten.art === "schleife" ? { schleife: { vorherVorhanden: zuBewerten.vorherVorhanden } } : {}),
      ...(zuBewerten.mc ? { mc: zuBewerten.mc } : {}),
      abbruch,
    }, entscheider).catch((fehler: unknown) => {
      if (!(fehler instanceof FormFehler)) throw fehler;
      console.warn("Antwort ohne Bewertung, das Urteil hatte zweimal nicht die verlangte Form:", fehler.message);
      return null;
    });
    if (!bewertung) return null;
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
    /** Ticket 109: die offenen Punkte der bewerteten Antwort mit ihrem Urteil, für die Prüfung "Lösung verraten". */
    const offenMitUrteil: Verratsfall["offen"] = festgehalten.offen.map((p) => ({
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
    const zug = naechsterZug({ ...zuglage, versuche: versucheDanach, abfrageVersuche: abfrageDanach, bewertet: festgehalten });
    return { nach: festgehalten, offenMitUrteil, zug, auftrag: { ...auftrag, wechselnd: { ...auftrag.wechselnd, sitzung: zug.sitzung, messwerte } } };
  };

  /** Phase 5, Antwort auf die offene Frage: bewerten, Turny antworten lassen, seine Frage prüfen, speichern. */
  const aufAntwortAntworten = (
    c: Context<Angemeldet>,
    sessionId: string,
    eingabe: Turneingabe,
    einordnung: Einordnung | null,
    vorbereitet: Extract<Vorbereitet, { auftrag: Auftrag }>,
  ) => {
    const { personId } = c.var;
    const { text } = eingabe;
    const { schrittId, sprache, dokumente, seiten, lernziele, zuBewerten, zuglage, ort, materialtreue } = vorbereitet;

    return turnyAntwort(c, gateway, {
      bilderLoesen: bilderDerLetztenNachrichtLoesen(personId, sessionId),
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte in der Lernzielgruppe nicht antworten",
      danach: folgen({ personId, sessionId }, text, einordnung),
      // Ticket 379: Bricht die Person ab, bleibt Turnys Text bis hierher stehen. Er gehört zu keinem Schritt, wie im
      // freien Lernen: So bleibt die offene Frage die letzte Frage von Turny im Schritt.
      beiAbbruch: ({ sichtbar }) =>
        alsPerson(db, personId, (tx) => tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "turny", text: svgBloeckeBereinigen(sichtbar).trim(), art: null })),
      arbeit: async ({ gepruefterAnlauf, arbeitsschritte, abbruch }) => {
        const bewertet = await vorDerAntwortBewerten({ personId, sessionId }, eingabe, einordnung, vorbereitet, abbruch);
        const nach = bewertet?.nach ?? null;
        const offenMitUrteil = bewertet?.offenMitUrteil ?? [];
        const zug = bewertet?.zug ?? vorbereitet.zug;
        const auftrag = bewertet?.auftrag ?? vorbereitet.auftrag;
        const { art, wechsel, pruefung: grundlage } = zug;
        // Ticket 85: Eine neue Aufgabe prüft der Code Etappe für Etappe wie eine Frage, die nächste Etappe nicht mehr.
        const neueAufgabe = art === "aufgabe" && !zug.etappe;
        const wasGeprueft = neueAufgabe ? "Aufgabe" : "Frage";
        // Fällt die Frage durch, fordert der Code einmal eine neue an. Fällt auch sie durch, erscheint sie trotzdem
        // (01-architektur.md, "Prüfung einer Frage vor der Anzeige"). Die Mängel bleiben im Versuch. Ticket 22: Ebenso
        // bei Modellwissen unter Materialtreue "strikt", im selben zweiten Anlauf.
        const {
          antwort: aufFrageGeprueft,
          befund: { frage: geprueft, aufgabe: aufgabeGeprueft, maengel, modellwissen },
          anlaeufe,
        } = await gepruefterAnlauf(auftrag, async (a) => {
          const frage = grundlage && !neueAufgabe ? await frageVorAnzeige({ entscheider, fundstellen }, a, grundlage, { personId, sessionId }) : null;
          const aufgabe = grundlage && neueAufgabe ? await aufgabeVorAnzeige({ entscheider, fundstellen }, a, grundlage, { personId, sessionId }) : null;
          const maengel = frage?.maengel ?? aufgabe?.maengel ?? [];
          const modellwissen = modellwissenPruefung(a, materialtreue);
          return { frage, aufgabe, maengel, modellwissen, neu: [...maengelZeile(wasGeprueft, maengel), ...modellwissen] };
        });
        if (maengel.length > 0) console.warn(`${wasGeprueft} nach zwei Anläufen trotz Mängeln gezeigt:`, JSON.stringify(maengel));
        if (modellwissen.length > 0) console.warn(MODELLWISSEN_GEZEIGT);
        // Ticket 89: Fehlt in der Schleife der Hinweis-Tag, fordert der Code die Antwort einmal neu an. Fehlt er wieder,
        // gilt der Text als Hinweis mit Ersatz-Kategorie. Ticket 109: Auf demselben Weg, im selben zweiten Anlauf, wenn
        // Jev urteilt, dass die Antwort die Lösung verrät. Verrät auch der zweite Anlauf sie, erscheint er, und der Turn
        // zählt als "gesagt" statt als Hinweis.
        const verratPruefen = (a: string): Promise<Verratsurteil | null> =>
          art === "schleife" && zuBewerten && nach && entscheider.verratPruefen
            ? entscheider.verratPruefen({ personId, sessionId, frage: zuBewerten.frage, antwort: text, offen: offenMitUrteil, turny: a })
            : Promise.resolve(null);
        const {
          antwort,
          befund: { verrat, ohneHinweis },
        } = await gepruefterAnlauf(
          auftrag,
          async (a) => {
            const verrat = await verratPruefen(a);
            const ohneHinweis = art === "schleife" && hinweisErwartet(nach) && hinweisLesen(a) === null;
            return { verrat, ohneHinweis, neu: [...(ohneHinweis ? [OHNE_HINWEIS] : []), ...(verrat?.verraten ? [verratenZeile(zuglage.lage.anweisungen)] : [])] };
          },
          aufFrageGeprueft,
        );
        if (ohneHinweis) console.warn("Schleife nach zwei Anläufen ohne Hinweis-Tag, der Text gilt als Hinweis.");
        if (verrat?.verraten) console.warn("Schleife verrät nach zwei Anläufen die Lösung, der Turn zählt als gesagt.");
        const turnyText = mitAbschluss(antwort, zug, sprache, zuglage.schritt.name, aufgabeGeprueft);
        const geprueftQuellen = await quellenPruefen(turnyText, { seiten, entscheider: fundstellen, ort: { personId, sessionId } });
        const gespeichert = await alsPerson(db, personId, async (tx) => {
          const zuSchritt = wechsel ? await schrittWechseln(tx, sessionId, schrittId, wechsel) : schrittId;
          const n = await turnySpeichern(tx, {
            personId,
            sessionId,
            schrittId: zuSchritt,
            text: turnyText,
            art: wechsel && !wechsel.naechster ? null : art,
            fundstellen: geprueftQuellen,
            arbeitsschritte: arbeitsschritte(),
          });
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
        return gespeichert;
      },
    });
  };

  const turn = async (c: Context<Angemeldet>, eingabe: Turneingabe) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    if (eingabe.skizzeId !== null && !(await gateway.liestBilder(personId))) return c.json<Fehler>({ code: "modell_ohne_bilder" }, 409);
    const anderswo = await turnAnderswo(c, sessionId, eingabe);
    if (anderswo) return anderswo;
    const einordnung = await eingabeEinordnen(c, sessionId, eingabe);
    if (einordnung instanceof Response) return einordnung;
    const weg = await wegWaehlen(c, sessionId, eingabe, einordnung);
    if (weg instanceof Response) return weg;

    const vorbereitet = await alsPerson(db, personId, (tx) => turnVorbereiten(tx, { personId, sessionId }, eingabe, einordnung, weg));
    if ("fehler" in vorbereitet) {
      return vorbereitet.fehler === 404
        ? c.json<Fehler>({ code: "nicht_gefunden" }, 404)
        : c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    // Ticket 297: nur verworfen. Ein leerer Stream, die Oberfläche lädt das Gespräch neu.
    if ("nurVerworfen" in vorbereitet) return streamSSE(c, async () => {});
    if (vorbereitet.grobfrage !== undefined) return einEreignis(c, { art: "grobfrage", nachrichtId: vorbereitet.grobfrage });
    if (vorbereitet.vomCode !== undefined) return einEreignis(c, { art: "fertig", nachricht: vorbereitet.vomCode });
    if (vorbereitet.nebenbei !== undefined) return nebenDerFrageAntworten(c, sessionId, vorbereitet.nebenbei);
    return aufAntwortAntworten(c, sessionId, eingabe, einordnung, vorbereitet);
  };

  // Ticket 366: die Antwort, die die Person während der Planerstellung vorgemerkt hat (03-lernablauf.md, "Abruf während der
  // Planerstellung"). Sie liegt auf dem Server und übersteht so ein Neuladen. Vormerken und Bearbeiten gehen nur, solange
  // der Plan fehlt; danach stellt Turny die Frage zum Zusammenhang dazu, und der Weg dorthin leert sie.
  routen.get("/sessions/:id/abruf", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const [s] = await alsPerson(db, personId, (tx) =>
      tx.select({ antwort: session.abrufAntwort }).from(session).where(eq(session.id, sessionId)),
    );
    if (!s) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Abrufantwort | null>(s.antwort);
  });

  routen.put("/sessions/:id/abruf", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, abrufantwortSchema);
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)).for("update");
      if (!s) return "nicht_gefunden" as const;
      const [planDa] = await tx.select({ id: schritt.id }).from(schritt).where(eq(schritt.sessionId, sessionId)).limit(1);
      if (planDa) return "bereits_erledigt" as const;
      await tx.update(session).set({ abrufAntwort: eingabe }).where(eq(session.id, sessionId));
      return "ok" as const;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "bereits_erledigt") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    return c.body(null, 204);
  });

  // Ticket 83: "Plan ändern" schaltet den Planmodus an, ein zweiter Klick oder "Weiter lernen" wieder aus. Zurück im
  // Schritt steht die offene Frage wieder im Gespräch, wenn im Planmodus etwas gesagt wurde. Läuft kein Schritt mehr
  // oder hat das Abschliessen begonnen, gibt es keinen Planmodus.
  routen.post("/sessions/:id/planmodus", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const { an } = await eingabeLesen(c, planmodusEingabeSchema);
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
        // Ticket 554: Was im Nebenkontext steht, trennt die offene Frage nicht vom Lerngespräch.
        const zuletzt = eintraege.filter((e) => (e.rolle === "person" || e.rolle === "turny") && e.neben === null).at(-1);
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

  // Ticket 554: "Rückgängig" unter "Plan geändert" stellt den Plan vor Turnys Änderung her.
  routen.post("/sessions/:id/planaenderungen/:nachrichtId/rueckgaengig", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    const nachrichtId = z.uuid().safeParse(c.req.param("nachrichtId"));
    if (!sessionId || !nachrichtId.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const stand = await aenderungZuruecknehmen(tx, { personId, sessionId, nachrichtId: nachrichtId.data });
      return stand === "ok" ? ((await sessionLesen(tx, sessionId)) ?? ("nicht_gefunden" as const)) : stand;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "veraltet") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    return c.json<Session>(ergebnis);
  });

  routen.post("/sessions/:id/turny", async (c) => {
    const eingabe = await eingabeLesen(c, schrittEingabeSchema);
    return turn(c, { ...eingabe, ueberspringen: null });
  });

  // Ticket 120: Diagramm über "Visualisieren als …" (03-lernablauf.md, "Nebenfrage und Visualisieren"). Läuft wie eine
  // Eingabe neben der Frage mit Weiterleitung Visualisierung: im Hauptchat, ohne Bewertung, die offene Frage bleibt.
  routen.post("/sessions/:id/diagramm", async (c) => {
    const eingabe = await eingabeLesen(c, diagrammEingabeSchema);
    return turn(c, { text: "", sicherheit: null, option: null, skizzeId: null, eingefuegt: false, weitereSkizzen: [], zitate: [], ueberspringen: null, diagramm: eingabe });
  });

  // Ticket 556 und 604: die Machart "nachbearbeitbar". Turny liefert statt eines SVG eine Zeichnung in fester
  // Form, der Browser macht daraus eine Skizze. Das Gespräch bleibt unverändert. Von den Regeln des
  // Gesprächs gelten nur die für alle: Die übrigen verlangen Fragen und Tags, die hier nicht hineingehören.
  routen.post("/sessions/:id/zeichnung", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, diagrammEingabeSchema);
    const auftrag = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return "nicht_gefunden" as const;
      const aktuell = await laufenderSchritt(tx, lage);
      if (!aktuell) return "ungueltige_eingabe" as const;
      await materialNachtragen(tx, { personId, sessionId });
      const vorgabe = zeichnungVorgabe(eingabe, diagrammWorueber(uebersetzer("de"), eingabe, aktuell.plan.name));
      const lernziele = lage.session.planAn ? lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)) : [];
      const zusatz: VerlaufsEintrag[] = [{ rolle: "person", text: diagrammBitte(uebersetzer(lage.sprache), eingabe, aktuell.plan.name) }];
      return auftragImSchritt(
        db,
        tx,
        lage,
        { personId, sessionId },
        await eintraegeLesen(tx, sessionId),
        { regeln: REGELN_FUER_ALLE, form: ZEICHNUNG_FORM, wechselnd: { sitzung: sitzungText(lage, aktuell.plan, lernziele, aktuell.einschaetzung, vorgabe, []) } },
        { zusatz },
      );
    });
    if (auftrag === "nicht_gefunden") return c.json<Fehler>({ code: auftrag }, 404);
    if (auftrag === "ungueltige_eingabe") return c.json<Fehler>({ code: auftrag }, 400);
    try {
      return c.json<TurnysZeichnung>(await gateway.geformt(auftrag, turnysZeichnungSchema));
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler, "Turny konnte nicht zeichnen");
      return c.json<Fehler>({ code, grund }, status);
    }
  });

  // Ticket 120: Nebenfrage über "Turny fragen" (03-lernablauf.md, "Nebenfrage und Visualisieren"). Steht die letzte
  // Nebenfrage noch ohne Gedanken und schrieb die Person seither nicht im Lerngespräch, ist der Text der Gedanke auf Turnys Rückfrage, und Turny antwortet. Sonst beginnt eine
  // neue Nebenfrage, und Turny fragt zurück. Turny sieht das Gespräch mit der Nebenfrage dahinter, das Gespräch selbst
  // bleibt unverändert, die offene Frage auch. Nichts wird bewertet.
  routen.post("/sessions/:id/nebenfragen", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, nebenfrageEingabeSchema);
    const { zitate, skizzeId, weitereSkizzen, diagramm: bitte } = eingabe;
    let { text } = eingabe;
    if (skizzeId !== null && !(await gateway.liestBilder(personId))) return c.json<Fehler>({ code: "modell_ohne_bilder" }, 409);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: 404 as const };
      const aktuell = await laufenderSchritt(tx, lage);
      if (!aktuell) return { fehler: 400 as const };
      if (!(await eingabebilderLesen(tx, skizzeId, weitereSkizzen))) return { fehler: 400 as const };
      const letzte = (await nebenfragenIn(tx, sessionId)).at(-1);
      let neben: Nebenfrage;
      // Ticket 374: Die Bitte um ein Diagramm steht in der Nebenfrage wie im Hauptchat, "Visualisiere als Ablauf: …".
      if (bitte) text = diagrammBitte(uebersetzer(lage.sprache), bitte, aktuell.plan.name);
      // Ticket 475: Schrieb die Person seit der Rückfrage im Lerngespräch weiter, ist diese erledigt und der Text eine neue Nebenfrage.
      const [weiter] = await tx
        .select({ zeitpunkt: nachricht.zeitpunkt })
        .from(nachricht)
        .where(and(eq(nachricht.sessionId, sessionId), eq(nachricht.rolle, "person"), isNull(nachricht.neben)))
        .orderBy(desc(nachricht.nr))
        .limit(1);
      const erledigt = letzte?.zeitpunkt !== undefined && weiter !== undefined && weiter.zeitpunkt > new Date(letzte.zeitpunkt);
      if (!bitte && letzte && !erledigt && letzte.rueckfrage !== null && letzte.gedanke === null) {
        await tx.update(nebenfrage).set({ gedanke: text, gedankeZitate: zitate, gedankeSkizzeId: skizzeId, gedankeWeitereSkizzen: weitereSkizzen }).where(eq(nebenfrage.id, letzte.id));
        neben = { ...letzte, gedanke: text, gedankeZitate: zitate, gedankeSkizzeId: skizzeId, gedankeWeitereSkizzen: weitereSkizzen };
      } else {
        const [n] = await tx.insert(nebenfrage).values({ personId, sessionId, frage: text, zitate, skizzeId, weitereSkizzen }).returning({ id: nebenfrage.id });
        if (!n) throw new Error("Nebenfrage nicht gespeichert");
        neben = { id: n.id, frage: text, rueckfrage: null, gedanke: null, antwort: null, zitate, skizzeId, weitereSkizzen };
      }
      const schritt = neben.gedanke === null && !bitte ? ("rueckfrage" as const) : ("antwort" as const);
      await materialNachtragen(tx, { personId, sessionId });
      // Ticket 263: Turny liest die Zitate vor dem Text, mit dem sie kamen.
      // Ticket 264: Ihr Bild steht wie eine Skizze in derselben Nachricht.
      // Ticket 278: ebenso jedes weitere Bild.
      const bilderVon = async (id: string | null | undefined, weitere: string[] = []) =>
        bilderImEintrag((await skizzenPngs(tx, [...(id ? [id] : []), ...weitere])).map(({ png }) => ({ png })));
      const zusatz: VerlaufsEintrag[] = [
        { rolle: "person", text: mitZitaten(neben.frage, neben.zitate ?? []), ...(await bilderVon(neben.skizzeId, neben.weitereSkizzen)) },
      ];
      if (neben.rueckfrage !== null && neben.gedanke !== null) {
        zusatz.push(
          { rolle: "turny", text: neben.rueckfrage },
          { rolle: "person", text: mitZitaten(neben.gedanke, neben.gedankeZitate ?? []), ...(await bilderVon(neben.gedankeSkizzeId, neben.gedankeWeitereSkizzen)) },
        );
      }
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: {
          sitzung: sitzungText(
            lage,
            aktuell.plan,
            lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, sessionId)),
            aktuell.einschaetzung,
            bitte ? diagrammVorgabe(bitte, diagrammWorueber(uebersetzer("de"), bitte, aktuell.plan.name)) : NEBENFRAGE_VORGABE[schritt],
            [],
          ),
        },
        ...(bitte ? zumZeichnen(bitte.art, bitte.machart) : {}),
      }, { zusatz });
      return { auftrag, id: neben.id, schritt };
    });
    if ("fehler" in vorbereitet) {
      return vorbereitet.fehler === 404
        ? c.json<Fehler>({ code: "nicht_gefunden" }, 404)
        : c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    const { auftrag, id, schritt: teil } = vorbereitet;
    const nebenfrageFesthalten = (roh: string) =>
      alsPerson(db, personId, async (tx) => {
        const text = svgBloeckeBereinigen(roh).trim();
        const [z] = await tx
          .update(nebenfrage)
          .set(teil === "rueckfrage" ? { rueckfrage: text } : { antwort: text })
          .where(eq(nebenfrage.id, id))
          .returning({ zeitpunkt: nebenfrage.zeitpunkt });
        if (!z) throw new Error("Nebenfrage nicht gespeichert");
        return z.zeitpunkt;
      });
    return turnyAntwort(c, gateway, {
      // Ticket 278: Lehnt der Anbieter die Bilder ab, lösen sie sich vom Teil der Nebenfrage, mit dem sie kamen.
      bilderLoesen: () =>
        alsPerson(db, personId, (tx) =>
          tx
            .update(nebenfrage)
            .set(teil === "rueckfrage" ? { skizzeId: null, weitereSkizzen: [] } : { gedankeSkizzeId: null, gedankeWeitereSkizzen: [] })
            .where(eq(nebenfrage.id, id)),
        ),
      sichtbar: (roh) => ohneFrageTag(sichtbarerText(roh)),
      fehlerText: "Turny konnte auf die Nebenfrage nicht antworten",
      // Ticket 379: Bricht die Person ab, bleibt Turnys Text bis hierher stehen, als wäre er die ganze Antwort.
      beiAbbruch: ({ sichtbar }) => nebenfrageFesthalten(sichtbar.trim()),
      arbeit: async ({ gepruefterAnlauf }) => {
        const { antwort } = await gepruefterAnlauf(auftrag, (a) => ({ neu: bitte ? diagrammPruefung(a, bitte.machart) : [] }));
        if (bitte) diagrammVerlangen(antwort, bitte.machart);
        const fertig = svgBloeckeBereinigen(ohneFrageTag(sichtbarerText(antwort))).trim();
        const zeitpunkt = await nebenfrageFesthalten(fertig);
        return { id, rolle: "turny", text: fertig, zeitpunkt: zeitpunkt.toISOString() };
      },
    });
  });

  // Ticket 23: Die Person überspringt die offene Frage mit Gründen (03-lernablauf.md, "Überspringen"). Sie zählt nicht
  // als Versuch. Turny antwortet wie auf eine Antwort, als SSE-Stream, mit den Gründen in <messwerte>.
  routen.post("/sessions/:id/ueberspringen", async (c) => {
    const eingabe = await eingabeLesen(c, ueberspringenSchema);
    return turn(c, { text: "", sicherheit: null, option: null, skizzeId: null, eingefuegt: false, weitereSkizzen: [], zitate: [], ueberspringen: eingabe });
  });

  // Ticket 172: Nachfrage bei Stille (04-oberflaeche.md, "Heatmap"). Die Oberfläche ruft den Weg, wenn die Person einige
  // Minuten nichts geschrieben hat. Turny fragt über das Modell in einem Satz nach, bezogen auf die offene Frage. Derselbe
  // Aufruf frischt den Prompt-Cache auf. Gespeichert wie ein Hinweis, mit der offenen Frage dahinter, so bleibt sie offen.
  // Ohne laufenden Schritt, im Planmodus und beim Abschliessen gibt es keine offene Frage und darum keine Nachfrage.
  routen.post("/sessions/:id/nachfrage", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: 404 as const };
      const s = lage.session;
      const aktuell = s.status === "laeuft" && !s.planmodus && lage.abschliessenAm === null ? await laufenderSchritt(tx, lage) : null;
      if (!aktuell) return { fehler: 409 as const };
      const offen = offeneFrage(await eintraegeLesen(tx, sessionId), aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name));
      await materialNachtragen(tx, { personId, sessionId });
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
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
        return alsPerson(db, personId, (tx) => turnySpeichern(tx, { personId, sessionId, schrittId, text, art: offen.art }));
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
    const sessionId = idPflicht(c);
    // Ticket 356: `vorgemerkt`: Die Person hat die Frage schon während der Planerstellung beantwortet. Dann steht die Frage
    // mit dem festen Wortlaut aus dem Wörterbuch, Turny schreibt nur ihre Bewertungspunkte.
    const vorgemerkt = z.object({ vorgemerkt: z.literal(true) }).safeParse(await c.req.json().catch(() => null)).success;
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: "nicht_gefunden" as const };
      const festeFrage = vorgemerkt ? abruffrage(lage) : null;
      // Die Sperre auf dem laufenden Schritt hält eine zweite gleichzeitige Anfrage hier an, bis diese fertig vorbereitet ist.
      const aktuell = await laufenderSchritt(tx, lage);
      const eintraege = await eintraegeLesen(tx, sessionId);
      if (!aktuell || !zusammenhangFaellig(lage, eintraege, (await versucheIn(tx, sessionId)).length)) return { ohneFrage: true as const };
      await materialNachtragen(tx, { personId, sessionId });
      const dokumente = await dokumenteLesen(tx, sessionId);
      // Ticket 400: Die Seiten der Lernziele stehen vor der Frage im Verlauf, Turny braucht dafür kein Werkzeug.
      const seitenJeLernziel = await seitenFuerLernziele(tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, lernzieleDesPlans(lage), bedeutung);
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: { sitzung: zusammenhangSitzung(lage, aktuell.plan, festeFrage, seitenJeLernziel) },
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
        festeFrage,
      };
    });
    if (vorbereitet.fehler !== undefined) return c.json<Fehler>({ code: vorbereitet.fehler }, 404);
    if (vorbereitet.ohneFrage) return c.body(null, 204);
    const { auftrag, schrittId, grundlage, seiten, dokumente, lernziele, ort, materialtreue, festeFrage } = vorbereitet;
    /** Ticket 356: Mit fester Frage gilt nur <fragedaten> aus Turnys Antwort, die Frage steht im festen Wortlaut. */
    const mitFesterFrage = (antwort: string) =>
      festeFrage === null ? antwort : `${/<fragedaten>[\s\S]*?<\/fragedaten>/.exec(antwort)?.[0] ?? ""}\n<frage>${festeFrage}</frage>`;

    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte die Frage zum Zusammenhang nicht stellen",
      arbeit: (anlaeufe) =>
        frageStellen(anlaeufe, {
          auftrag,
          ort,
          schrittId,
          grundlage,
          seiten,
          dokumente,
          lernziele,
          name: "Frage zum Zusammenhang",
          materialtreue,
          fassen: mitFesterFrage,
          ohneLernziel: true,
          // Ticket 366: Die Frage steht, die vorgemerkte Antwort geht jetzt als Antwort darauf ab.
          danach: (tx) => tx.update(session).set({ abrufAntwort: null }).where(eq(session.id, sessionId)),
        }),
    });
  });

  // Ticket 593: "Als Nächstes lernen". Turny wechselt sofort zum gewählten Lernziel, als Stream wie ein Turn und ohne
  // Eingabe der Person. Bis seine Antwort gespeichert ist, ändert sich nichts: Scheitert er oder bricht die Person ab,
  // steht die alte Frage noch offen, und der Sprung lässt sich wiederholen.
  routen.post("/sessions/:id/als-naechstes", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const { lernziel: wahl } = await eingabeLesen(c, alsNaechstesSchema);
    const vorbereitet = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: "nicht_gefunden" as const };
      const aktuell = await laufenderSchritt(tx, lage);
      if (!aktuell || lage.session.status !== "laeuft" || !lage.session.planAn) return { fehler: "bereits_erledigt" as const };
      const eintraege = await eintraegeLesen(tx, sessionId);
      const { einschaetzung } = aktuell;
      const offen = offeneFrage(eintraege, aktuell.id, EINSCHAETZUNG[lage.sprache](aktuell.plan.name)).art;
      const sprung = zugZumGewaehlten(
        {
          lage,
          schritt: aktuell.plan,
          einschaetzung,
          einschaetzungen: await einschaetzungenLesen(tx, sessionId),
          offen,
          versuche: await versucheIn(tx, sessionId),
          zusammenhang: imZusammenhang(eintraege, aktuell.id, offen, einschaetzung),
        },
        wahl,
      );
      if (!sprung) return { fehler: "bereits_erledigt" as const };
      await materialNachtragen(tx, { personId, sessionId });
      const dokumente = await dokumenteLesen(tx, sessionId);
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: { sitzung: sprung.sitzung },
        ...(await werkzeugeDerSession(db, tx, { personId, sessionId, schrittId: aktuell.id }, dokumente, bedeutung)),
      });
      return { auftrag, sprung, lage, dokumente, seiten: await pruefseitenLesen(tx, dokumente) };
    });
    if (vorbereitet.fehler !== undefined) return c.json<Fehler>({ code: vorbereitet.fehler }, vorbereitet.fehler === "nicht_gefunden" ? 404 : 409);
    const { auftrag, sprung, lage, dokumente, seiten } = vorbereitet;

    return turnyAntwort(c, gateway, {
      sichtbar: sichtbarerText,
      fehlerText: "Turny konnte nicht zum gewählten Lernziel wechseln",
      arbeit: async ({ gepruefterAnlauf, arbeitsschritte }) => {
        const { antwort, befund, anlaeufe } = await gepruefterAnlauf(auftrag, (a) => ({ neu: modellwissenPruefung(a, lage.session.materialtreue) }));
        if (befund.neu.length > 0) console.warn(MODELLWISSEN_GEZEIGT);
        const text = mitAbschluss(antwort, sprung, lage.sprache, sprung.schrittName, null);
        const geprueft = await quellenPruefen(text, { seiten, entscheider: fundstellen, ort: { personId, sessionId } });
        const n = await alsPerson(db, personId, async (tx) => {
          const schrittId = await alsNaechstesAnwenden(tx, { personId, sessionId }, wahl, sprung.wechsel?.einschaetzung ?? null);
          if (schrittId === null) throw new Error("Der Plan hat sich während des Sprungs geändert");
          const gespeichert = await turnySpeichern(tx, { personId, sessionId, schrittId, text, art: sprung.art, fundstellen: geprueft, arbeitsschritte: arbeitsschritte() });
          if (sprung.art === "vermutung") {
            const ort = { personId, themaId: lage.thema?.id ?? null, sessionId };
            await neueFrageFesthalten(tx, { ort, schrittId, art: sprung.art, antwort: text, anlaeufe, geprueft: null, lernziele: lage.lernziele, dokumente });
          }
          return gespeichert;
        });
        vorschreiber?.anstossen(personId, sessionId);
        return n;
      },
    });
  });

  // Ticket 27: Abschliessen (03-lernablauf.md, "Ablauf einer Session" Punkt 6). Offene Schritte sind ab jetzt ausgelassen,
  // und die Nacherzählung beginnt. Abgeschlossen ist die Session erst nach der Reibungsfrage (Entscheid vom 14.12.2026). Fehlt der Session noch eine integrative oder Transferfrage, stellt Turny sie im
  // laufenden Schritt, als Stream wie ein Turn, und der Schritt endet nach ihr (siehe `schrittwechsel`). Sonst endet
  // der laufende Schritt gleich, und die Antwort ist 204. Danach folgt die Nacherzählung, siehe abschluss.ts.
  routen.post("/sessions/:id/abschliessen", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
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
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: {
          sitzung: sitzungText(lage, aktuell.plan, lernzieleDesPlans(lage), aktuell.einschaetzung, { art: "abschlussfrage", zeile: "Vorgabe: Abschlussfrage." }, steuerung.zeilen),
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
      arbeit: (anlaeufe) =>
        frageStellen(anlaeufe, { auftrag, ort, schrittId: imSchritt.id, grundlage, seiten, dokumente, lernziele, name: "Abschlussfrage" }),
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
  entscheider,
  fundstellen = null,
  bedeutung = null,
}: {
  db: Datenbank;
  gateway: Gateway;
  /** Ticket 437: entscheidet, ob ein Bewertungspunkt eine Zahl für sich allein abfragt. */
  entscheider: Entscheider;
  /** Ticket 507: entscheidet, ob eine Stelle in einer anderen Sprache den Bewertungspunkt stützt. null: Er gilt. */
  fundstellen?: FundstellenEntscheider | null;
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
      const auftrag: Auftrag = await auftragImSchritt(db, tx, lage, { personId, sessionId }, await eintraegeLesen(tx, sessionId), {
        wechselnd: { sitzung: sitzungText(lage, plan, [lernziel], dran.schritt.einschaetzung, { art: "abfrage_zwischenfrage", zeile }, []) },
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
    const geprueft = await frageVorAnzeige({ entscheider, fundstellen }, antwort, grundlage, { personId, sessionId });
    await alsPerson(db, personId, async (tx) => {
      const punkte = await punkteAnlegen(tx, { personId, themaId, sessionId }, geprueft.punkte, dokumente);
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
        punkte,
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
