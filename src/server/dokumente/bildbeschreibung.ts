import { dateiseite, originalseite, type Seitenlage } from "../../shared/seitenbereich";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";
import { bildbeschreibung, leserwahl, person } from "../db/schema";
import { FormFehler, KeineBilder, KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway } from "../gateway";
import type { Kostenlimit } from "../gateway/kostenlimit";
import type { Jev, Wahlfrage } from "../jev";
import { bildartSchema, type Bildart, type Leser } from "../../shared/schemas";
import { seitenAlsBilder, type EingeleseneSeite } from "./material";
import type { MistralLeser } from "./mistral-ocr";

/**
 * Regeln für das günstige Modell zu einer Seite mit eigenem Bild (Ticket 69). Es wählt, was mit dem Bild geschieht,
 * und schreibt den Text dazu in einem Aufruf. Die Arten und ihre Grenzen hat der Gründer am 11.12.2026 festgelegt.
 */
export const REGELN_BILDSEITE = `Du liest eine Seite aus dem Lernmaterial einer Medizinstudentin oder eines Medizinstudenten: das Bild der Seite und ihren Text.
Ein Lehrmodell lehrt später mit dem Text der Seite und mit deiner Antwort. Es sieht das Bild nie, deine Antwort ersetzt ihm also das Bild.

Wähl zuerst die Art:
- "nichts_noetig": Das Bild ist reine Deko, etwa Farbbalken, Hintergrund oder Logo auf einer Kapitelfolie. Im Zweifel beschreibst du.
- "beschreibung": Das Bild trägt Inhalt, der im Text der Seite fehlt: Foto, Schema, Zeichnung, Kurve.
- "abschrift": Der Inhalt des Bilds ist vor allem Text: Tabelle, Flussdiagramm mit Text, gescannte Seite, Handschrift.

Eine Beschreibung gibt das Bild wieder wie ein Protokoll:
- den Bildtyp, etwa EKG, Röntgenbild, Schema, Tabelle oder Diagramm
- jede Beschriftung im Wortlaut, zusammen mit dem, worauf sie zeigt
- Achsen mit Grösse und Einheit, Pfeile mit Anfang und Ende, Abläufe in ihrer Reihenfolge
Schreib sie in der Sprache der Seite, höchstens 250 Wörter, als Fliesstext ohne Überschrift.

Eine Abschrift gibt den Text im Bild wörtlich wieder, in seiner Sprache, und hält die Struktur fest:
- Zeilen und Spalten als Markdown-Tabelle
- eine Reihenfolge als nummerierte Liste
- eine Verzweigung als eingerückte Liste, vor jedem Ast seine Bedingung wie "YES" oder "NO" und wohin er führt
Jede Zahl steht mit ihrer Einheit bei der Massnahme oder Schwelle, zu der sie gehört. Was du nicht lesen kannst, markierst du mit [unleserlich]. Reine Zeichnung, etwa Werte auf einem gezeichneten Monitor, gehört nicht in die Abschrift.

Fertig bist du, wenn jedes lesbare Element des Bildes vorkommt. Halte dich an das, was sichtbar ist: Deuten, erklären, bewerten und ergänzen wird das Lehrmodell.

Antworte mit JSON: {"art": "<Art>", "text": "<Beschreibung oder Abschrift>"}. Bei "nichts_noetig" ist "text" leer.`;

/**
 * Ticket 343: Die Frage an Jev, welcher Leser eine gemeldete Seite liest. Anweisung und Beschreibung von "keines" aus
 * dem Probelauf in Ticket 259 (264 Seiten), an dem der Gründer die Schwelle 0.95 festlegte. "mistral" vereint die
 * Optionen "dokumentleser", "raster" und "struktur" der Probeläufe, weil Docling erst in Stufe 2 kommt.
 */
export const LESERFRAGE: Wahlfrage = {
  anweisung: "Welches Werkzeug braucht `bild` zusätzlich zum gesetzten Text?",
  optionen: {
    keines: "Die Seite besteht aus gesetztem Text, dazu höchstens Logo, Banner oder Farbflächen.",
    mistral:
      "Der übrige Inhalt ist vor allem Text: Tabelle, Text in einem Screenshot, Algorithmus oder Flussdiagramm mit Wörtern, Schema mit vielen Beschriftungen, Formular, gescannte oder handgeschriebene Seite.",
    bildmodell:
      "Der übrige Inhalt ist vor allem bildlich: Foto, Histologie, Röntgenbild, anatomische Zeichnung, Kurve, Abbildung mit wenigen Beschriftungen.",
  },
};

