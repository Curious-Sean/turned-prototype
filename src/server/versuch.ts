import { and, arrayContains, asc, desc, eq, gt, inArray, isNull, lt, notInArray, or } from "drizzle-orm";
import { gefestigtNachfuehren } from "./gefestigt";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bewertungspunkt, hinweis, lernziel, nachricht, person, ueberspringen, versuch } from "./db/schema";
import { schwaechsterStand, type GespeicherteEtappe } from "./aufgabe";
import type { Bewertung, Folgen } from "./bewertung";
import type { Verratsurteil } from "./entscheider";
import { weiterNachBewertung, type Weiter } from "./hinweise";
import { konzepteFesthalten, konzepteNachBewertung, type Ort } from "./konzept";
import type { Format, GepruefterPunkt, Mangel } from "./fragepruefung";
import {
  frageArtSchema,
  sicherheitSchema,
  type Denkstufe,
  type Ergebnis,
  type FrageArt,
  type VersuchArt,
  type Frageformat,
  type FrageEigenschaft,
  type HinweisKategorie,
  type Pruefergebnis,
  type Sicherheit,
  type UeberspringGrund,
  type Stand,
  type Urteil,
  type Urteilsquelle,
} from "../shared/schemas";

// Versuche einer Session, Ticket 15 und 16. Siehe 02-datenmodell.md, Tabellen versuch und bewertungspunkt. Ein Versuch
// entsteht, sobald Turny eine Frage stellt, mit den Bewertungspunkten. Die Antwort mit Sicherheit hält der Code fest,
// sobald die Person antwortet, vor jeder Bewertung. Die Bewertung setzt danach Urteile, Ergebnis, Stand und XP.
// Ticket 17: Eine Lernzielfrage und ihre Free-Recall-Schleifen bilden eine Kette. Jede Schleife ist ein eigener
// Versuch mit den offenen Bewertungspunkten der Frage davor und den Hinweisen, mit denen sie beginnt.

/** Die Arten im Ablauf eines Schritts, die einen Versuch anlegen. Eine Vermutung ohne Ergebnis und ohne Stand. */
export const ARTEN_MIT_VERSUCH: readonly FrageArt[] = ["vermutung", "lernzielfrage", "schleife", "abfrage", "aufgabe"];

/**
 * Die Arten mit Bewertungspunkten. Hinweise gibt es nur zu Lernzielfrage, Etappe einer Aufgabe und Schleife, die
 * Abfrage ist ohne Hilfe.
 */
export const ARTEN_MIT_PUNKTEN: readonly VersuchArt[] = ["lernzielfrage", "schleife", "abfrage", "aufgabe"];

/** Versuche im Seitenzweig der Zwischenfrage (Ticket 26). Das Hauptgespräch, seine Zählung und Steuerung sehen sie nie. */
export const ARTEN_IM_SEITENZWEIG: readonly VersuchArt[] = ["zwischenfrage", "karteikarte"];

export interface Bewertungspunkt {
  nr: number;
  wortlaut: string;
  /** Fundstelle: Dokument mit Seite oder Zeitmarke. Alle leer heisst unbelegt. */
  dokumentId: string | null;
  seite: number | null;
  zeitmarke: string | null;
  /** Ticket 400: die Marken der Fundstelle nach der ersten. */
  weitereBelege: WeitererBeleg[];
  pruefergebnis: Pruefergebnis;
  /** Leer, bis Turny die Antwort beurteilt hat. */
  urteil: Urteil | null;
  /** Bei Urteil falsch: die falsche Aussage der Person im Wortlaut. */
  aussage: string | null;
  /** Bei Urteil falsch: Turnys Vermutung, woher der Fehler kommt. */
  ursache: string | null;
  /** Wer das Urteil fällte, Jev oder das Lehrmodell (Ticket 91). Leer ohne Urteil. */
  urteilVon: Urteilsquelle | null;
  /** Bei einem Urteil von Jev die Wahrscheinlichkeit seiner Wahl. */
  urteilWahrscheinlichkeit: number | null;
  /** Das Konzept des Punkts. */
  konzeptId: string | null;
}

/** Ein Hinweis zu einem Versuch. `nr` zählt in der Kette ab 1. */
export interface Hinweis {
  kategorie: HinweisKategorie;
  wortlaut: string;
  nr: number;
  angefordert: boolean;
}

export interface Versuch {
  id: string;
  /** Leer, wenn das Aufräumen den Plan der Session löschte und der Versuch blieb (Ticket 198). */
  schrittId: string | null;
  art: FrageArt;
  frage: string;
  /** Kurznummer des Lernziels, etwa L2. */
  lernziel: string | null;
  /** Denkstufe der Frage. Leer bei einer Vermutung. */
  denkstufe: Denkstufe | null;
  eigenschaften: FrageEigenschaft[];
  anlaeufe: number;
  maengel: Mangel[];
  antwort: string | null;
  sicherheit: Sicherheit | null;
  beantwortet: boolean;
  antwortzeitMs: number | null;
  /** Die Nachricht der Person mit der Antwort. */
  antwortNachrichtId: string | null;
  /** Leer, bis Turny die Antwort bewertet hat, und bei einer Vermutung. */
  ergebnis: Ergebnis | null;
  /** Stand des Lernziels nach dem Versuch. */
  stand: Stand | null;
  xp: number | null;
  loesungGemeldet: boolean;
  /** Bei einer Schleife die Lernzielfrage der Kette. */
  ursprungId: string | null;
  /** Die Kette ist zu Ende, die Person sieht die Bewertungspunkte. */
  abgeschlossen: boolean;
  /** Ticket 23: genau ein Format. Bei Multiple Choice die Optionen, die richtige und die gewählte, ab 0. */
  format: Frageformat;
  optionen: string[];
  richtigeOption: number | null;
  option: number | null;
  /** Ticket 23: Die Person hat die Frage übersprungen. Sie zählt nicht als Versuch. */
  uebersprungen: boolean;
  /** Ticket 24: die Skizze, mit der die Person antwortete. null: keine. */
  skizzeId: string | null;
  /** Ticket 37: Die Person hat bei eingeschaltetem Countdown nach seinem Ablauf geantwortet. Die XP sind halbiert. */
  zeitAbgelaufen: boolean;
  punkte: Bewertungspunkt[];
  hinweise: Hinweis[];
  /** Ticket 85: bei einer Etappe ihre Aufgabe, ihre Nummer ab 1 und alle Etappen der Aufgabe. Sonst null. */
  aufgabe: { id: string; etappe: number; etappen: GespeicherteEtappe[] } | null;
  /** Ticket 109: bei einer Schleife, ob Turnys Antwort mit dieser Frage die Lösung verriet, und wer urteilte. Sonst null. */
  verrat: Verratsurteil | null;
}

