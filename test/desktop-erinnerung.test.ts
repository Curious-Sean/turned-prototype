// Ticket 611: wann die Desktop-App ans Lernen erinnert, mit welchem Text und mit welcher Aufgabe des Systems.
import { expect, test } from "vitest";
import { agentAlsPlist } from "../desktop/fenster/aufgabe-mac";
import { aufgabeAlsXml } from "../desktop/fenster/aufgabe-windows";
import { ERINNERUNGSTEXTE, istFaellig, sollErinnern, textWaehlen } from "../desktop/fenster/erinnerung";

const mittag = new Date(2026, 11, 28, 12, 0);
const faellig = { an: true, zuletztAm: "2026-12-27", zielErreichtBis: "2026-12-27", sessionOffen: false, jetzt: mittag };

test("erinnert nur eingeschaltet, einmal am Tag, bei offenem Lernzeitziel und ausserhalb einer Session", () => {
  expect(sollErinnern(faellig)).toBe(true);
  expect(sollErinnern({ ...faellig, zuletztAm: null, zielErreichtBis: null })).toBe(true);

  expect(sollErinnern({ ...faellig, an: false })).toBe(false);
  expect(sollErinnern({ ...faellig, zuletztAm: "2026-12-28" })).toBe(false);
  expect(sollErinnern({ ...faellig, zielErreichtBis: "2026-12-28" })).toBe(false);
  expect(sollErinnern({ ...faellig, sessionOffen: true })).toBe(false);
});

test("ein Ziel pro Woche, das bis Sonntag erreicht ist, erinnert erst am Montag wieder", () => {
  const woche = { ...faellig, zielErreichtBis: "2027-01-03" };
  expect(sollErinnern(woche)).toBe(false);
  expect(sollErinnern({ ...woche, jetzt: new Date(2027, 0, 4, 9, 0) })).toBe(true);
});

test("nie zweimal nacheinander derselbe Text, und jeder andere kommt vor", () => {
  const anzahl = ERINNERUNGSTEXTE.de.length;
  for (let zuletzt = 0; zuletzt < anzahl; zuletzt++) {
    const gewaehlt = Array.from({ length: anzahl - 1 }, (_, i) => textWaehlen(anzahl, zuletzt, i / (anzahl - 1)));
    expect(new Set(gewaehlt)).toEqual(new Set([...Array(anzahl).keys()].filter((n) => n !== zuletzt)));
  }
});

test("die Aufgabe beginnt beim nächsten künftigen Zeitpunkt, der Pfad bleibt gültiges XML", () => {
  const beginn = (uhrzeit: string, jetzt: Date) => /<StartBoundary>(.*)<\/StartBoundary>/.exec(aufgabeAlsXml("C:\\Turned.exe", uhrzeit, jetzt))?.[1];
  expect(beginn("12:01", mittag)).toBe("2026-12-28T12:01:00");
  expect(beginn("12:00", mittag)).toBe("2026-12-29T12:00:00");
  expect(beginn("07:30", new Date(2026, 11, 31, 20, 0))).toBe("2027-01-01T07:30:00");
  expect(aufgabeAlsXml("C:\\A & B <x>\\Turned.exe", "12:00", mittag)).toContain("<Command>C:\\A &#38; B &#60;x&#62;\\Turned.exe</Command>");
});

test("auf dem Mac ist die Erinnerung fällig, wenn die Uhrzeit seit der letzten Prüfung vorbeikam", () => {
  const faelligUm = (jetzt: Date, geprueft: Date) => istFaellig({ uhrzeit: "12:00", geprueft: geprueft.toISOString() }, jetzt);
  const gestern = new Date(2026, 11, 27, 12, 0, 1);
  expect(faelligUm(mittag, gestern)).toBe(true);
  // Anmelden am Morgen: gestern geprüft, dann nichts. Gestern verpasst, dann kommt sie jetzt.
  expect(faelligUm(new Date(2026, 11, 28, 9, 0), gestern)).toBe(false);
  expect(faelligUm(new Date(2026, 11, 28, 9, 0), new Date(2026, 11, 27, 8, 0))).toBe(true);
  // Soeben eingeschaltet oder heute schon geprüft.
  expect(faelligUm(new Date(2026, 11, 28, 18, 0), new Date(2026, 11, 28, 17, 59))).toBe(false);
});

test("der Mac startet das Programm über open, der Pfad bleibt gültiges XML", () => {
  const plist = agentAlsPlist("/Applications/A & B/Turned.app/Contents/MacOS/Turned", "07:05");
  expect(plist).toContain("<string>/Applications/A &#38; B/Turned.app</string>\n    <string>--args</string>\n    <string>--erinnern</string>");
  expect(plist).toContain("<key>Hour</key>\n    <integer>7</integer>\n    <key>Minute</key>\n    <integer>5</integer>");
});