/**
 * Ticket 345: die Frage an Jev mit dem Satz der Person, welche Bilder für sie Lerninhalt sind. Der Satz hängt nur an der
 * Beschreibung von "bildmodell", im Wortlaut des Probelaufs "eigene Kriterien" in Ticket 259: Dort wirkte er nur an
 * dieser Stelle, in der Anweisung kaum. Ohne Satz die Frage unverändert.
 */
export function leserfrageMit(bildkriterium: string): Wahlfrage {
  const satz = bildkriterium.trim();
  if (satz === "") return LESERFRAGE;
  return {
    ...LESERFRAGE,
    optionen: { ...LESERFRAGE.optionen, bildmodell: `${LESERFRAGE.optionen.bildmodell} Dazu nach Regel der Person: ${satz}` },
  };
}

/** "keines" gilt erst ab dieser Wahrscheinlichkeit, entschieden am 21.12.2026 vom Gründer (Ticket 259). */
export const SCHWELLE_KEIN_LESER = 0.95;

/**
 * Der Leser aus Jevs Wahrscheinlichkeiten: "keines" ab `SCHWELLE_KEIN_LESER`, sonst der wahrscheinlichere von
 * "mistral" und "bildmodell", bei Gleichstand "bildmodell".
 */
function leserAus(w: Record<string, number>): Leser {
  if ((w.keines ?? 0) >= SCHWELLE_KEIN_LESER) return "keines";
  return (w.mistral ?? 0) > (w.bildmodell ?? 0) ? "mistral" : "bildmodell";
}

/** Der Teil von Jev, den die Wahl des Lesers braucht. */
export interface Leserwahl {
  jev: Jev;
  /** Ticket 344: liest die Seiten mit Wahl "mistral". Ohne Angabe liest sie das günstige Modell. */
  mistral?: MistralLeser | null;
  kostenlimit: Kostenlimit | null;
  jetzt?: () => Date;
}

/**
 * Lässt Jev den Leser einer gemeldeten Seite aus ihrem Bild wählen. Ohne Jev, bei erreichtem Kostenlimit (nur über den
 * Schlüssel von turned) oder bei einem Ausfall gilt "bildmodell" ohne Wahrscheinlichkeiten. Wirft nie.
 */
