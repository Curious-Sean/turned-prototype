import { z } from "zod";
import { fragePruefen, punktSchema, type FremdePunkte, type GepruefterPunkt, type Mangel, type Pruefgrundlage } from "./fragepruefung";
import { STAND_RANG, type FrageArt, type Sprache, type Stand } from "../shared/schemas";
import type { NeuerPunkt } from "./versuch";

// Aufgabe pro Lernziel, Ticket 85. Siehe 03-lernablauf.md, "Ablauf pro Schritt", Punkt 6, und GLOSSARY.md, "Aufgabe":
// Ist bei einem Lernziel "Aufgabe" an, stellt Turny statt der Lernzielfrage eine Aufgabe in 3 bis 5 Etappen. Er legt
// alle Etappen samt Musterantworten vorab fest, im Tag <aufgabe>. Der Code prüft sie wie eine Frage und zeigt immer nur
// eine Etappe. Jede Etappe ist ein eigener Versuch der Art `aufgabe` und wird bewertet wie eine Frage. Die nächste
// Etappe beginnt mit der Musterantwort der vorigen, damit ein Fehler den Rest nicht verdirbt.

export const ETAPPEN_MINDESTENS = 3;
export const ETAPPEN_HOECHSTENS = 5;

const etappeSchema = z.object({
  information: z.string().trim().min(1),
  frage: z.string().trim().min(1),
  musterantwort: z.string().trim().min(1),
  punkte: z.array(punktSchema).min(1),
});

/** Der Datensatz im Tag <aufgabe>. Die Zahl der Etappen prüft `aufgabePruefen`, damit Turny den Mangel genannt bekommt. */
const aufgabeDatenSchema = z.object({
  lernziel: z.string().trim().nullable(),
  etappen: z.array(etappeSchema).min(1),
});
export type AufgabeDaten = z.infer<typeof aufgabeDatenSchema>;

/** Liest den Datensatz aus Turnys Antwort. null, wenn er fehlt oder nicht die verlangte Form hat. */
export function aufgabeLesen(text: string): AufgabeDaten | null {
  const treffer = /<aufgabe>([\s\S]*?)<\/aufgabe>/.exec(text);
  if (!treffer) return null;
  try {
    const gelesen = aufgabeDatenSchema.safeParse(JSON.parse(treffer[1] ?? ""));
    return gelesen.success ? gelesen.data : null;
  } catch {
    return null;
  }
}

/** Eine Etappe, wie der Code sie am ersten Versuch der Aufgabe speichert. */
export interface GespeicherteEtappe {
  information: string;
  frage: string;
  /** Die richtige Antwort mit Marken. Sie steht vor der nächsten Etappe. */
  musterantwort: string;
  punkte: NeuerPunkt[];
}

export interface GepruefteEtappe {
  information: string;
  frage: string;
  musterantwort: string;
  punkte: GepruefterPunkt[];
}

export interface AufgabePruefung {
  /** Leer heisst bestanden. Mängel einer Etappe tragen ihre Nummer. */
  maengel: Mangel[];
  etappen: GepruefteEtappe[];
  /** Ticket 507: Punkte aller Etappen, deren Fundstelle eine andere Sprache hat, die Mängel mit Nummer der Etappe. */
  fremd: FremdePunkte;
}

/** Mängel, die die ganze Aufgabe betreffen. Sie stehen einmal da, ohne Nummer der Etappe. */
const MAENGEL_DER_AUFGABE: readonly Mangel["art"][] = ["lernziel_unbekannt", "lernziel_nicht_anstehend"];

/**
 * Prüft die Aufgabe vor der Anzeige: die Zahl der Etappen und jede Etappe nach den Regeln für eine Frage
 * (`fragePruefen`). Eine Aufgabe trägt keine Eigenschaft big_picture, integrativ oder transfer (03-lernablauf.md,
 * "Untergrenzen pro Session"), darum verlangt die Prüfung keine.
 */
export function aufgabePruefen(daten: AufgabeDaten | null, grundlage: Pruefgrundlage): AufgabePruefung {
  if (!daten) return { maengel: [{ art: "aufgabe_fehlt" }], etappen: [], fremd: [] };
  const maengel: Mangel[] = [];
  const zahl = daten.etappen.length;
  if (zahl < ETAPPEN_MINDESTENS || zahl > ETAPPEN_HOECHSTENS) maengel.push({ art: "etappen_zahl", zahl });
  const fremd: FremdePunkte = [];
  const etappen = daten.etappen.map((e, i): GepruefteEtappe => {
    const p = fragePruefen({ lernziel: daten.lernziel, eigenschaften: [], punkte: e.punkte }, { ...grundlage, verlangt: [] });
    for (const m of p.maengel) {
      if (!MAENGEL_DER_AUFGABE.includes(m.art)) maengel.push({ ...m, etappe: i + 1 });
      else if (i === 0) maengel.push(m);
    }
    fremd.push(...p.fremd.map((f) => ({ ...f, mangel: { ...f.mangel, etappe: i + 1 } })));
    return { information: e.information, frage: e.frage, musterantwort: e.musterantwort, punkte: p.punkte };
  });
  return { maengel, etappen, fremd };
}

