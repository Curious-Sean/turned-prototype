import { z } from "zod";
import { belegeLesen, type Beleg } from "../shared/antwort";
import {
  OPTIONEN_HOECHSTENS,
  OPTIONEN_MINDESTENS,
  denkstufeSchema,
  frageEigenschaftSchema,
  frageformatSchema,
  optionBuchstabe,
  type FrageEigenschaft,
  type Materialtreue,
  type Pruefergebnis,
} from "../shared/schemas";
import { andereSprache } from "./textsprache";

// Prüfung einer Frage vor der Anzeige, Ticket 15. Siehe 01-architektur.md, "Prüfung einer Frage vor der Anzeige":
// Turny liefert mit jeder Lernzielfrage im Tag <fragedaten> einen Datensatz mit Lernziel, Eigenschaften und
// Bewertungspunkten mit Fundstelle. Der Code prüft ihn, bevor die Person die Frage sieht. Ob eine Frage didaktisch gut
// ist, etwa keine reine Listenfrage, prüft der Code nicht (06-offene-punkte.md).

/**
 * Ein Bewertungspunkt, wie Turny ihn schreibt. `fundstelle` als Marke wie im Material, etwa [D1 S. 3]. `konzept`: der
 * Name des Konzepts, zu dem der Punkt gehört (Ticket 17). Fehlt er, bleibt der Punkt ohne Konzept, die Frage fällt
 * deshalb nicht durch.
 */
export const punktSchema = z.object({
  wortlaut: z.string().trim().min(1),
  fundstelle: z.string().trim().min(1).nullable(),
  konzept: z.string().trim().min(1).max(120).nullish().catch(null),
});

/** Der Datensatz einer Frage im Tag <fragedaten>, ohne den Fragetext. Der steht im Tag <frage>. */
export const frageDatenSchema = z.object({
  /** Kurznummer des Lernziels, etwa L2. null nur, wenn das Thema keine Lernziele hat. */
  lernziel: z.string().trim().nullable(),
  /** Denkstufe der Frage (Ticket 18). Fehlt sie, gilt die des Lernziels. */
  denkstufe: denkstufeSchema.optional().catch(undefined),
  eigenschaften: z.array(frageEigenschaftSchema).default([]),
  /** Ticket 23. Fehlt es, ist die Frage Free Recall. */
  format: frageformatSchema.optional(),
  /** Nur bei Multiple Choice: die Optionen in der Reihenfolge A, B, C. */
  optionen: z.array(z.string().trim().min(1).max(500)).optional(),
  /** Nur bei Multiple Choice: der Buchstabe der richtigen Option, etwa "B". */
  richtig: z.string().trim().optional(),
  punkte: z.array(punktSchema).min(1),
});
export type FrageDaten = z.infer<typeof frageDatenSchema>;

/** Liest den Datensatz aus Turnys Antwort. null, wenn er fehlt oder nicht die verlangte Form hat. */
export function frageDatenLesen(text: string): FrageDaten | null {
  const treffer = /<fragedaten>([\s\S]*?)<\/fragedaten>/.exec(text);
  if (!treffer) return null;
  try {
    const geprueft = frageDatenSchema.safeParse(JSON.parse(treffer[1] ?? ""));
    return geprueft.success ? geprueft.data : null;
  } catch {
    return null;
  }
}

/** Was die Prüfung über die Session wissen muss. */
export interface Pruefgrundlage {
  /** Kurznummern der Lernziele des Themas, die Turny sieht. */
  lernziele: string[];
  /** Das Feld Exakt-Werte aus dem Rahmen des Themas. */
  exaktWerte: string;
  /** Ticket 419: Die Person hat "Zahlen nur im Zusammenhang abfragen" ausgeschaltet. Dann ist keine Zahl ein Mangel. */
  jedeZahlErlaubt?: boolean;
  materialtreue: Materialtreue;
  /** Der Text an der Fundstelle: die Seite, bei Transkripten die Seite mit der Zeitmarke. null, wenn es sie nicht gibt. */
  stelleLesen: (beleg: Beleg) => string | null;
  /** Ticket 507: der Text des ganzen Dokuments, für die Sprache einer Seite mit wenig Text. */
  dokumentLesen?: (beleg: Beleg) => string;
  /** Ticket 507: Turnys ganze Antwort, für die Sprache eines kurzen Bewertungspunkts. */
  antwort?: string;
  /** Eine harte Vorgabe der Steuerung (Ticket 18): Die Frage trägt mindestens eine dieser Eigenschaften. Leer: keine. */
  verlangt?: FrageEigenschaft[];
  /** Kurznummer des anstehenden Lernziels, das die Vorgabe nennt (Ticket 92). Fehlt sie, gilt jedes Lernziel des Themas. */
  anstehend?: string;
  /**
   * Ticket 94: Die Frage gehört zu keinem Lernziel, etwa die Frage zum Zusammenhang der Schritte. Der Code prüft das Feld
   * "lernziel" dann nicht und hält die Frage ohne Lernziel fest.
   */
  ohneLernziel?: boolean;
}