/** Eine neue Frage, wie der Ablauf sie stellt. Bewertungspunkte nur bei einer Lernzielfrage. */
export interface NeueFrage {
  personId: string;
  sessionId: string;
  schrittId: string;
  /** Ticket 86: `zwischenfrage` für eine vorausgeschriebene Abfrage im Seitenzweig, bis zur Antwort unbeantwortet. */
  art: VersuchArt;
  frage: string;
  lernzielId?: string | null;
  denkstufe?: Denkstufe | null;
  eigenschaften?: FrageEigenschaft[];
  anlaeufe?: number;
  maengel?: Mangel[];
  /** Bei einer Schleife die Lernzielfrage der Kette. */
  ursprungId?: string | null;
  /** Die Bewertungspunkte, die Fundstelle mit der ID des Dokuments statt seines Kürzels. */
  punkte?: NeuerPunkt[];
  /** Ticket 23. Fehlt es, ist die Frage Free Recall. */
  format?: Format;
  /** Ticket 85: bei einer Etappe ihre Aufgabe und Nummer. `etappen` nur an Etappe 1: alle Etappen der Aufgabe. */
  aufgabe?: { id: string; etappe: number; etappen?: GespeicherteEtappe[] };
  /** Ticket 109: bei einer Schleife das Urteil, ob Turnys Antwort mit dieser Frage die Lösung verriet. */
  verrat?: Verratsurteil;
}

/** Ticket 400: eine weitere Marke der Fundstelle eines Bewertungspunkts. */
export interface WeitererBeleg {
  dokumentId: string;
  seite: number | null;
  zeitmarke: string | null;
}

/** Ein Bewertungspunkt einer neuen Frage. */
export interface NeuerPunkt {
  wortlaut: string;
  dokumentId: string | null;
  seite: number | null;
  zeitmarke: string | null;
  /** Ticket 400: die Marken nach der ersten. Fehlt bei Punkten mit einer Marke. */
  weitereBelege?: WeitererBeleg[];
  pruefergebnis: Pruefergebnis;
  konzeptId: string | null;
}

/**
 * Ein geprüfter Punkt als neuer Punkt. `dokumente`: Kürzel und ID der Dokumente der Session. `konzeptId` hat der
 * Aufrufer nachgeschlagen. Ticket 400: Marken nach der ersten kommen unter `weitereBelege`, ohne Marken auf unbekannte Dokumente.
 */
function neuerPunkt(p: GepruefterPunkt, dokumente: { kurz: string; id: string }[], konzeptId: string | null): NeuerPunkt {
  const idVon = (kurz: string) => dokumente.find((d) => d.kurz === kurz)?.id ?? null;
  const weitere = p.belege.slice(1).flatMap((b): WeitererBeleg[] => {
    const dokumentId = idVon(b.dokument);
    return dokumentId === null ? [] : [{ dokumentId, seite: b.seite, zeitmarke: b.zeitmarke }];
  });
  return {
    wortlaut: p.wortlaut,
    dokumentId: p.beleg ? idVon(p.beleg.dokument) : null,
    seite: p.beleg?.seite ?? null,
    zeitmarke: p.beleg?.zeitmarke ?? null,
    ...(weitere.length > 0 ? { weitereBelege: weitere } : {}),
    pruefergebnis: p.pruefergebnis,
    konzeptId,
  };
}

/** Die geprüften Punkte einer Frage, bereit zum Speichern. Ihre Konzepte legt der Code am Ort an, wenn sie fehlen. */
export async function punkteAnlegen(
  tx: AppDb,
  ort: Ort,
  punkte: GepruefterPunkt[],
  dokumente: { kurz: string; id: string }[],
): Promise<NeuerPunkt[]> {
  const konzepte = await konzepteFesthalten(
    tx,
    ort,
    punkte.map((p) => p.konzept).filter((k) => k !== null),
  );
  return punkte.map((p) => neuerPunkt(p, dokumente, p.konzept === null ? null : (konzepte.get(p.konzept) ?? null)));
}

