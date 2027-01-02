// Ticket 611: Wann die Desktop-App ans Lernen erinnert, mit welchem Text und was sie sich dafür merkt. Ohne Electron, die
// Mitteilung selbst zeigt haupt.ts. Den Start zur gewählten Zeit plant eine Datei je System, siehe
// aufgabe-windows.ts und aufgabe-mac.ts.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UHRZEIT, type Erinnerung } from "../../src/shared/erinnerung";
import { alsTag, LERNSTAND_DATEI, type Lernstand } from "../dienst/lernstand-datei";

/** Mit diesem Argument startet das Betriebssystem Turned zum Erinnern. */
export const ERINNERN = "--erinnern";

/** Legt den täglichen Start in einem Betriebssystem an und entfernt ihn. */
export interface Aufgabe {
  /** Legt sie an oder ersetzt sie. Wirft, wenn das System sie nicht annimmt. */
  setzen: (uhrzeit: string) => Promise<void>;
  entfernen: () => Promise<void>;
  vorhanden: () => Promise<boolean>;
  /** Nur auf dem Mac: ob sie eine andere Kopie von Turned startet (Ticket 795). */
  zeigtWoanders?: () => boolean;
}

/** Für einen Pfad in der XML-Datei einer Aufgabe. */
export const alsXmlText = (wert: string) => wert.replace(/[&<>"]/g, (z) => `&#${String(z.charCodeAt(0))};`);

/** Dazu, was Turned sich merkt: der Tag und der Text der letzten Mitteilung und wann es zuletzt geprüft hat. */
export interface Merkzettel extends Erinnerung {
  zuletztAm: string | null;
  zuletztText: number | null;
  geprueft: string | null;
}

const datei = (daten: string) => join(daten, "erinnerung.json");

function jsonLesen(pfad: string): Record<string, unknown> {
  try {
    const wert: unknown = JSON.parse(readFileSync(pfad, "utf8"));
    return typeof wert === "object" && wert !== null ? (wert as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Fehlt die Datei oder ein Wert, gilt der Standard: aus, 12:00 Uhr. */
export function merkzettelLesen(daten: string): Merkzettel {
  const { an, uhrzeit, zuletztAm, zuletztText, geprueft } = jsonLesen(datei(daten));
  return {
    an: an === true,
    uhrzeit: typeof uhrzeit === "string" && UHRZEIT.test(uhrzeit) ? uhrzeit : "12:00",
    zuletztAm: typeof zuletztAm === "string" ? zuletztAm : null,
    zuletztText: typeof zuletztText === "number" ? zuletztText : null,
    geprueft: typeof geprueft === "string" ? geprueft : null,
  };
}

export function merkzettelSchreiben(daten: string, zettel: Merkzettel): void {
  writeFileSync(`${datei(daten)}.neu`, JSON.stringify(zettel));
  renameSync(`${datei(daten)}.neu`, datei(daten));
}

/** Was der Dienst zuletzt hinterlegt hat. Ohne Datei gilt das Lernzeitziel als offen. */
export function lernstandLesen(daten: string): Lernstand {
  const { zielErreichtBis, sprache } = jsonLesen(join(daten, LERNSTAND_DATEI));
  return { zielErreichtBis: typeof zielErreichtBis === "string" ? zielErreichtBis : null, sprache: sprache === "de" || sprache === "en" ? sprache : null };
}

/** Höchstens einmal am Tag, nur bei offenem Lernzeitziel, nie während einer Session. */
export function sollErinnern(lage: Pick<Merkzettel, "an" | "zuletztAm"> & Pick<Lernstand, "zielErreichtBis"> & { sessionOffen: boolean; jetzt: Date }): boolean {
  const heute = alsTag(lage.jetzt);
  return lage.an && !lage.sessionOffen && lage.zuletztAm !== heute && (lage.zielErreichtBis === null || lage.zielErreichtBis < heute);
}

/** Ob die gewählte Uhrzeit seit der letzten Prüfung vorbeikam, heute oder an einem früheren Tag. */
export function istFaellig({ uhrzeit, geprueft }: Pick<Merkzettel, "uhrzeit" | "geprueft">, jetzt: Date): boolean {
  const [stunde, minute] = uhrzeit.split(":").map(Number);
  const zeitpunkt = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate(), stunde, minute);
  if (zeitpunkt > jetzt) zeitpunkt.setDate(zeitpunkt.getDate() - 1);
  return geprueft === null || new Date(geprueft) < zeitpunkt;
}

/** Irgendein Text, nur nicht der letzte. `zufall` liegt zwischen 0 und 1, ohne die 1. */
export function textWaehlen(anzahl: number, zuletzt: number | null, zufall = Math.random()): number {
  if (zuletzt === null || zuletzt < 0 || zuletzt >= anzahl) return Math.floor(zufall * anzahl);
  const n = Math.floor(zufall * (anzahl - 1));
  return n < zuletzt ? n : n + 1;
}

/**
 * Die Texte sprechen Gründe und Gefühle an. Jeder ist für sich verständlich, lädt zum Lernen ein und nennt keine
 * Lerninhalte. Liste vom Gründer durchgesehen (28.12.2026), nur der letzte Text ist noch nicht bestätigt, siehe Ticket 611.
 */
export const ERINNERUNGSTEXTE: Record<"de" | "en", readonly string[]> = {
  de: [
    "Keine Lust zu lernen? Fang mit einer Frage an. Danach darfst du aufhören.",
    "Nervös wegen der Prüfung? Lieber eine Frage mit Turny als eine Stunde grübeln.",
    "Angst, etwas nicht zu wissen? Bei Turny ist Falschliegen erlaubt.",
    "Länger nicht gelernt? Turny ist nicht böse. Eine Frage zum Wiedereinstieg?",
    "Du wolltest später lernen? Turny findet, jetzt klingt fast wie später.",
    "Gerade langweilig? Turny hat eine Frage für dich.",
    "Heute Abend stolz auf dich sein? Fünf Minuten lernen sind ein Anfang.",
    "Turny vermisst dich. Kommst du kurz lernen?",
    "Fünf Minuten zum Lernen? Turny nimmt auch vier.",
    "Viel los heute? Eine einzige Frage reicht schon.",
  ],
  en: [
    "Don’t feel like studying? Start with one question. After that, you may stop.",
    "Nervous about the exam? Better one question with Turny than an hour of worrying.",
    "Afraid of not knowing something? With Turny, wrong answers are allowed.",
    "Haven’t studied for a while? Turny isn’t mad. One question to get back into it?",
    "You wanted to study later? Turny thinks now sounds almost like later.",
    "Bored right now? Turny has a question for you.",
    "Want to be proud of yourself tonight? Five minutes of studying is a start.",
    "Turny misses you. Coming over to study for a bit?",
    "Five minutes to study? Turny would take four.",
    "Busy day? A single question is enough.",
  ],
};