/**
 * Ein Grund, warum die Frage durchfällt. `punkt` zählt ab 1 wie die Bewertungspunkte. Ticket 85: Bei einer Aufgabe
 * trägt ein Mangel einer Etappe ihre Nummer unter `etappe`, ab 1.
 */
export type Mangel = (
  | { art: "datensatz_fehlt" }
  | { art: "aufgabe_fehlt" }
  | { art: "etappen_zahl"; zahl: number }
  | { art: "lernziel_unbekannt"; lernziel: string | null }
  | { art: "lernziel_nicht_anstehend"; lernziel: string; anstehend: string }
  | { art: "zahl"; punkt: number; zahl: string }
  | { art: "fundstelle_fehlt"; punkt: number }
  | { art: "fundstelle_unbekannt"; punkt: number; fundstelle: string }
  | { art: "kernwoerter_fehlen"; punkt: number; fundstelle: string }
  | { art: "eigenschaft_fehlt"; verlangt: FrageEigenschaft[] }
  | { art: "format_unklar" }
) & { etappe?: number };

/** Das Format der Frage, wie der Code es festhält. `richtig` zählt ab 0 wie die Optionen. */
export type Format = { art: "free_recall" } | { art: "multiple_choice"; optionen: string[]; richtig: number };

export interface GepruefterPunkt {
  wortlaut: string;
  /** Name des Konzepts. null: Turny nannte keines. */
  konzept: string | null;
  /** Die erste Marke der Fundstelle. null: ohne Fundstelle oder unlesbar. */
  beleg: Beleg | null;
  /** Ticket 400: jede Marke der Fundstelle in Turnys Reihenfolge. Leer ohne Fundstelle oder unlesbar. */
  belege: Beleg[];
  pruefergebnis: Pruefergebnis;
}

/**
 * Ticket 507: Bewertungspunkte, deren Fundstelle eine andere Sprache hat, mit dem Text der Stelle. Der Code kann sie nicht
 * vergleichen und lässt sie gelten, bis der Entscheider urteilt, siehe `fremdePunktePruefen`.
 */
export type FremdePunkte = { punkt: GepruefterPunkt; stelle: string; mangel: Mangel }[];

export interface Pruefung {
  /** Leer heisst bestanden. */
  maengel: Mangel[];
  punkte: GepruefterPunkt[];
  fremd: FremdePunkte;
  /** Genau ein Format. Ist es unklar, gilt Free Recall. */
  format: Format;
}

/**
 * Ticket 23: Jede Frage hat genau ein Format. Multiple Choice braucht 2 bis 6 Optionen und den Buchstaben einer davon
 * als richtige Option. Free Recall hat keine Optionen. null: Das Format ist unklar.
 */
function formatLesen(daten: FrageDaten): Format | null {
  if ((daten.format ?? "free_recall") === "free_recall") {
    return daten.optionen === undefined || daten.optionen.length === 0 ? { art: "free_recall" } : null;
  }
  const optionen = daten.optionen ?? [];
  if (optionen.length < OPTIONEN_MINDESTENS || optionen.length > OPTIONEN_HOECHSTENS) return null;
  const richtig = optionen.findIndex((_, i) => optionBuchstabe(i) === daten.richtig?.toUpperCase());
  return richtig < 0 ? null : { art: "multiple_choice", optionen, richtig };
}

/**
 * Prüft den Datensatz einer Frage nach den drei Regeln aus 01-architektur.md und der harten Vorgabe der Steuerung. Der
 * Mangel "zahl" meldet hier jede Zahl ohne Exakt-Wert. Ob sie für sich allein abgefragt wird, entscheidet danach
 * `nurZahlenAllein` (Ticket 437).
 */
