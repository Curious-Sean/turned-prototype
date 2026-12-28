// Ticket 609: "Kopiert" erscheint nur, wenn das Startpasswort wirklich in der Zwischenablage liegt.
import { expect, test } from "vitest";
import { textKopieren } from "../desktop/fenster/kopieren";

/** Wie unter Windows: Solange ein anderes Programm die Zwischenablage hält, geht Schreiben ohne Meldung verloren. */
function ablage(besetzt: number) {
  let inhalt = "etwas anderes";
  return {
    writeText: (text: string) => {
      if (besetzt-- <= 0) inhalt = text;
      return Promise.resolve();
    },
    readText: () => Promise.resolve(inhalt),
  };
}

test("ist die Zwischenablage kurz besetzt, klappt das Kopieren trotzdem", async () => {
  const a = ablage(3);
  expect(await textKopieren(a, "geheim")).toBe(true);
  expect(await a.readText()).toBe("geheim");
});

test("bleibt sie besetzt, meldet das Kopieren den Misserfolg", async () => {
  expect(await textKopieren(ablage(Infinity), "geheim")).toBe(false);
});
