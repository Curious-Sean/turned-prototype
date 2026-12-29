import { describe, expect, test } from "vitest";
import { ankiLesen, ankiText } from "../src/shared/anki";

describe("Textdatei aus Anki lesen (Ticket 673)", () => {
  test("was der Export schreibt, liest der Import wieder", () => {
    const karten = [
      { id: "a", frage: '#1 Was heisst "Nachlast"?', antwort: "Widerstand,\ngegen den Auswurf < 5" },
      { id: "b", frage: "Übung", antwort: "Grösse; Mass" },
    ];
    expect(ankiLesen(ankiText(karten, ["Vorderseite", "Rückseite"]))?.karten).toEqual(karten.map(({ frage, antwort }) => ({ frage, antwort })));
  });

  test("HTML wird Text, Hochgestelltes bleibt erkennbar", () => {
    const inhalt = ankiLesen("#html:true\n10<sup>3</sup> &lt; x<sup>n</sup>&nbsp;?\t<ul><li>H<sub>2</sub>O</li><li><b>ja</b></li></ul>");
    expect(inhalt?.karten).toEqual([{ frage: "10³ < x^(n) ?", antwort: "- H2O\n- ja" }]);
  });

  test("aus einem Lückentext wird je Lücke eine Karte", () => {
    const inhalt = ankiLesen("{{c1::Aspirin}} hemmt die {{c2::COX::Enzym}} {{c1::irreversibel}}\tPharmakologie");
    expect(inhalt?.karten).toEqual([
      { frage: "[…] hemmt die COX […]", antwort: "Aspirin, irreversibel\n\nPharmakologie" },
      { frage: "Aspirin hemmt die [Enzym] irreversibel", antwort: "COX\n\nPharmakologie" },
    ]);
  });

  test("Lücken ineinander und Bilder mit Abdeckungen", () => {
    expect(ankiLesen("{{c1::die {{c2::linke}} Kammer}}")?.karten).toEqual([
      { frage: "[…]", antwort: "die linke Kammer" },
      { frage: "die […] Kammer", antwort: "linke" },
    ]);
    expect(ankiLesen("{{c1::image-occlusion:rect:left=.1:top=.2}}\t<img src=x.png>")).toMatchObject({ karten: [], ohneText: 1 });
  });

  test("ohne Kopfzeilen, mit Strichpunkt und Zeilenenden von Windows", () => {
    expect(ankiLesen("\uFEFFFrage;Antwort\r\nZwei;\"a;b\"\r\n")?.karten).toEqual([
      { frage: "Frage", antwort: "Antwort" },
      { frage: "Zwei", antwort: "a;b" },
    ]);
  });

  test("mehrere Stapel ergeben den gemeinsamen Oberstapel, ein Text ohne Paare nichts", () => {
    expect(ankiLesen("#deck column:1\nMed::Herz\ta\tb\nMed::Lunge\tc\td")?.stapel).toBe("Med");
    expect(ankiLesen("#deck column:1\nMed\ta\tb\nJus\tc\td")?.stapel).toBeNull();
    expect(ankiLesen("Nur ein Satz.")).toBeNull();
  });
});