/** Legt den Versuch zu einer gestellten Frage an, mit seinen Bewertungspunkten. Gibt seine ID zurück. */
export async function frageFesthalten(tx: AppDb, neu: NeueFrage): Promise<string> {
  const [v] = await tx
    .insert(versuch)
    .values({
      personId: neu.personId,
      sessionId: neu.sessionId,
      schrittId: neu.schrittId,
      art: neu.art,
      frage: neu.frage,
      lernzielId: neu.lernzielId ?? null,
      denkstufe: neu.denkstufe ?? null,
      eigenschaften: neu.eigenschaften ?? [],
      anlaeufe: neu.anlaeufe ?? 1,
      maengel: neu.maengel ?? [],
      ursprungId: neu.ursprungId ?? null,
      ...(neu.verrat ? { verraten: neu.verrat.verraten, verratVon: neu.verrat.von, verratWahrscheinlichkeit: neu.verrat.wahrscheinlichkeit } : {}),
      ...(neu.aufgabe ? { aufgabeId: neu.aufgabe.id, etappe: neu.aufgabe.etappe, etappen: neu.aufgabe.etappen ?? null } : {}),
      ...(neu.format?.art === "multiple_choice"
        ? { format: "multiple_choice" as const, optionen: neu.format.optionen, richtigeOption: neu.format.richtig }
        : {}),
    })
    .returning({ id: versuch.id });
  if (!v) throw new Error("Versuch nicht gespeichert");
  const punkte = neu.punkte ?? [];
  if (punkte.length === 0) return v.id;
  await tx.insert(bewertungspunkt).values(punkte.map((p, i) => ({ ...p, personId: neu.personId, versuchId: v.id, nr: i + 1 })));
  return v.id;
}

/** Ein beantworteter Versuch, wie die Bewertung ihn braucht. */
export interface Beantwortet {
  id: string;
  art: FrageArt;
  frage: string;
  lernzielId: string | null;
  /** Der Wortlaut der Bewertungspunkte, nach Nummer. Leer bei einer Vermutung. */
  punkte: string[];
  /** Die Lernzielfrage der Kette: bei einer Schleife ihr Ursprung, sonst der Versuch selbst. */
  kette: string;
  /** So viele Hinweise bekam die Person in der Kette bis zu dieser Antwort. */
  hinweise: number;
  /** Ob ein Punkt der Kette vor dieser Antwort schon vorhanden war. */
  vorherVorhanden: boolean;
  /** Ticket 84: die Art der Frage, mit der die Kette begann. */
  frageArt: VersuchArt;
  /** Ticket 84: Turny hat im Schritt vor der Frage den Inhalt erklärt, siehe `erklaertVorDerFrage`. */
  erklaert: boolean;
  /** Nur bei Multiple Choice: die Optionen, die richtige und die gewählte, ab 0. Die Antwort ist dann der Denkweg. */
  mc?: { optionen: string[]; richtig: number; gewaehlt: number | null };
}

/**
 * Die letzte offene Frage im Schritt mit Versuch. null: keine, etwa bei einer Probefrage. Eine im Voraus geschriebene
 * Zwischenfrage (Ticket 86) ist nie die offene Frage des Gesprächs.
 */
async function offenerVersuch(tx: AppDb, schrittId: string) {
  const [offen] = await tx
    .select({
      id: versuch.id,
      personId: versuch.personId,
      gestelltAm: versuch.gestelltAm,
      art: versuch.art,
      frage: versuch.frage,
      lernzielId: versuch.lernzielId,
      ursprungId: versuch.ursprungId,
      format: versuch.format,
      optionen: versuch.optionen,
      richtigeOption: versuch.richtigeOption,
    })
    .from(versuch)
    .where(and(eq(versuch.schrittId, schrittId), isNull(versuch.beantwortetAm), notInArray(versuch.art, [...ARTEN_IM_SEITENZWEIG])))
    .orderBy(desc(versuch.gestelltAm))
    .limit(1);
  return offen ?? null;
}

/**
 * Ticket 110: Nach einem Gespräch zur Abweichung steht die offene Frage wieder da. Ihre Antwortzeit zählt ab jetzt, so
 * läuft der Countdown nicht über das Gespräch hinweg ab.
 */
export async function offeneFrageNeuStellen(tx: AppDb, schrittId: string, jetzt = new Date()): Promise<void> {
  const offen = await offenerVersuch(tx, schrittId);
  if (offen) await tx.update(versuch).set({ gestelltAm: jetzt }).where(eq(versuch.id, offen.id));
}

/**
 * Ticket 110: Eine leichtere Frage ersetzt die offene Frage (03-lernablauf.md, "Abweichung"). Der offene Versuch bekommt
 * ihren Wortlaut und, wenn `mitPunkten` gesetzt ist, ihre Denkstufe, Eigenschaften, ihr Format und ihre
 * Bewertungspunkte. Es entsteht kein zweiter Versuch: Die ersetzte Frage zählt weder als Versuch noch als übersprungen.
 * Ohne offenen Versuch, etwa bei einer Probefrage, geschieht nichts.
 */
export async function offeneFrageErsetzen(
  tx: AppDb,
  schrittId: string,
  neu: { frage: string; mitPunkten?: { denkstufe: Denkstufe | null; eigenschaften: FrageEigenschaft[]; format: Format; punkte: NeuerPunkt[]; maengel: Mangel[] } },
  jetzt = new Date(),
): Promise<void> {
  const offen = await offenerVersuch(tx, schrittId);
  if (!offen) return;
  const m = neu.mitPunkten;
  await tx
    .update(versuch)
    .set({
      frage: neu.frage,
      gestelltAm: jetzt,
      ...(m
        ? {
            denkstufe: m.denkstufe,
            eigenschaften: m.eigenschaften,
            maengel: m.maengel,
            ...(m.format.art === "multiple_choice"
              ? { format: "multiple_choice" as const, optionen: m.format.optionen, richtigeOption: m.format.richtig }
              : { format: "free_recall" as const, optionen: [], richtigeOption: null }),
          }
        : {}),
    })
    .where(eq(versuch.id, offen.id));
  if (!m) return;
  await tx.delete(bewertungspunkt).where(eq(bewertungspunkt.versuchId, offen.id));
  if (m.punkte.length > 0) {
    await tx.insert(bewertungspunkt).values(m.punkte.map((p, i) => ({ ...p, personId: offen.personId, versuchId: offen.id, nr: i + 1 })));
  }
}

