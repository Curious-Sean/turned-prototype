import { dateiseite, originalseite, type Seitenlage } from "../../shared/seitenbereich";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";
import { bildbeschreibung } from "../db/schema";
import { FormFehler, KeineBilder, KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway } from "../gateway";
import { bildartSchema, type Bildart } from "../../shared/schemas";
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

/**
 * So viele Bildseiten liest das Modell gleichzeitig, entschieden am 02.01.2027 vom Gründer (Ticket 798). Messungen mit 4, 8
 * und 12 über Claude Code schwankten stärker, als sie sich unterschieden.
 */
const GLEICHZEITIG = 8;

/** Was der Worker zum Beschreiben eines eingelesenen PDFs braucht. */
export interface Beschreibauftrag {
  personId: string;
  dokumentId: string;
  /** Die PDF-Datei. */
  daten: Uint8Array;
  /** Alle eingelesenen Seiten. Das Modell sieht nur die gemeldeten (`meldegruende`, Ticket 342). */
  seiten: Pick<EingeleseneSeite, "nr" | "text" | "meldegruende">[];
  /**
   * Welche Seiten des Originals die Datei enthält (Tickets 66 und 629). `seiten` zählen wie das Original, die Datei ab 1.
   * Ohne Angabe das ganze PDF.
   */
  lage?: Seitenlage;
}

/**
 * Liest jede gemeldete Seite mit dem günstigen Modell, dem Bildmodell der Person, und speichert die Art seiner Antwort, bei
 * Beschreibung und Abschrift mit Text. Antwortet es zweimal ohne feste Form, beschreibt es die Seite frei nach
 * `REGELN_BILDBESCHREIBUNG`, gespeichert als Beschreibung. Jeder Aufruf geht über das Gateway und zählt dort in
 * `tokenverbrauch` mit Zweck "bildbeschreibung".
 * Ticket 693: Hat die Person "Mistral liest Bildseiten" eingeschaltet, liest zuerst Mistral alle diese Seiten in einem
 * Aufruf, ihr Markdown mit den Annotationen der Bilder steht als Abschrift. Fällt Mistral aus oder liefert zu einer Seite
 * keinen Text, liest sie das günstige Modell.
 * Seiten, die schon eine Zeile haben, liest sie nicht nochmals: So setzt ein Auftrag nach einem Neustart fort.
 * Scheitert eine Seite, bleibt sie ohne Zeile, die übrigen laufen weiter. Ist das Kostenlimit der Person erreicht, ist kein
 * Schlüssel eingerichtet oder liest das Modell keine Bilder (Ticket 264), hört sie auf, bis zu `GLEICHZEITIG` begonnene Aufrufe enden noch. Wirft nie: Der Seitentext ist schon
 * gespeichert und bleibt nutzbar.
 */
export async function bilderBeschreiben(
  { db, gateway, mistral = null }: { db: Datenbank; gateway: Gateway; mistral?: MistralLeser | null },
  { personId, dokumentId, daten, seiten, lage = { ersteSeite: 1 } }: Beschreibauftrag,
): Promise<void> {
  /** Die Seite der Datei zu einer Seite im Original. `seiten` hat eine Zeile je Seite der Datei. */
  const inDateiZu = (nr: number) => dateiseite({ ...lage, seitenzahl: seiten.length }, nr) ?? 0;
  const markiert = new Map(seiten.filter((s) => s.meldegruende.length > 0).map((s) => [s.nr, s]));
  if (markiert.size === 0) return;
  const gelesen = await alsPerson(db, personId, (tx) =>
    tx.select({ nr: bildbeschreibung.nr }).from(bildbeschreibung).where(eq(bildbeschreibung.dokumentId, dokumentId)),
  );
  for (const { nr } of gelesen) markiert.delete(nr);
  if (markiert.size === 0) return;
  const speichern = (nr: number, gelesen: { art: Bildart; text: string | null }) =>
    alsPerson(db, personId, (tx) => tx.insert(bildbeschreibung).values({ personId, dokumentId, nr, ...gelesen }));

  const offen = new Set(markiert.keys());
  try {
    const vonMistral = await mistral?.lesen(personId, daten, [...offen].map(inDateiZu));
    for (const nr of [...offen]) {
      const text = vonMistral?.get(inDateiZu(nr));
      if (text === undefined) continue;
      await speichern(nr, { art: "abschrift", text });
      offen.delete(nr);
    }
  } catch (fehler) {
    console.error(`Mistral für Dokument ${dokumentId} gescheitert, es liest das günstige Modell:`, fehler instanceof Error ? fehler.message : fehler);
  }
  if (offen.size === 0) return;

  // Alle Leser holen ihre Seiten aus demselben Strom. Hört einer auf, endet der Strom auch für die anderen.
  const bilder = seitenAlsBilder(daten, [...offen].map(inDateiZu));
  const leser = async () => {
    for await (const { nr: inDatei, png } of bilder) {
      const nr = originalseite(lage, inDatei);
      try {
        const gelesen = await bildseiteLesen(gateway, personId, markiert.get(nr)?.text ?? "", png);
        if (gelesen !== null) await speichern(nr, gelesen);
      } catch (fehler) {
        if (fehler instanceof KostenlimitErreicht || fehler instanceof KeinSchluessel || fehler instanceof KeineBilder) {
          console.error(`Bildbeschreibung für Dokument ${dokumentId} abgebrochen:`, fehler.message);
          return;
        }
        console.error(`Bildbeschreibung für Seite ${String(nr)} von Dokument ${dokumentId} gescheitert:`, fehler);
      }
    }
  };
  for (const ergebnis of await Promise.allSettled(Array.from({ length: GLEICHZEITIG }, leser))) {
    if (ergebnis.status === "rejected") console.error(`Seiten von Dokument ${dokumentId} nicht gerendert:`, ergebnis.reason);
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
    denktiefe: "tiefste",
    regeln,
    rahmen: "",
    verlauf: [{ rolle: "person", text, bild: { png } }],
  };
}