export function fragePruefen(daten: FrageDaten | null, grundlage: Pruefgrundlage): Pruefung {
  if (!daten) return { maengel: [{ art: "datensatz_fehlt" }], punkte: [], fremd: [], format: { art: "free_recall" } };
  const maengel: Mangel[] = [];
  const format = formatLesen(daten);
  if (!format) maengel.push({ art: "format_unklar" });
  const lernzielGilt =
    grundlage.ohneLernziel === true ||
    (daten.lernziel === null ? grundlage.lernziele.length === 0 : grundlage.lernziele.includes(daten.lernziel));
  if (!lernzielGilt) maengel.push({ art: "lernziel_unbekannt", lernziel: daten.lernziel });
  else if (grundlage.anstehend !== undefined && daten.lernziel !== null && daten.lernziel !== grundlage.anstehend) {
    maengel.push({ art: "lernziel_nicht_anstehend", lernziel: daten.lernziel, anstehend: grundlage.anstehend });
  }
  const verlangt = grundlage.verlangt ?? [];
  if (verlangt.length > 0 && !daten.eigenschaften.some((e) => verlangt.includes(e))) {
    maengel.push({ art: "eigenschaft_fehlt", verlangt });
  }

  const fremd: FremdePunkte = [];
  const punkte = daten.punkte.map((p, i): GepruefterPunkt => {
    const nr = i + 1;
    const konzept = p.konzept ?? null;
    const zahl = grundlage.jedeZahlErlaubt ? null : zahlOhneExaktWert(p.wortlaut, grundlage.exaktWerte);
    if (zahl !== null) maengel.push({ art: "zahl", punkt: nr, zahl });
    if (p.fundstelle === null) {
      if (grundlage.materialtreue !== "flexibel") maengel.push({ art: "fundstelle_fehlt", punkt: nr });
      return { wortlaut: p.wortlaut, konzept, beleg: null, belege: [], pruefergebnis: "unbelegt" };
    }
    // Ticket 400: Jede Marke muss es geben. Die Kernwörter dürfen über die Seiten aller Marken verteilt stehen.
    const belege = belegeLesen(p.fundstelle) ?? [];
    const beleg = belege[0] ?? null;
    const stellen = belege.map((b) => grundlage.stelleLesen(b));
    if (belege.length === 0 || stellen.some((s) => s === null)) {
      maengel.push({ art: "fundstelle_unbekannt", punkt: nr, fundstelle: p.fundstelle });
      return { wortlaut: p.wortlaut, konzept, beleg, belege, pruefergebnis: "nicht_gestuetzt" };
    }
    const stelle = stellen.join("\n");
    const mangel: Mangel = { art: "kernwoerter_fehlen", punkt: nr, fundstelle: p.fundstelle };
    const umfeld = { antwort: grundlage.antwort ?? "", dokument: beleg ? (grundlage.dokumentLesen?.(beleg) ?? "") : "" };
    if (andereSprache({ text: p.wortlaut, umfeld: umfeld.antwort }, { text: stelle, umfeld: umfeld.dokument })) {
      const punkt: GepruefterPunkt = { wortlaut: p.wortlaut, konzept, beleg, belege, pruefergebnis: "gestuetzt" };
      fremd.push({ punkt, stelle, mangel });
      return punkt;
    }
    if (!kernwoerterStehenIn(p.wortlaut, stelle)) {
      maengel.push(mangel);
      return { wortlaut: p.wortlaut, konzept, beleg, belege, pruefergebnis: "nicht_gestuetzt" };
    }
    return { wortlaut: p.wortlaut, konzept, beleg, belege, pruefergebnis: "gestuetzt" };
  });
  return { maengel, punkte, fremd, format: format ?? { art: "free_recall" } };
}

/** Die Prüfung als Zeilen für Turny, wenn der Code eine neue Frage anfordert. */
export function maengelText(maengel: Mangel[]): string {
  return maengel
    .map((m) => (m.etappe === undefined ? mangelText(m) : mangelText(m).replace(/^- /, `- Etappe ${String(m.etappe)}: `)))
    .join("\n");
}