/** Ticket 110: der offene Versuch des Schritts, soweit die leichtere Frage ihn kennen muss. null: keiner. */
export async function offenerVersuchKurz(tx: AppDb, schrittId: string): Promise<{ lernzielId: string | null; punkte: string[] } | null> {
  const offen = await offenerVersuch(tx, schrittId);
  if (!offen) return null;
  const punkte = await tx
    .select({ wortlaut: bewertungspunkt.wortlaut })
    .from(bewertungspunkt)
    .where(eq(bewertungspunkt.versuchId, offen.id))
    .orderBy(asc(bewertungspunkt.nr));
  return { lernzielId: offen.lernzielId, punkte: punkte.map((p) => p.wortlaut) };
}

/**
 * Ticket 23: Ob `option` zur offenen Frage passt. Eine Option gibt es nur bei Multiple Choice und nur unter ihren
 * Optionen. Ticket 122: Multiple Choice verlangt eine Option. Ohne Option geht nur "Weiss nicht", also `sicherheit`
 * null, und zählt dann als falsch.
 */
export async function optionPasst(tx: AppDb, schrittId: string, option: number | null, sicherheit: Sicherheit | null): Promise<boolean> {
  const offen = await offenerVersuch(tx, schrittId);
  if (option === null) return offen?.format !== "multiple_choice" || sicherheit === null;
  return offen?.format === "multiple_choice" && option < offen.optionen.length;
}

/**
 * Hält die Antwort auf die offene Frage des Schritts fest, mit Sicherheit, Antwortzeit und der Nachricht, in der sie
 * steht. Ohne offenen Versuch, etwa bei einer Probefrage, geschieht nichts und das Ergebnis ist null.
 */
export async function antwortFesthalten(
  tx: AppDb,
  schrittId: string,
  antwort: { text: string; sicherheit: Sicherheit | null; nachrichtId: string; option?: number | null; skizzeId?: string | null },
  jetzt = new Date(),
): Promise<Beantwortet | null> {
  const offen = await offenerVersuch(tx, schrittId);
  if (!offen) return null;
  const mc =
    offen.format === "multiple_choice" && offen.richtigeOption !== null
      ? { optionen: offen.optionen, richtig: offen.richtigeOption, gewaehlt: antwort.option ?? null }
      : undefined;
  const antwortzeitMs = Math.max(0, jetzt.getTime() - offen.gestelltAm.getTime());
  // Ticket 37: Der Countdown gilt für Fragen mit XP, gemessen ab dem Stellen der Frage wie die Antwortzeit.
  const [zeit] = await tx
    .select({ countdown: person.countdown, sekunden: person.countdownSekunden })
    .from(person)
    .where(eq(person.id, offen.personId));
  const zeitAbgelaufen =
    ARTEN_MIT_PUNKTEN.includes(offen.art) && zeit?.countdown === true && antwortzeitMs > zeit.sekunden * 1000;
  await tx
    .update(versuch)
    .set({
      antwort: antwort.text,
      sicherheit: antwort.sicherheit,
      antwortNachrichtId: antwort.nachrichtId,
      beantwortetAm: jetzt,
      antwortzeitMs,
      zeitAbgelaufen,
      ...(mc ? { option: mc.gewaehlt } : {}),
      ...(antwort.skizzeId ? { skizzeId: antwort.skizzeId } : {}),
    })
    .where(eq(versuch.id, offen.id));
  const punkte = await tx
    .select({ wortlaut: bewertungspunkt.wortlaut })
    .from(bewertungspunkt)
    .where(eq(bewertungspunkt.versuchId, offen.id))
    .orderBy(asc(bewertungspunkt.nr));
  const kette = offen.ursprungId ?? offen.id;
  const glieder = await ketteLesen(tx, kette);
  const wurzel = glieder[0] ?? { art: offen.art, schrittId, gestelltAm: offen.gestelltAm };
  const vorher = glieder.filter((v) => v.id !== offen.id).map((v) => v.id);
  const vorherVorhanden =
    vorher.length > 0 &&
    (
      await tx
        .select({ id: bewertungspunkt.id })
        .from(bewertungspunkt)
        .where(and(inArray(bewertungspunkt.versuchId, vorher), eq(bewertungspunkt.urteil, "vorhanden")))
        .limit(1)
    ).length > 0;
  return {
    id: offen.id,
    art: frageArtSchema.parse(offen.art),
    frage: offen.frage,
    lernzielId: offen.lernzielId,
    punkte: punkte.map((p) => p.wortlaut),
    kette,
    hinweise: (await hinweiseDerKette(tx, kette)).length,
    vorherVorhanden,
    frageArt: wurzel.art,
    erklaert: await erklaertVorDerFrage(tx, wurzel),
    ...(mc ? { mc } : {}),
  };
}

