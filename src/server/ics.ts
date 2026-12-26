import type { InhaltEintrag, Sprache, Termin } from "../shared/schemas";
import { TERMINART_TEXT } from "../shared/termine";
import { uebersetzen } from "../shared/woerterbuch";

/**
 * Die Termine als ICS-Datei nach RFC 5545, dem Austauschformat für Kalender. `jetzt` ist der Zeitstempel DTSTAMP.
 * Ganztägige Termine beginnen am Datum und enden am Folgetag, beides ohne Uhrzeit (RFC 5545, 3.6.1). Spannen und
 * Zeitpunkte seit Ticket 389 siehe `zeitraum`. Uhrzeiten stehen in "floating time" (RFC 5545, 3.3.5, Form 1): ohne Z und ohne TZID,
 * der Kalender liest sie als seine Ortszeit. So ist auch die Uhrzeit gespeichert, als Ortszeit der Person ohne Zone.
 * Eine feste Zone bräuchte einen VTIMEZONE-Block und die Zone der Person, die der Server nicht kennt.
 * Die UID bleibt pro Termin gleich, so ersetzt ein erneuter Import den alten Eintrag, statt ihn zu verdoppeln.
 *
 * Ticket 108: Todos mit Datum stehen als VEVENT darin, nicht als VTODO, weil Google Kalender VTODO beim Import nicht
 * zeigt. Ein Todo ist kein Termin: Es blockiert nie Zeit, und mit Uhrzeit ist es ein Zeitpunkt ohne DTEND (RFC 5545,
 * 3.6.1: endet zur Startzeit). Erledigte bleiben darin, der Zustand steht nicht in der Datei. Entschieden nach Rückfrage
 * bei Fable. Die UID beginnt mit "todo-", so trifft sie nie die eines Termins.
 */
export function kalenderDatei(
  termine: Termin[],
  { jetzt, sprache, todos = [] }: { jetzt: Date; sprache: Sprache; todos?: InhaltEintrag[] },
): string {
  const zeilen = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Turned//Termine//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...termine.flatMap((t) => [
      "BEGIN:VEVENT",
      `UID:${t.id}@turned`,
      `DTSTAMP:${zeitstempel(jetzt)}`,
      ...zeitraum(t.datum, t.uhrzeit, t.endeDatum, t.endeUhrzeit),
      `SUMMARY:${text(t.name)}`,
      `DESCRIPTION:${text([uebersetzen(sprache, TERMINART_TEXT[t.art]), ...(t.themaName === null ? [] : [t.themaName])].join(" · "))}`,
      // Ein ganztägiger Termin blockiert keine Zeit im Kalender. Einer mit Uhrzeit schon, das ist der Standard.
      ...(t.uhrzeit === null && t.endeUhrzeit === null ? ["TRANSP:TRANSPARENT"] : []),
      "END:VEVENT",
    ]),
    // Ticket 461: Die eingeplante Zeit und die Fälligkeit sind je ein Eintrag.
    ...todos.flatMap(({ id, titel, ort, todo }) => {
      const eintrag = (uid: string, name: string, zeit: string[]) => [
        "BEGIN:VEVENT",
        `UID:${uid}@turned`,
        `DTSTAMP:${zeitstempel(jetzt)}`,
        ...zeit,
        `SUMMARY:${text(name)}`,
        `DESCRIPTION:${text([uebersetzen(sprache, "todo.art"), ...(ort === "" ? [] : [ort])].join(" · "))}`,
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      ];
      return [
        ...(todo?.anfang
          ? eintrag(`todo-${id}-eingeplant`, titel, zeitraum(todo.anfang, todo.anfangUhrzeit, todo.ende, todo.endeUhrzeit))
          : []),
        ...(todo?.faellig
          ? eintrag(`todo-${id}`, uebersetzen(sprache, "todo.faellig_titel", { titel }), zeitraum(todo.faellig, todo.uhrzeit, null, null))
          : []),
      ];
    }),
    "END:VCALENDAR",
  ];
  return zeilen.map(gefaltet).join("\r\n") + "\r\n";
}