function mangelText(m: Mangel): string {
      switch (m.art) {
        case "datensatz_fehlt":
          return "- Der Datensatz im Tag <fragedaten> fehlte oder war kein gültiges JSON mit mindestens einem Bewertungspunkt.";
        case "lernziel_unbekannt":
          return `- Das Lernziel ${m.lernziel ?? "(leer)"} gibt es in diesem Thema nicht.`;
        case "lernziel_nicht_anstehend":
          return `- Die Vorgabe verlangte eine Frage zu ${m.anstehend}. Deine Frage gehört zu ${m.lernziel}.`;
        case "zahl":
          return `- Bewertungspunkt ${String(m.punkt)} fragt die Zahl ${m.zahl} für sich allein ab, und sie steht nicht unter Exakt-Werte. Verlang das Konzept, zu dem sie beiträgt.`;
        case "fundstelle_fehlt":
          return `- Bewertungspunkt ${String(m.punkt)} hat keine Fundstelle.`;
        case "fundstelle_unbekannt":
          return `- Die Fundstelle ${m.fundstelle} von Bewertungspunkt ${String(m.punkt)} gibt es im Material nicht.`;
        case "kernwoerter_fehlen":
          return `- Bewertungspunkt ${String(m.punkt)} steht so nicht an der Fundstelle ${m.fundstelle}.`;
        case "eigenschaft_fehlt":
          return `- Die Vorgabe verlangte eine Frage mit der Eigenschaft ${m.verlangt.join(" oder ")}. Deine Frage trägt sie nicht.`;
        case "format_unklar":
          return `- Das Format war unklar. Free Recall hat keine Optionen. Multiple Choice hat ${String(OPTIONEN_MINDESTENS)} bis ${String(OPTIONEN_HOECHSTENS)} Optionen und unter "richtig" den Buchstaben einer davon.`;
        case "aufgabe_fehlt":
          return "- Der Datensatz im Tag <aufgabe> fehlte oder war kein gültiges JSON mit Etappen.";
        case "etappen_zahl":
          return `- Die Aufgabe hatte ${String(m.zahl)} Etappen. Verlangt sind 3 bis 5.`;
      }
}

/** Eine Zahl in Ziffern, auch als Bereich oder Paar wie "3,5 bis 5,0" und "140/90". Ziffern in einem Namen wie "B12" zählen nicht. */
const ZAHL = String.raw`\d+(?:[.,]\d+)?`;
const ZAHLEN = new RegExp(String.raw`(?<![\p{L}\d])${ZAHL}(?:\s*(?:[-–/]|bis)\s*${ZAHL})?`, "giu");

/** Die erste Zahl in `wortlaut`, deren Ziffern nicht alle unter Exakt-Werte stehen, mit oder ohne Einheit. null: keine. */
function zahlOhneExaktWert(wortlaut: string, exaktWerte: string): string | null {
  const einzelne = (text: string) => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((z) => z.replace(",", "."));
  const exakt = new Set(einzelne(exaktWerte));
  return (wortlaut.match(ZAHLEN) ?? []).find((treffer) => !einzelne(treffer).every((z) => exakt.has(z))) ?? null;
}

/** Wörter ohne eigenen Inhalt. Sie zählen nicht als Kernwörter. */
const FUELLWOERTER = new Set(
  (
    "aber alle als also auch auf aus bei beim bis dann darum dass dem den denen der des die dies diese dieser dieses durch " +
    "eine einem einen einer eines etwa für gegen hat hier ihre ihren ist kann mehr mit nach nicht noch nur oder ohne sein " +
    "sich sie sind über und unter vom von vor wenn werden wird wie zum zur zwischen " +
    "also that this with from into than then they them their there have been were will which when what because"
  ).split(" "),
);

/** Kernwörter: Wörter mit mindestens vier Buchstaben, die kein Füllwort sind. */
function kernwoerter(text: string): string[] {
  return (text.toLowerCase().match(/\p{L}[\p{L}\p{N}]*/gu) ?? []).filter((w) => w.length >= 4 && !FUELLWOERTER.has(w));
}

/**
 * Welcher Teil der Kernwörter von `wortlaut` an der Stelle steht, von 0 bis 1. Ein Wort trifft schon mit seinem
 * Anfang: "senkt" trifft "senken". null: `wortlaut` hat keine Kernwörter, es gibt nichts zu prüfen.
 */
export function kernwortAnteil(wortlaut: string, stelle: string): number | null {
  const woerter = kernwoerter(wortlaut);
  if (woerter.length === 0) return null;
  const text = stelle.toLowerCase().replace(/-\s*\n\s*/g, "").replace(/\s+/g, " ");
  return woerter.filter((w) => text.includes(w.slice(0, w.length <= 5 ? 4 : 5))).length / woerter.length;
}

/** Ab diesem Anteil der Kernwörter gilt eine Stelle als Treffer. */
export const TREFFER_AB = 0.5;

/**
 * Stehen die Kernwörter des Punkts an der Stelle? Ein Bewertungspunkt gibt das Material in Turnys Worten wieder.
 * Darum genügt die Hälfte der Kernwörter.
 */
function kernwoerterStehenIn(wortlaut: string, stelle: string): boolean {
  return (kernwortAnteil(wortlaut, stelle) ?? 1) >= TREFFER_AB;
}