/**
 * Ticket 84: Hat Turny im Schritt den Inhalt erklärt, bevor er die Frage stellte? Erklärt heisst: Eine Nachricht von
 * Turny im Schritt endet mit der Bitte um Wiedergabe der Erklärung (Art "erklaerung"). Wählt die Person danach beim
 * Überspringen "Kann ich schon", gilt die Erklärung nicht mehr: Die neue Frage ist der kurze Abruf ohne Hilfe, den
 * 03-lernablauf.md unter "Überspringen" vorsieht, und zählt als späterer Abruf.
 */
async function erklaertVorDerFrage(tx: AppDb, frage: { schrittId: string | null; gestelltAm: Date }): Promise<boolean> {
  // Ticket 198: Ohne Schritt hat das Aufräumen den Plan gelöscht; eine offene Frage gibt es dort nicht mehr.
  if (frage.schrittId === null) return false;
  const [erklaerung] = await tx
    .select({ zeitpunkt: nachricht.zeitpunkt })
    .from(nachricht)
    .where(
      and(
        eq(nachricht.schrittId, frage.schrittId),
        eq(nachricht.rolle, "turny"),
        eq(nachricht.art, "erklaerung"),
        lt(nachricht.zeitpunkt, frage.gestelltAm),
      ),
    )
    .orderBy(desc(nachricht.zeitpunkt))
    .limit(1);
  if (!erklaerung) return false;
  const kannIchSchon = await tx
    .select({ id: ueberspringen.id })
    .from(ueberspringen)
    .innerJoin(nachricht, eq(nachricht.id, ueberspringen.nachrichtId))
    .where(
      and(
        eq(nachricht.schrittId, frage.schrittId),
        arrayContains(ueberspringen.gruende, ["kann_ich_schon"]),
        gt(nachricht.zeitpunkt, erklaerung.zeitpunkt),
        lt(nachricht.zeitpunkt, frage.gestelltAm),
      ),
    )
    .limit(1);
  return kannIchSchon.length === 0;
}

/** Die Versuche einer Kette, ältester zuerst. */
function ketteLesen(tx: AppDb, kette: string) {
  return tx
    .select()
    .from(versuch)
    .where(or(eq(versuch.id, kette), eq(versuch.ursprungId, kette)))
    .orderBy(asc(versuch.gestelltAm), asc(versuch.id));
}

/** Die Hinweise einer Kette mit dem Versuch, zu dem sie gehören, nach Nummer. */
async function hinweiseDerKette(tx: AppDb, kette: string) {
  const ids = (await ketteLesen(tx, kette)).map((v) => v.id);
  return tx.select().from(hinweis).where(inArray(hinweis.versuchId, ids)).orderBy(asc(hinweis.nr));
}

export function punkteLesen(tx: AppDb, versuchId: string) {
  return tx.select().from(bewertungspunkt).where(eq(bewertungspunkt.versuchId, versuchId)).orderBy(asc(bewertungspunkt.nr));
}

/** Ein Hinweis, den Turny gab, an der Frage, zu der die Person ihn bekam. */
export interface NeuerHinweis {
  personId: string;
  versuchId: string;
  kette: string;
  nachrichtId: string;
  kategorie: HinweisKategorie;
  wortlaut: string;
  angefordert: boolean;
}

export async function hinweisFesthalten(tx: AppDb, h: NeuerHinweis): Promise<void> {
  const bisher = await hinweiseDerKette(tx, h.kette);
  await tx.insert(hinweis).values({
    personId: h.personId,
    versuchId: h.versuchId,
    nachrichtId: h.nachrichtId,
    kategorie: h.kategorie,
    wortlaut: h.wortlaut,
    nr: bisher.length + 1,
    angefordert: h.angefordert,
  });
}

/** Die Hinweise einer Session für das Gespräch: Nachricht und Kategorie. */
export async function hinweiseDerSession(tx: AppDb, sessionId: string): Promise<{ nachrichtId: string; kategorie: HinweisKategorie }[]> {
  return tx
    .select({ nachrichtId: hinweis.nachrichtId, kategorie: hinweis.kategorie })
    .from(hinweis)
    .innerJoin(versuch, eq(versuch.id, hinweis.versuchId))
    .where(eq(versuch.sessionId, sessionId))
    .orderBy(asc(versuch.gestelltAm), asc(hinweis.nr));
}

/** Was nach einer festgehaltenen Bewertung kommt, mit den offenen Punkten für Schleife oder zweiten Ausgang. */
export interface NachBewertung {
  weiter: Weiter;
  /** Die Punkte, die noch nicht sitzen. Alle, wenn ein richtiges Ergebnis auf ganz falscher Begründung steht. */
  offen: NeuerPunkt[];
  /** Der Wortlaut der Punkte, nach denen die Frage nicht fragte (Ticket 89, "Frage zu eng"). */
  zuEng: string[];
}

/**
 * Hält die Bewertung am Versuch fest: das Urteil an jedem Bewertungspunkt, Ergebnis, Stand und XP am Versuch, den Stand
 * an Lernziel und Konzepten (GLOSSARY.md, "Stand"). Danach entscheidet die Kette, was folgt. Ist sie zu Ende, sieht die
 * Person die Bewertungspunkte. Beim zweiten Ausgang hat sie die Lösung gesagt bekommen: Stand gesagt.
 */