/**
 * DTSTART und DTEND für Anfang und optional Ende. Ticket 389, entschieden nach Rückfrage bei Fable:
 * - ohne Uhrzeit und ohne Ende ganztägig, Ende am Folgetag; ganztägige Spanne bis zum Tag nach dem Enddatum.
 * - mit Uhrzeit ohne Ende ein Zeitpunkt ohne DTEND (RFC 5545, 3.6.1), für jede Art, auch den Lerntermin (Ticket 402, entschieden am 23.12.2026 vom Gründer).
 * - Spanne mit mindestens einer Uhrzeit: DTSTART und DTEND brauchen denselben Werttyp, darum gilt eine fehlende
 *   Anfangszeit als 00:00 und eine fehlende Endzeit als Ende des Tages, also 00:00 am Folgetag.
 */
function zeitraum(
  datum: string,
  uhrzeit: string | null,
  endeDatum: string | null,
  endeUhrzeit: string | null,
): string[] {
  if (endeDatum === null) {
    if (uhrzeit === null) return [`DTSTART;VALUE=DATE:${datum.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${folgetag(datum)}`];
    return [`DTSTART:${ortszeit(datum, uhrzeit, 0)}`];
  }
  if (uhrzeit === null && endeUhrzeit === null) {
    return [`DTSTART;VALUE=DATE:${datum.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${folgetag(endeDatum)}`];
  }
  return [
    `DTSTART:${ortszeit(datum, uhrzeit ?? "00:00", 0)}`,
    `DTEND:${endeUhrzeit === null ? ortszeit(endeDatum, "00:00", 24 * 60) : ortszeit(endeDatum, endeUhrzeit, 0)}`,
  ];
}

/** Zeitpunkt in UTC als JJJJMMTTThhmmssZ (RFC 5545, 3.3.5). */
function zeitstempel(zeit: Date): string {
  return zeit.toISOString().replace(/\.\d{3}/, "").replaceAll(/[-:]/g, "");
}

/**
 * `datum` (JJJJ-MM-TT) um `uhrzeit` (hh:mm) plus `minuten` als JJJJMMTTThhmmss, ohne Zone.
 * Gerechnet in UTC, damit eine Zeitumstellung die Uhrzeit nicht verschiebt.
 */
function ortszeit(datum: string, uhrzeit: string, minuten: number): string {
  const zeit = new Date(Date.parse(`${datum}T${uhrzeit}:00Z`) + minuten * 60_000);
  return zeitstempel(zeit).slice(0, -1);
}

/** Der Tag nach `datum` (JJJJ-MM-TT) als JJJJMMTT. Gerechnet in UTC, damit keine Zeitumstellung dazwischenkommt. */
function folgetag(datum: string): string {
  const tag = new Date(`${datum}T00:00:00Z`);
  tag.setUTCDate(tag.getUTCDate() + 1);
  return tag.toISOString().slice(0, 10).replaceAll("-", "");
}

/** Maskiert Text nach RFC 5545, 3.3.11: Backslash, Semikolon, Komma und Zeilenumbruch. */
function text(wert: string): string {
  return wert.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll(/\r?\n/g, "\\n");
}

/**
 * Faltet eine Zeile nach höchstens 75 Byte in UTF-8 (RFC 5545, 3.1). Jede Folgezeile beginnt mit einem Leerzeichen,
 * das mitzählt. Geteilt wird nur zwischen ganzen Zeichen, nie mitten in einem.
 */
function gefaltet(zeile: string): string {
  const teile: string[] = [];
  let teil = "";
  let bytes = 0;
  for (const zeichen of zeile) {
    const laenge = Buffer.byteLength(zeichen, "utf8");
    if (bytes + laenge > 75) {
      teile.push(teil);
      teil = " ";
      bytes = 1;
    }
    teil += zeichen;
    bytes += laenge;
  }
  teile.push(teil);
  return teile.join("\r\n");
}