async function leserWaehlen(
  wahl: Leserwahl | null,
  personId: string,
  png: Uint8Array,
  frage: Wahlfrage,
): Promise<{ leser: Leser; wahrscheinlichkeiten: Record<string, number> | null }> {
  const ohne = { leser: "bildmodell" as const, wahrscheinlichkeiten: null };
  if (wahl === null) return ohne;
  const { jev, kostenlimit, jetzt = () => new Date() } = wahl;
  try {
    const eigener = await jev.eigener(personId);
    if (!eigener && !(await jev.eingerichtet())) return ohne;
    if (!eigener && kostenlimit && (await kostenlimit.pruefen(personId, jetzt())).erreicht) return ohne;
    const { wahrscheinlichkeiten } = await jev.bildWaehlen(png, frage, { personId, sessionId: null });
    return { leser: leserAus(wahrscheinlichkeiten), wahrscheinlichkeiten };
  } catch (fehler) {
    console.warn(`Jev fiel bei der Wahl des Lesers aus, es gilt bildmodell: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
    return ohne;
  }
}

/** Die Antwort in fester Form. Beschreibung und Abschrift brauchen Text. */
const antwortSchema = z
  .object({ art: bildartSchema, text: z.string() })
  .refine((a) => a.art === "nichts_noetig" || a.text.trim() !== "", { error: "Beschreibung und Abschrift brauchen Text" });

/**
 * Regeln für die freie Beschreibung aus Ticket 08, nur noch, wenn das Modell zweimal ohne feste Form antwortet
 * (Ticket 69). Die Beschreibung ersetzt dem Lehrmodell das Bild, das es selbst nie sieht (ADR 0004, Ergänzung vom
 * 09.12.2026). Sie soll darum wiedergeben, nicht deuten.
 */
export const REGELN_BILDBESCHREIBUNG = `Du beschreibst eine Seite aus dem Lernmaterial einer Medizinstudentin oder eines Medizinstudenten.
Ein Lehrmodell lehrt später mit deiner Beschreibung. Es sieht das Bild nie, den Text der Seite bekommt es getrennt.
Deine Beschreibung ersetzt ihm also das Bild. Den Text der Seite findest du in der Nachricht.

Gib das Bild wieder wie ein Protokoll:
- den Bildtyp, etwa EKG, Röntgenbild, Schema, Tabelle oder Diagramm
- jede Beschriftung im Wortlaut, zusammen mit dem, worauf sie zeigt
- Achsen mit Grösse und Einheit, Pfeile mit Anfang und Ende, Abläufe in ihrer Reihenfolge, Tabellen mit Zeilen und Spalten

Fertig bist du, wenn jedes lesbare Element des Bildes vorkommt. Reichen die Wörter nicht, kommt zuerst, was nur im Bild steht und im Text der Seite fehlt.

Halte dich an das, was sichtbar ist. Was du nicht lesen kannst, nennst du unleserlich. Deuten, erklären und bewerten wird das Lehrmodell.

Schreib in der Sprache der Seite, höchstens 250 Wörter, als Fliesstext ohne Überschrift.`;

/** Was der Worker zum Beschreiben eines eingelesenen PDFs braucht. */
export interface Beschreibauftrag {
  personId: string;
  dokumentId: string;
  /** Die PDF-Datei. */
  daten: Uint8Array;
  /** Alle eingelesenen Seiten. Jev und das Modell sehen nur die gemeldeten (`meldegruende`, Ticket 342). */
  seiten: EingeleseneSeite[];
  /**
   * Welche Seiten des Originals die Datei enthält (Tickets 66 und 629). `seiten` zählen wie das Original, die Datei ab 1.
   * Ohne Angabe das ganze PDF.
   */
  lage?: Seitenlage;
}

/**
 * Lässt für jede gemeldete Seite zuerst Jev den Leser wählen und speichert die Wahl (Ticket 343). Seiten mit "keines"
 * gehen an kein Modell. Seiten mit "mistral" liest Mistral OCR in einem Aufruf für das ganze Dokument (Ticket 344), ihr
 * Markdown mit den Annotationen der Bilder steht als Abschrift. Ohne Mistral-Schlüssel, bei erreichtem Kostenlimit, bei
 * einem Ausfall von Mistral oder für eine Seite, zu der Mistral keinen Text liefert, liest das günstige Modell.
 * Das günstige Modell liest jede seiner Seiten einmal und speichert pro Seite die Art seiner Antwort,
 * bei Beschreibung und Abschrift mit Text. Antwortet es zweimal ohne feste Form, beschreibt es die Seite frei nach
 * `REGELN_BILDBESCHREIBUNG`, gespeichert als Beschreibung. Jeder Aufruf geht über das Gateway und zählt dort in
 * `tokenverbrauch` mit Zweck "bildbeschreibung". Scheitert eine Seite, bleibt sie ohne Zeile, die übrigen laufen
 * weiter. Ist das Kostenlimit der Person erreicht, ist kein Schlüssel eingerichtet oder liest das Modell keine Bilder (Ticket 264), hört sie auf. Wirft nie: Der Seitentext ist schon gespeichert und
 * bleibt nutzbar.
 */
export async function bilderBeschreiben(
  { db, gateway, leser = null }: { db: Datenbank; gateway: Gateway; leser?: Leserwahl | null },
  { personId, dokumentId, daten, seiten, lage = { ersteSeite: 1 } }: Beschreibauftrag,
): Promise<void> {
  /** Die Seite der Datei zu einer Seite im Original. `seiten` hat eine Zeile je Seite der Datei. */
  const inDateiZu = (nr: number) => dateiseite({ ...lage, seitenzahl: seiten.length }, nr) ?? 0;
  const markiert = new Map(seiten.filter((s) => s.meldegruende.length > 0).map((s) => [s.nr, s]));
  if (markiert.size === 0) return;
  const frage = leser === null ? LESERFRAGE : leserfrageMit(await bildkriteriumLesen(db, personId));
  const mistral = leser?.mistral ?? null;
  /** Seiten mit Wahl "mistral", mit ihrem Bild für den Fall, dass doch das günstige Modell liest. */
  const fuerMistral: { nr: number; png: Uint8Array }[] = [];
  /** Liest eine Seite mit dem günstigen Modell. Falsch: Der Worker hört auf. */
  const guenstigLesen = async (nr: number, png: Uint8Array): Promise<boolean> => {
    try {
      const gelesen = await bildseiteLesen(gateway, personId, markiert.get(nr)?.text ?? "", png);
      if (gelesen !== null) {
        await alsPerson(db, personId, (tx) => tx.insert(bildbeschreibung).values({ personId, dokumentId, nr, ...gelesen }));
      }
    } catch (fehler) {
      if (fehler instanceof KostenlimitErreicht || fehler instanceof KeinSchluessel || fehler instanceof KeineBilder) {
        console.error(`Bildbeschreibung für Dokument ${dokumentId} abgebrochen:`, fehler.message);
        return false;
      }
      console.error(`Bildbeschreibung für Seite ${String(nr)} von Dokument ${dokumentId} gescheitert:`, fehler);
    }
    return true;
  };
  try {
    for await (const { nr: inDatei, png } of seitenAlsBilder(daten, [...markiert.keys()].map(inDateiZu))) {
      const nr = originalseite(lage, inDatei);
      try {
        const gewaehlt = await leserWaehlen(leser, personId, png, frage);
        await alsPerson(db, personId, (tx) => tx.insert(leserwahl).values({ personId, dokumentId, nr, ...gewaehlt }));
        if (gewaehlt.leser === "keines") continue;
        if (gewaehlt.leser === "mistral" && mistral !== null) {
          fuerMistral.push({ nr, png });
          continue;
        }
      } catch (fehler) {
        console.error(`Leserwahl für Seite ${String(nr)} von Dokument ${dokumentId} gescheitert:`, fehler);
        continue;
      }
      if (!(await guenstigLesen(nr, png))) return;
    }
  } catch (fehler) {
    console.error(`Seiten von Dokument ${dokumentId} nicht gerendert:`, fehler);
  }
  if (mistral === null || fuerMistral.length === 0) return;

  let gelesen: Map<number, string> | null = null;
  try {
    gelesen = await mistral.lesen(personId, daten, fuerMistral.map(({ nr }) => inDateiZu(nr)));
  } catch (fehler) {
    console.error(`Mistral für Dokument ${dokumentId} gescheitert, es liest das günstige Modell:`, fehler instanceof Error ? fehler.message : fehler);
  }
  for (const { nr, png } of fuerMistral) {
    const text = gelesen?.get(inDateiZu(nr));
    if (text === undefined) {
      if (!(await guenstigLesen(nr, png))) return;
      continue;
    }
    try {
      await alsPerson(db, personId, (tx) => tx.insert(bildbeschreibung).values({ personId, dokumentId, nr, art: "abschrift", text }));
    } catch (fehler) {
      console.error(`Abschrift von Mistral für Seite ${String(nr)} von Dokument ${dokumentId} nicht gespeichert:`, fehler);
    }
  }
}

/** Der Satz der Person zu ihren Bildern (Ticket 345), leer, wenn sie keinen hat oder das Lesen scheitert. Wirft nie. */
async function bildkriteriumLesen(db: Datenbank, personId: string): Promise<string> {
  try {
    const [p] = await alsPerson(db, personId, (tx) =>
      tx.select({ bildkriterium: person.bildkriterium }).from(person).where(eq(person.id, personId)),
    );
    return p?.bildkriterium ?? "";
  } catch (fehler) {
    console.warn(`Satz zu den Bildern nicht gelesen, Jev fragt ohne: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
    return "";
  }
}

/**
 * Lässt das günstige Modell eine Seite lesen, aus ihrem Bild `png` und ihrem Text. Gibt Art und Text zurück, so wie sie in
 * `bildbeschreibung` stehen. Null: Auch die freie Beschreibung blieb leer. Fehler des Aufrufs wirft sie weiter.
 */
export async function bildseiteLesen(
  gateway: Gateway,
  personId: string,
  seitentext: string,
  png: Uint8Array,
): Promise<{ art: Bildart; text: string | null } | null> {
  try {
    const { art, text } = await gateway.geformt(auftrag(personId, seitentext, png, REGELN_BILDSEITE), antwortSchema);
    return art === "nichts_noetig" ? { art, text: null } : { art, text: text.trim() };
  } catch (fehler) {
    if (!(fehler instanceof FormFehler)) throw fehler;
  }
  const frei = await gateway.antworten(auftrag(personId, seitentext, png, REGELN_BILDBESCHREIBUNG), () => Promise.resolve());
  return frei.trim() === "" ? null : { art: "beschreibung", text: frei.trim() };
}

function auftrag(personId: string, seitentext: string, png: Uint8Array, regeln: string): Auftrag {
  const text = seitentext.trim() === "" ? "Die Seite hat keinen Text." : `Text der Seite:\n${seitentext}`;
  return {
    personId,
    zweck: "bildbeschreibung",
    regeln,
    rahmen: "",
    verlauf: [{ rolle: "person", text, bild: { png } }],
  };
}