export async function bewertungFesthalten(
  tx: AppDb,
  v: { id: string; lernzielId: string | null; kette: string; sicherheit: Sicherheit | null },
  b: Bewertung,
  /** Jevs Urteil über den Fortschritt dieser Schleifenantwort (Ticket 20). null: Der Code leitet ihn aus den Punkten ab. */
  fortschritt: boolean | null = null,
  /** Ticket 121: ob die Antwort ein eigener Versuch war. null: unbekannt, sie gilt als Versuch. */
  eigenerVersuch: boolean | null = null,
): Promise<NachBewertung> {
  if (fortschritt !== null || eigenerVersuch !== null) {
    await tx
      .update(versuch)
      .set({ ...(fortschritt === null ? {} : { fortschritt }), ...(eigenerVersuch === null ? {} : { eigenerVersuch }) })
      .where(eq(versuch.id, v.id));
  }
  for (const p of b.punkte) {
    await tx
      .update(bewertungspunkt)
      .set({ urteil: p.urteil, aussage: p.aussage, ursache: p.ursache, urteilVon: p.von, urteilWahrscheinlichkeit: p.wahrscheinlichkeit })
      .where(and(eq(bewertungspunkt.versuchId, v.id), eq(bewertungspunkt.nr, p.nr)));
  }
  const kette = await ketteLesen(tx, v.kette);
  const hinweise = await hinweiseDerKette(tx, v.kette);
  const glieder = [];
  for (const g of kette) {
    if (g.ergebnis === null && g.id !== v.id) continue;
    const punkte = (await punkteLesen(tx, g.id)).map((p) => ({ wortlaut: p.wortlaut, urteil: p.urteil }));
    glieder.push({
      ergebnis: g.id === v.id ? b.ergebnis : (g.ergebnis ?? b.ergebnis),
      punkte,
      hinweise: hinweise.filter((h) => h.versuchId === g.id).map((h) => h.kategorie),
      zuEng: g.id === v.id && b.punkte.some((p) => p.nichtGefragt),
      ...(g.fortschritt === null ? {} : { fortschritt: g.fortschritt }),
      ...(g.eigenerVersuch === null ? {} : { eigenerVersuch: g.eigenerVersuch }),
    });
  }
  // Ticket 86: Auf eine Abfrage folgt keine Schleife. Die Kette endet mit dieser Antwort, wie sie auch ausfällt.
  const weiter: Weiter = kette[0]?.art === "abfrage" ? { art: "fertig" } : weiterNachBewertung(glieder);
  // Ticket 109: Hat Turny in dieser Kette die Lösung verraten, folgt der Stand dem zweiten Ausgang, auch nach einer
  // richtigen Wiedergabe.
  const gesagt = weiter.art === "zweiter_ausgang" || kette.some((g) => g.verraten === true);
  const { stand, xp: volleXp } = gesagt ? { stand: "told" as const, xp: GESAGT_XP } : b;
  // Ticket 37: Nach Ablauf des Countdowns zählt die Antwort halb, aufgerundet wie im Mockup.
  const [zeit] = await tx.select({ abgelaufen: versuch.zeitAbgelaufen }).from(versuch).where(eq(versuch.id, v.id));
  const xp = zeit?.abgelaufen ? Math.ceil(volleXp / 2) : volleXp;
  await tx.update(versuch).set({ ergebnis: b.ergebnis, standDanach: stand, xp }).where(eq(versuch.id, v.id));
  // Ticket 84: "Ohne Hilfe sofort" senkt nie einen Stand "ohne Hilfe später", Ticket 271 nie "gefestigt". Der Versuch
  // behält seinen Stand und sein XP.
  // Ticket 85: Bei einer Aufgabe setzt erst das Ende der letzten Etappe den Stand des Lernziels, den der schwächsten.
  const wurzel = kette[0];
  const lernzielStand =
    wurzel?.art === "aufgabe" && wurzel.aufgabeId !== null
      ? weiter.art === "fertig" || weiter.art === "zweiter_ausgang"
        ? await standDerAufgabe(tx, wurzel.aufgabeId, wurzel.etappe)
        : null
      : stand;
  if (v.lernzielId !== null && lernzielStand !== null) {
    await tx
      .update(lernziel)
      .set({ stand: lernzielStand })
      .where(and(eq(lernziel.id, v.lernzielId), ...(lernzielStand === "unaided_now" ? [notInArray(lernziel.stand, ["unaided", "retained"])] : [])));
  }
  await konzepteNachBewertung(tx, { versuchId: v.id, stand, sicherheit: v.sicherheit, fehlvorstellung: b.fehlvorstellung });
  if (weiter.art === "fertig" || weiter.art === "zweiter_ausgang") {
    await tx
      .update(versuch)
      .set({ abgeschlossen: true })
      .where(or(eq(versuch.id, v.kette), eq(versuch.ursprungId, v.kette)));
  }
  if (v.lernzielId !== null) await gefestigtNachfuehren(tx, v.lernzielId);
  const punkte = await punkteLesen(tx, v.id);
  const nichtVorhanden = punkte.filter((p) => p.urteil !== "vorhanden");
  const offen = (nichtVorhanden.length > 0 ? nichtVorhanden : punkte).map(
    (p): NeuerPunkt => ({
      wortlaut: p.wortlaut,
      dokumentId: p.dokumentId,
      seite: p.seite,
      zeitmarke: p.zeitmarke,
      weitereBelege: p.weitereBelege,
      pruefergebnis: p.pruefergebnis,
      konzeptId: p.konzeptId,
    }),
  );
  const zuEng = b.punkte.filter((p) => p.nichtGefragt).flatMap((p) => punkte.find((q) => q.nr === p.nr)?.wortlaut ?? []);
  return { weiter, offen, zuEng };
}

/**
 * Ticket 156: Hält eine Selbstbewertung am Versuch fest, ohne Modell. `urteile`: bei einer Abfrage pro Bewertungspunkt
 * abgehakt (vorhanden) oder nicht (fehlt), bei einer Karteikarte leer. Setzt Ergebnis, Stand und XP am Versuch, den Stand
 * an Lernziel und Konzepten wie `bewertungFesthalten`. Eine Schleife folgt nie, der Versuch ist abgeschlossen.
 */
