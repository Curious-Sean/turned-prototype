import { describe, expect, test } from "vitest";
import { icsLesen } from "../src/server/ics-lesen";

// Ticket 393: Termine aus einem iCal-Link (RFC 5545) für den Kalender. Übernommen wird der Zeitraum von 31 Tagen vor bis
// 365 Tage nach heute, in der Ortszeit der Person, ohne Zone, wie die eigenen Termine gespeichert sind.

const kalender = (...zeilen: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...zeilen, "END:VCALENDAR", ""].join("\r\n");
const ereignis = (...zeilen: string[]) => ["BEGIN:VEVENT", ...zeilen, "END:VEVENT"];
function lesen(text: string) {
  const gelesen = icsLesen(text, { zeitzone: "Europe/Zurich", heute: "2027-01-10" });
  if (!gelesen) throw new Error("kein Kalender");
  return gelesen;
}

describe("iCal lesen", () => {
  test("Name des Kalenders, ganztägige Termine und Termine mit Uhrzeit", () => {
    const text = kalender(
      "X-WR-CALNAME:Stundenplan HS",
      ...ereignis("UID:1", "SUMMARY:Anatomie", "DTSTART;TZID=Europe/Zurich:20270111T081500", "DTEND;TZID=Europe/Zurich:20270111T100000"),
      ...ereignis("UID:2", "SUMMARY:Feiertag", "DTSTART;VALUE=DATE:20270115", "DTEND;VALUE=DATE:20270116"),
      ...ereignis("UID:3", "SUMMARY:Blockkurs", "DTSTART;VALUE=DATE:20270118", "DTEND;VALUE=DATE:20270121"),
    );

    expect(lesen(text)).toEqual({
      name: "Stundenplan HS",
      termine: [
        { name: "Anatomie", datum: "2027-01-11", uhrzeit: "08:15", endeDatum: "2027-01-11", endeUhrzeit: "10:00" },
        { name: "Feiertag", datum: "2027-01-15", uhrzeit: null, endeDatum: null, endeUhrzeit: null },
        { name: "Blockkurs", datum: "2027-01-18", uhrzeit: null, endeDatum: "2027-01-20", endeUhrzeit: null },
      ],
    });
  });

  test("Zeiten in UTC und in fremder Zone kommen in der Ortszeit der Person an, ohne Zone bleiben sie", () => {
    const text = kalender(
      ...ereignis("UID:1", "SUMMARY:UTC", "DTSTART:20270111T120000Z"),
      ...ereignis("UID:2", "SUMMARY:New York", "DTSTART;TZID=America/New_York:20270111T090000", "DTEND;TZID=America/New_York:20270111T100000"),
      ...ereignis("UID:3", "SUMMARY:Ohne Zone", "DTSTART:20270111T070000"),
      // Sommerzeit: 12:00 UTC ist in Zürich 14:00.
      ...ereignis("UID:4", "SUMMARY:Sommer", "DTSTART:20270701T120000Z"),
    );

    expect(lesen(text).termine.map(({ name, datum, uhrzeit, endeUhrzeit }) => ({ name, datum, uhrzeit, endeUhrzeit }))).toEqual([
      { name: "Ohne Zone", datum: "2027-01-11", uhrzeit: "07:00", endeUhrzeit: null },
      { name: "UTC", datum: "2027-01-11", uhrzeit: "13:00", endeUhrzeit: null },
      { name: "New York", datum: "2027-01-11", uhrzeit: "15:00", endeUhrzeit: "16:00" },
      { name: "Sommer", datum: "2027-07-01", uhrzeit: "14:00", endeUhrzeit: null },
    ]);
  });

  test("gefaltete Zeilen und maskierte Zeichen im Titel", () => {
    const text = kalender(...ereignis("UID:1", "SUMMARY:Pharma\\, Teil 1\\; mit", "  Pause", "DTSTART;VALUE=DATE:20270112"));

    expect(lesen(text).termine[0]?.name).toBe("Pharma, Teil 1; mit Pause");
  });

  test("ein wöchentlicher Termin wiederholt sich bis UNTIL, ohne die ausgenommenen Tage", () => {
    const text = kalender(
      ...ereignis(
        "UID:1",
        "SUMMARY:Vorlesung",
        "DTSTART;TZID=Europe/Zurich:20270104T101500",
        "DTEND;TZID=Europe/Zurich:20270104T120000",
        "RRULE:FREQ=WEEKLY;UNTIL=20270201T235959Z",
        "EXDATE;TZID=Europe/Zurich:20270118T101500",
      ),
    );

    expect(lesen(text).termine.map((t) => t.datum)).toEqual(["2027-01-04", "2027-01-11", "2027-01-25", "2027-02-01"]);
  });

  test("Wiederholung mit BYDAY, INTERVAL und COUNT, und eine verschobene Einzelstunde", () => {
    const text = kalender(
      ...ereignis("UID:1", "SUMMARY:Seminar", "DTSTART;VALUE=DATE:20270111", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5"),
      ...ereignis("UID:1", "RECURRENCE-ID;VALUE=DATE:20270113", "SUMMARY:Seminar verschoben", "DTSTART;VALUE=DATE:20270114"),
    );

    expect(lesen(text).termine.map((t) => `${t.datum} ${t.name}`)).toEqual([
      "2027-01-11 Seminar",
      "2027-01-14 Seminar verschoben",
      "2027-01-25 Seminar",
      "2027-01-27 Seminar",
      "2027-02-08 Seminar",
    ]);
  });

  test("täglich, monatlich am letzten Freitag und jährlich", () => {
    const text = kalender(
      ...ereignis("UID:1", "SUMMARY:T", "DTSTART;VALUE=DATE:20270110", "RRULE:FREQ=DAILY;COUNT=3"),
      ...ereignis("UID:2", "SUMMARY:M", "DTSTART;VALUE=DATE:20270129", "RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3"),
      ...ereignis("UID:3", "SUMMARY:J", "DTSTART;VALUE=DATE:20200301", "RRULE:FREQ=YEARLY"),
    );

    expect(lesen(text).termine.map((t) => `${t.datum} ${t.name}`)).toEqual([
      "2027-01-10 T",
      "2027-01-11 T",
      "2027-01-12 T",
      "2027-01-29 M",
      "2027-02-26 M",
      "2027-03-01 J",
      "2027-03-26 M",
    ]);
  });

  test("nur der Zeitraum von 31 Tagen zurück bis 365 Tage voraus, ohne abgesagte Termine", () => {
    const text = kalender(
      ...ereignis("UID:1", "SUMMARY:Zu alt", "DTSTART;VALUE=DATE:20261209"),
      ...ereignis("UID:2", "SUMMARY:Gerade noch", "DTSTART;VALUE=DATE:20261210"),
      ...ereignis("UID:3", "SUMMARY:Letzter Tag", "DTSTART;VALUE=DATE:20280110"),
      ...ereignis("UID:4", "SUMMARY:Zu weit", "DTSTART;VALUE=DATE:20280111"),
      ...ereignis("UID:5", "SUMMARY:Abgesagt", "STATUS:CANCELLED", "DTSTART;VALUE=DATE:20270112"),
    );

    expect(lesen(text).termine.map((t) => t.name)).toEqual(["Gerade noch", "Letzter Tag"]);
  });

  test("ohne Titel steht ein leerer Name, ein Termin ohne Beginn fehlt", () => {
    const text = kalender(...ereignis("UID:1", "DTSTART;VALUE=DATE:20270112"), ...ereignis("UID:2", "SUMMARY:Kaputt"));

    expect(lesen(text).termine).toEqual([{ name: "", datum: "2027-01-12", uhrzeit: null, endeDatum: null, endeUhrzeit: null }]);
  });

  test("Text ohne VCALENDAR ist kein Kalender", () => {
    expect(icsLesen("<html>Anmelden</html>", { zeitzone: "Europe/Zurich", heute: "2027-01-10" })).toBeNull();
  });
});
