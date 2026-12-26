import { tool } from "ai";
import { z } from "zod";
import type { Arbeitsschritt } from "../../shared/schemas";

// Die zwei Werkzeuge des Lehrmodells, "Suche" und "Seiten lesen" (ADR 0002 und ADR 0004, Ergänzungen vom 09.12.2026).
// Beide stehen in jeder Anfrage, Name, Beschreibung und Schema immer gleich: Die Werkzeugliste steht vor dem
// Systemprompt, eine wechselnde Liste machte den Cache der Regeln ungültig. Ob das Modell sie nutzen darf, steuert
// `tool_choice` (01-architektur.md, Abschnitt Caching). Ausführen lässt sie der Auftrag, siehe `Werkzeuge`.

/** Höchstens so viele Treffer gibt die Suche zurück. Gleich wie für die Person, siehe suche.ts. */
export const SUCHTREFFER_HOECHSTENS = 10;

/**
 * So viele Zeichen Text liefert "Seiten lesen" pro Aufruf, mindestens eine Seite. Startwert aus LearnHarness
 * (`pdf_extract`), vom Gründer nicht einzeln bestätigt (Ticket 411).
 */
export const ZEICHEN_PRO_AUFRUF = 24_000;

/** Eingabe von "Seiten lesen", Seiten ab 1, `bis` eingeschlossen. */
export interface SeitenWahl {
  dokument: string;
  von: number;
  bis: number;
}

/** Was ein Werkzeug zurückgibt: Text für das Modell und den Arbeitsschritt, wie die Person ihn sieht (Ticket 77). */
export interface Werkzeugergebnis {
  text: string;
  schritt: Arbeitsschritt;
}

/**
 * Was die Werkzeuge im Auftrag ausführt. Beide geben Text für das Modell zurück, nur aus Material der Person.
 * Fehlt `werkzeuge` im Auftrag, sind sie gesperrt.
 */
export interface Werkzeuge {
  suche: (anfrage: string) => Promise<Werkzeugergebnis>;
  seitenLesen: (wahl: SeitenWahl) => Promise<Werkzeugergebnis>;
}

const SUCHE = `Sucht im Material der Person nach Wörtern und gibt die besten Stellen zurück, höchstens ${String(SUCHTREFFER_HOECHSTENS)}, die beste zuerst. Jede Stelle steht hinter ihrer Marke wie [D1 S. 33 Z4-5], darunter die Trefferzeilen mit je einer Nachbarzeile davor und danach, jede hinter ihrer Nummer. Die Nummern sind dieselben wie bei "seiten_lesen". In Transkripten steht statt der Zeilen der Text um das gefundene Wort.
Nutze sie, wenn das Inhaltsverzeichnis nicht zeigt, auf welcher Seite steht, was du brauchst.
Die Suche findet Wortformen und Teile von Wörtern: "insuffizienz" findet "Herzinsuffizienz". Synonyme findet sie nicht. Suche darum nach Fachbegriffen, wie sie im Material stehen, nicht nach ganzen Fragen. Findet "Herzschwäche" nichts, versuche "Herzinsuffizienz".
Belege mit den Zeilen eines Treffers direkt, die Marke steht schon da. Lies die Seite mit "seiten_lesen" nur, wenn du mehr von ihr brauchst, und bei Transkripten vor dem Belegen.`;

const SEITEN_LESEN = `Liest Seiten eines Dokuments aus dem Material der Person, so viele Seiten des Bereichs, wie in ${String(ZEICHEN_PRO_AUFRUF)} Zeichen passen, mindestens eine. Reicht das nicht für den ganzen Bereich, nennt die Antwort die Seite, ab der du weiterliest. Gibt den Text jeder Seite hinter ihrer Marke wie [D1 S. 33] zurück, jede Zeile hinter ihrer Nummer wie Z2, bei Seiten mit Bildern dazu eine Beschreibung der Bilder.
Belege eine Aussage nur mit Zeilen einer Seite, die du gelesen hast.`;

/**
 * Die Werkzeuge im Format des AI SDK. Ohne `ausfuehren` lehnt jeder Aufruf ab, das Modell bekommt einen Fehler.
 * Jeder ausgeführte Aufruf geht als Arbeitsschritt an `beiSchritt`.
 */
export function werkzeugListe(ausfuehren: Werkzeuge | undefined, beiSchritt: (schritt: Arbeitsschritt) => Promise<void>) {
  const gesperrt = () =>
    Promise.reject(new Error("Gesperrt: Das ganze Material steht schon im Tag <material>. Antworte ohne Werkzeug."));
  const melden = async (ergebnis: Promise<Werkzeugergebnis>) => {
    const { text, schritt } = await ergebnis;
    await beiSchritt(schritt);
    return text;
  };
  return {
    suche: tool({
      description: SUCHE,
      inputSchema: z.object({
        anfrage: z.string().min(1).describe('Ein oder mehrere Suchwörter, etwa "Digoxin Wirkung".'),
      }),
      execute: ({ anfrage }) => (ausfuehren ? melden(ausfuehren.suche(anfrage)) : gesperrt()),
    }),
    seiten_lesen: tool({
      description: SEITEN_LESEN,
      inputSchema: z.object({
        dokument: z.string().describe("Kürzel des Dokuments, wie im Inhaltsverzeichnis, etwa D1."),
        von: z.number().int().positive().describe("Erste Seite, ab 1."),
        bis: z.number().int().positive().describe("Letzte Seite, eingeschlossen."),
      }),
      execute: (wahl) => (ausfuehren ? melden(ausfuehren.seitenLesen(wahl)) : gesperrt()),
    }),
  };
}