export async function selbstbewertungFesthalten(
  tx: AppDb,
  v: { id: string; lernzielId: string | null; sicherheit: Sicherheit | null },
  folgen: Folgen,
  urteile: Urteil[] = [],
): Promise<void> {
  for (const [i, urteil] of urteile.entries()) {
    await tx
      .update(bewertungspunkt)
      .set({ urteil })
      .where(and(eq(bewertungspunkt.versuchId, v.id), eq(bewertungspunkt.nr, i + 1)));
  }
  await tx
    .update(versuch)
    .set({ ergebnis: folgen.ergebnis, standDanach: folgen.stand, xp: folgen.xp, abgeschlossen: true })
    .where(eq(versuch.id, v.id));
  if (v.lernzielId !== null) {
    await tx.update(lernziel).set({ stand: folgen.stand }).where(eq(lernziel.id, v.lernzielId));
    await gefestigtNachfuehren(tx, v.lernzielId);
  }
  await konzepteNachBewertung(tx, { versuchId: v.id, stand: folgen.stand, sicherheit: v.sicherheit, fehlvorstellung: false });
}

/**
 * Ticket 85: Der Stand aus der Aufgabe, sobald die Etappe `etappe` endet. Ist es nicht die letzte, null. Sonst der
 * schwächste Stand, mit dem eine Etappe endete. Eine übersprungene Etappe hat keinen.
 */
async function standDerAufgabe(tx: AppDb, aufgabeId: string, etappe: number | null): Promise<Stand | null> {
  const anfaenge = await tx
    .select({ id: versuch.id, etappen: versuch.etappen })
    .from(versuch)
    .where(eq(versuch.aufgabeId, aufgabeId));
  const zahl = anfaenge.find((a) => a.etappen !== null)?.etappen?.length ?? 0;
  if (etappe !== zahl) return null;
  const ids = anfaenge.map((a) => a.id);
  const glieder = await tx
    .select({ id: versuch.id, ursprungId: versuch.ursprungId, stand: versuch.standDanach })
    .from(versuch)
    .where(or(inArray(versuch.id, ids), inArray(versuch.ursprungId, ids)))
    .orderBy(asc(versuch.gestelltAm), asc(versuch.id));
  const staende = ids.flatMap((id) => {
    const s = glieder.filter((g) => (g.id === id || g.ursprungId === id) && g.stand !== null).at(-1)?.stand;
    return s ? [s] : [];
  });
  return schwaechsterStand(staende);
}

/** XP für den Stand gesagt, 03-lernablauf.md, "XP". */
const GESAGT_XP = 1;

/**
 * Ticket 109: Turnys Schleifenantwort auf den bewerteten Versuch `v` verriet die Lösung auch im zweiten Anlauf. Der Turn
 * zählt als "gesagt" statt als Hinweis, der Stand folgt dem zweiten Ausgang (06-offene-punkte.md, Vorschlag vom
 * 11.12.2026): gesagt mit seinen XP, am Versuch, am Lernziel und an den Konzepten seiner Punkte. Die Kette läuft weiter.
 */
export async function alsGesagtFesthalten(tx: AppDb, v: { id: string; lernzielId: string | null }): Promise<void> {
  const [zeile] = await tx.select({ abgelaufen: versuch.zeitAbgelaufen, ursprungId: versuch.ursprungId }).from(versuch).where(eq(versuch.id, v.id));
  const xp = zeile?.abgelaufen ? Math.ceil(GESAGT_XP / 2) : GESAGT_XP;
  await tx.update(versuch).set({ standDanach: "told", xp }).where(eq(versuch.id, v.id));
  // Ticket 85: Bei einer Aufgabe setzt erst das Ende der letzten Etappe den Stand des Lernziels, siehe bewertungFesthalten.
  const [wurzel] = await tx.select({ aufgabeId: versuch.aufgabeId }).from(versuch).where(eq(versuch.id, zeile?.ursprungId ?? v.id));
  if (v.lernzielId !== null && wurzel?.aufgabeId == null) await tx.update(lernziel).set({ stand: "told" }).where(eq(lernziel.id, v.lernzielId));
  await konzepteNachBewertung(tx, { versuchId: v.id, stand: "told", sicherheit: null, fehlvorstellung: false });
}

/**
 * Die Person meldet "Lösung scheint falsch" (03-lernablauf.md). Erst wenn der Versuch abgeschlossen ist, sieht sie die
 * Lösung und kann sie melden. Die erneute Quellenprüfung der Punkte kommt mit Ticket 21.
 */
export async function loesungMelden(tx: AppDb, versuchId: string): Promise<"gemeldet" | "offen" | "nicht_gefunden"> {
  const [v] = await tx.select({ abgeschlossen: versuch.abgeschlossen }).from(versuch).where(eq(versuch.id, versuchId));
  if (!v) return "nicht_gefunden";
  if (!v.abgeschlossen) return "offen";
  await tx.update(versuch).set({ loesungGemeldet: true }).where(eq(versuch.id, versuchId));
  return "gemeldet";
}

/** Eine übersprungene Frage, wie die Person sie abschickte (Ticket 23). */
export interface Uebersprungen {
  art: FrageArt;
  gruende: UeberspringGrund[];
  /** Ein anderer Grund im Wortlaut der Person. Leer: keiner. */
  anderer: string;
  versuchId: string | null;
}