/** Was der Code vor die nächste Etappe setzt. */
const LOESUNG: Record<Sprache, (nr: number) => string> = {
  de: (nr) => `Lösung zu Etappe ${String(nr)}:`,
  en: (nr) => `Solution to stage ${String(nr)}:`,
};

const ETAPPE: Record<Sprache, (nr: number, von: number) => string> = {
  de: (nr, von) => `Etappe ${String(nr)} von ${String(von)}.`,
  en: (nr, von) => `Stage ${String(nr)} of ${String(von)}.`,
};

/**
 * Der Text einer Etappe, wie ihn der Code unter Turnys Antwort setzt: ab Etappe 2 zuerst die Musterantwort der vorigen,
 * dann die neue Information und die Frage im Tag <frage>.
 */
export function etappeText(
  sprache: Sprache,
  e: { nr: number; von: number; etappe: Pick<GespeicherteEtappe, "information" | "frage">; vorige: Pick<GespeicherteEtappe, "musterantwort"> | null },
): string {
  const loesung = e.vorige ? `${LOESUNG[sprache](e.nr - 1)} ${e.vorige.musterantwort}\n\n` : "";
  return `${loesung}${ETAPPE[sprache](e.nr, e.von)} ${e.etappe.information}\n\n<frage>${e.etappe.frage}</frage>`;
}

/** Was die Regeln über eine Etappe im Versuch wissen müssen. */
export interface Etappenlage {
  id: string;
  art: FrageArt;
  lernziel: string | null;
  abgeschlossen: boolean;
  uebersprungen: boolean;
  ursprungId: string | null;
  aufgabe: { id: string; etappe: number; etappen: GespeicherteEtappe[] } | null;
}

/** Die nächste Etappe einer laufenden Aufgabe. */
export interface NaechsteEtappe {
  aufgabeId: string;
  /** Nummer der neuen Etappe, ab 1. */
  nr: number;
  von: number;
  /** Das Lernziel der Aufgabe. */
  lernziel: string | null;
  etappe: GespeicherteEtappe;
  vorige: GespeicherteEtappe;
}

/** Fragen, mit denen eine Kette beginnt. Schleifen hängen an ihnen. */
const KETTENANFANG: readonly FrageArt[] = ["lernzielfrage", "aufgabe", "abfrage"];

/**
 * Die nächste Etappe, wenn die Person gerade eine Etappe beendet hat: Die letzte Kette ist eine Etappe, die nicht die
 * letzte ihrer Aufgabe ist, und sie ist abgeschlossen, also richtig beantwortet oder beim zweiten Ausgang, oder die
 * Person hat sie übersprungen. null sonst. `offen`: die Art der Frage, auf die die Person gerade einging.
 */
export function naechsteEtappe(versuche: readonly Etappenlage[], offen: FrageArt): NaechsteEtappe | null {
  if (offen !== "aufgabe" && offen !== "schleife" && offen !== "zweiter_ausgang") return null;
  const anfang = versuche.findLast((v) => KETTENANFANG.includes(v.art));
  const a = anfang?.aufgabe;
  if (!anfang || anfang.art !== "aufgabe" || !a) return null;
  const zuletzt = versuche.findLast((v) => v.id === anfang.id || v.ursprungId === anfang.id);
  if (!anfang.abgeschlossen && !zuletzt?.uebersprungen) return null;
  const etappe = a.etappen[a.etappe];
  const vorige = a.etappen[a.etappe - 1];
  if (!etappe || !vorige) return null;
  return { aufgabeId: a.id, nr: a.etappe + 1, von: a.etappen.length, lernziel: anfang.lernziel, etappe, vorige };
}

/**
 * Den Stand aus der Aufgabe bestimmt die schwächste Etappe (03-lernablauf.md, Punkt 6, Annahme vom Nutzer nicht
 * bestätigt). `staende`: der Stand am Ende jeder bewerteten Etappe. null: keine Etappe wurde bewertet.
 */
export function schwaechsterStand(staende: readonly Stand[]): Stand | null {
  return staende.reduce<Stand | null>((s, x) => (s === null || STAND_RANG[x] < STAND_RANG[s] ? x : s), null);
}
