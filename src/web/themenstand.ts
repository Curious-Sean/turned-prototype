import { SICHERHEITEN, type Sicherheit, type SicherheitZahl, type Stand } from "../shared/schemas";

// Themenseite, Ticket 35: wie weit das Thema ist. "Geschätzte Minuten bis alles sitzt" (04-oberflaeche.md) mit den
// Werten des Mockups (Übersicht, Themenkarte). Die Werte sind Annahmen des Mockups, nicht gemessen.

/**
 * Minuten, die ein Lernziel mit diesem Stand noch braucht. Ohne Hilfe später, gefestigt und selbst abgehakt sitzt es. Ticket 84:
 * "Ohne Hilfe sofort" fehlt im Mockup. Wie "mit Hinweis" fehlt bis "sitzt" noch ein späterer Abruf ohne Hilfe.
 */
const MINUTEN: Record<Stand, number> = { open: 15, wrong: 12, told: 10, hinted: 6, unaided_now: 6, unaided: 0, selbst: 0, retained: 0 };

/** Geschätzte Minuten, bis alle Lernziele sitzen. */
export function minutenBisAllesSitzt(ziele: { stand: Stand }[]): number {
  return ziele.reduce((summe, z) => summe + MINUTEN[z.stand], 0);
}

/**
 * Ticket 341: die Zeit bis alles sitzt mit der Anpassung der Person. Der Faktor ist das Verhältnis ihrer Zeit zur
 * Schätzung, so sinkt die angepasste Zeit mit dem Stand der Lernziele im selben Verhältnis. Solange etwas offen ist,
 * bleibt mindestens eine Minute, damit kein Haken erscheint, bevor alles sitzt.
 *
 * Ticket 431: `kontoFaktor` ist der Faktor der Einstellungen ("Zeitschätzung anpassen", Standard 1). Er gilt für jede
 * geschätzte Zeit und wirkt mit dem Faktor des Themas zusammen. Ohne Zahlen für Konto und Thema bleibt die Schätzung.
 * Reine Rechnung ohne Oberfläche, ein Aufrufer auf dem Server darf sie so nutzen.
 */
export function angepassteMinuten(geschaetzt: number, faktor: number | null, kontoFaktor = 1): number {
  if (geschaetzt <= 0 || (faktor === null && kontoFaktor === 1)) return geschaetzt;
  return Math.max(1, Math.round(geschaetzt * (faktor ?? 1) * kontoFaktor));
}

/**
 * Ticket 341: der Faktor zu den Minuten, die die Person einträgt. Ihre Minuten gleich der Schätzung: keine Anpassung.
 * Ticket 431: Die Schätzung ist die mit dem Konto-Faktor, der Themen-Faktor kommt zu ihm hinzu.
 */
export function lernzeitFaktor(minuten: number, geschaetzt: number, kontoFaktor = 1): number | null {
  return minuten === angepassteMinuten(geschaetzt, null, kontoFaktor) ? null : minuten / (geschaetzt * kontoFaktor);
}

/** Wie im Mockup: "45 min", "1 h 33 min", "1 h", sitzt alles "✓". */
export function minutenText(minuten: number): string {
  if (minuten <= 0) return "✓";
  if (minuten < 60) return `${String(minuten)} min`;
  const rest = minuten % 60;
  return `${String(Math.floor(minuten / 60))} h${rest > 0 ? ` ${String(rest)} min` : ""}`;
}

/** Unter so vielen Antworten ist eine Säule blass (03-lernablauf.md). */
const WENIG_ANTWORTEN = 5;
/** Ab so vielen Prozentpunkten Abstand zur Sicherheit gilt sie als über- oder unterschätzt, wie im Mockup. */
const SCHWELLE = 10;

export interface SicherheitSaeule {
  sicherheit: Sicherheit;
  anzahl: number;
  /** Anteil "richtig" in Prozent, gerundet. Leer ohne Antworten. */
  richtig: number | null;
  blass: boolean;
  urteil: "ueberschaetzt" | "unterschaetzt" | "passt" | null;
}

/** Die sieben Säulen der Grafik "Sicherheit gegen Ergebnis", eine pro Stufe der Sicherheit. */
export function sicherheitSaeulen(zahlen: SicherheitZahl[]): SicherheitSaeule[] {
  return SICHERHEITEN.map((sicherheit) => {
    const zahl = zahlen.find((z) => z.sicherheit === sicherheit);
    const anzahl = zahl?.anzahl ?? 0;
    const richtig = zahl && anzahl > 0 ? Math.round((zahl.richtig / anzahl) * 100) : null;
    let urteil: SicherheitSaeule["urteil"] = null;
    if (richtig !== null) {
      if (richtig <= sicherheit - SCHWELLE) urteil = "ueberschaetzt";
      else if (richtig >= sicherheit + SCHWELLE) urteil = "unterschaetzt";
      else urteil = "passt";
    }
    return { sicherheit, anzahl, richtig, blass: anzahl < WENIG_ANTWORTEN, urteil };
  });
}