/**
 * Ticket 23: Die Person überspringt die offene Frage des Schritts. Die Gründe bleiben gespeichert (Leitfrage 1). Hat die
 * Frage einen Versuch, gilt er als erledigt ohne Antwort: Er zählt nicht als Versuch, und die nächste Antwort gehört zur
 * nächsten Frage.
 */
export async function ueberspringenFesthalten(
  tx: AppDb,
  neu: { personId: string; sessionId: string; schrittId: string; nachrichtId: string; art: FrageArt; gruende: UeberspringGrund[]; anderer: string },
  jetzt = new Date(),
): Promise<void> {
  const offen = await offenerVersuch(tx, neu.schrittId);
  if (offen) await tx.update(versuch).set({ beantwortetAm: jetzt }).where(eq(versuch.id, offen.id));
  await tx.insert(ueberspringen).values({
    personId: neu.personId,
    sessionId: neu.sessionId,
    versuchId: offen?.id ?? null,
    nachrichtId: neu.nachrichtId,
    art: neu.art,
    gruende: neu.gruende,
    anderer: neu.anderer,
  });
}

/** Die Versuche einer Session im Hauptgespräch, ältester zuerst, mit ihren Bewertungspunkten. */
export function versucheLesen(db: Datenbank, personId: string, sessionId: string): Promise<Versuch[]> {
  return alsPerson(db, personId, (tx) => versucheIn(tx, sessionId));
}

/** Wie `versucheLesen`, in einer laufenden Transaktion. */
export async function versucheIn(tx: AppDb, sessionId: string): Promise<Versuch[]> {
  const zeilen = await tx
    .select({ v: versuch, lernzielNr: lernziel.nr })
    .from(versuch)
    .leftJoin(lernziel, eq(lernziel.id, versuch.lernzielId))
    .where(and(eq(versuch.sessionId, sessionId), notInArray(versuch.art, [...ARTEN_IM_SEITENZWEIG])))
    .orderBy(asc(versuch.gestelltAm), asc(versuch.id));
  const punkte =
    zeilen.length === 0
      ? []
      : await tx
          .select()
          .from(bewertungspunkt)
          .where(
            inArray(
              bewertungspunkt.versuchId,
              zeilen.map((z) => z.v.id),
            ),
          )
          .orderBy(asc(bewertungspunkt.nr));
  const uebersprungen = new Set(
    zeilen.length === 0
      ? []
      : (
          await tx
            .select({ versuchId: ueberspringen.versuchId })
            .from(ueberspringen)
            .where(eq(ueberspringen.sessionId, sessionId))
        ).map((z) => z.versuchId),
  );
  const hinweise =
    zeilen.length === 0
      ? []
      : await tx
          .select()
          .from(hinweis)
          .where(
            inArray(
              hinweis.versuchId,
              zeilen.map((z) => z.v.id),
            ),
          )
          .orderBy(asc(hinweis.nr));
  // Ticket 85: Die Etappen einer Aufgabe stehen nur an Etappe 1.
  const etappenJe = new Map(zeilen.flatMap(({ v }) => (v.aufgabeId !== null && v.etappen !== null ? [[v.aufgabeId, v.etappen] as const] : [])));
  return zeilen.map(({ v, lernzielNr }) => ({
    id: v.id,
    schrittId: v.schrittId,
    art: frageArtSchema.parse(v.art),
    frage: v.frage,
    lernziel: lernzielNr === null ? null : `L${String(lernzielNr)}`,
    denkstufe: v.denkstufe,
    eigenschaften: v.eigenschaften,
    anlaeufe: v.anlaeufe,
    maengel: v.maengel,
    antwort: v.antwort,
    sicherheit: sicherheitSchema.nullable().parse(v.sicherheit),
    beantwortet: v.beantwortetAm !== null,
    antwortzeitMs: v.antwortzeitMs,
    antwortNachrichtId: v.antwortNachrichtId,
    ergebnis: v.ergebnis,
    stand: v.standDanach,
    xp: v.xp,
    loesungGemeldet: v.loesungGemeldet,
    ursprungId: v.ursprungId,
    abgeschlossen: v.abgeschlossen,
    format: v.format,
    optionen: v.optionen,
    richtigeOption: v.richtigeOption,
    option: v.option,
    uebersprungen: uebersprungen.has(v.id),
    skizzeId: v.skizzeId,
    zeitAbgelaufen: v.zeitAbgelaufen,
    hinweise: hinweise
      .filter((h) => h.versuchId === v.id)
      .map((h) => ({ kategorie: h.kategorie, wortlaut: h.wortlaut, nr: h.nr, angefordert: h.angefordert })),
    aufgabe:
      v.aufgabeId !== null && v.etappe !== null ? { id: v.aufgabeId, etappe: v.etappe, etappen: etappenJe.get(v.aufgabeId) ?? [] } : null,
    verrat: v.verraten === null || v.verratVon === null ? null : { verraten: v.verraten, von: v.verratVon, wahrscheinlichkeit: v.verratWahrscheinlichkeit },
    punkte: punkte
      .filter((p) => p.versuchId === v.id)
      .map((p) => ({
        nr: p.nr,
        wortlaut: p.wortlaut,
        dokumentId: p.dokumentId,
        seite: p.seite,
        zeitmarke: p.zeitmarke,
        weitereBelege: p.weitereBelege,
        pruefergebnis: p.pruefergebnis,
        urteil: p.urteil,
        aussage: p.aussage,
        ursache: p.ursache,
        urteilVon: p.urteilVon,
        urteilWahrscheinlichkeit: p.urteilWahrscheinlichkeit,
        konzeptId: p.konzeptId,
      })),
  }));
}
