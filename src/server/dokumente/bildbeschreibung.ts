import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";
import { bildbeschreibung } from "../db/schema";
import { FormFehler, KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway } from "../gateway";
import { bildartSchema, type Bildart, type Seite } from "../../shared/schemas";
import { seitenAlsBilder } from "./material";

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

/** Was der Worker zum Beschreiben eines eingelesenen PDFs braucht. */
export interface Beschreibauftrag {
  personId: string;
  dokumentId: string;
  /** Die PDF-Datei. */
  daten: Uint8Array;
  /** Alle eingelesenen Seiten. Ans Modell gehen nur die mit eigenem Bild (`bildlastig`). */
  seiten: Seite[];
  /**
   * Die Seitenzahl der ersten Seite der Datei im Original (Ticket 66). `seiten` zählen wie das Original, die Datei ab 1.
   * Ohne Angabe 1.
   */
  ersteSeite?: number;
}

/**
 * Lässt das günstige Modell jede Seite mit eigenem Bild einmal lesen und speichert pro Seite die Art seiner Antwort,
 * bei Beschreibung und Abschrift mit Text. Antwortet es zweimal ohne feste Form, beschreibt es die Seite frei nach
 * `REGELN_BILDBESCHREIBUNG`, gespeichert als Beschreibung. Jeder Aufruf geht über das Gateway und zählt dort in
 * `tokenverbrauch` mit Zweck "bildbeschreibung". Scheitert eine Seite, bleibt sie ohne Zeile, die übrigen laufen
 * weiter. Ist das Kostenlimit der Person erreicht oder ist kein Schlüssel eingerichtet, hört sie auf. Wirft nie: Der Seitentext ist schon gespeichert und
 * bleibt nutzbar.
 */
export async function bilderBeschreiben(
  { db, gateway }: { db: Datenbank; gateway: Gateway },
  { personId, dokumentId, daten, seiten, ersteSeite = 1 }: Beschreibauftrag,
): Promise<void> {
  const versatz = ersteSeite - 1;
  const markiert = new Map(seiten.filter((s) => s.bildlastig).map((s) => [s.nr, s]));
  if (markiert.size === 0) return;
  try {
    for await (const { nr: inDatei, png } of seitenAlsBilder(daten, [...markiert.keys()].map((nr) => nr - versatz))) {
      const nr = inDatei + versatz;
      try {
        const gelesen = await bildseiteLesen(gateway, personId, markiert.get(nr)?.text ?? "", png);
        if (gelesen === null) continue;
        await alsPerson(db, personId, (tx) => tx.insert(bildbeschreibung).values({ personId, dokumentId, nr, ...gelesen }));
      } catch (fehler) {
        if (fehler instanceof KostenlimitErreicht || fehler instanceof KeinSchluessel) {
          console.error(`Bildbeschreibung für Dokument ${dokumentId} abgebrochen:`, fehler.message);
          return;
        }
        console.error(`Bildbeschreibung für Seite ${String(nr)} von Dokument ${dokumentId} gescheitert:`, fehler);
      }
    }
  } catch (fehler) {
    console.error(`Seiten von Dokument ${dokumentId} nicht gerendert:`, fehler);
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
