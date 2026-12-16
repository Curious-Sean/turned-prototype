import type { InhaltEintrag, Sprache, Termin } from "../shared/schemas";
import { TERMINART_TEXT } from "../shared/termine";
import { uebersetzen } from "../shared/woerterbuch";

/** Wie lange ein Lerntermin im Kalender dauert. Das Mockup nennt keine Dauer. */
const LERNTERMIN_MINUTEN = 60;

/**
 * Die Termine als ICS-Datei nach RFC 5545, dem Austauschformat für Kalender. `jetzt` ist der Zeitstempel DTSTAMP.
 * Ganztägige Termine beginnen am Datum und enden am Folgetag, beides ohne Uhrzeit (RFC 5545, 3.6.1).
 * Ein Lerntermin hat Beginn und Ende mit Uhrzeit in "floating time" (RFC 5545, 3.3.5, Form 1): ohne Z und ohne TZID,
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
      ...(t.uhrzeit === null
        ? [`DTSTART;VALUE=DATE:${t.datum.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${folgetag(t.datum)}`]
        : [`DTSTART:${ortszeit(t.datum, t.uhrzeit, 0)}`, `DTEND:${ortszeit(t.datum, t.uhrzeit, LERNTERMIN_MINUTEN)}`]),
      `SUMMARY:${text(t.name)}`,
      `DESCRIPTION:${text(`${uebersetzen(sprache, TERMINART_TEXT[t.art])} · ${t.themaName}`)}`,
      // Ein ganztägiger Termin blockiert keine Zeit im Kalender. Ein Lerntermin schon, das ist der Standard.
      ...(t.uhrzeit === null ? ["TRANSP:TRANSPARENT"] : []),
      "END:VEVENT",
    ]),
    ...todos.flatMap(({ id, titel, ort, todo }) =>
      todo?.faellig
        ? [
            "BEGIN:VEVENT",
            `UID:todo-${id}@turned`,
            `DTSTAMP:${zeitstempel(jetzt)}`,
            ...(todo.uhrzeit === null
              ? [`DTSTART;VALUE=DATE:${todo.faellig.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${folgetag(todo.faellig)}`]
              : [`DTSTART:${ortszeit(todo.faellig, todo.uhrzeit, 0)}`]),
            `SUMMARY:${text(titel)}`,
            `DESCRIPTION:${text([uebersetzen(sprache, "todo.art"), ...(ort === "" ? [] : [ort])].join(" · "))}`,
            "TRANSP:TRANSPARENT",
            "END:VEVENT",
          ]
        : [],
    ),
    "END:VCALENDAR",
  ];
  return zeilen.map(gefaltet).join("\r\n") + "\r\n";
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
