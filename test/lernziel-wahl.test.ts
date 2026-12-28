import { describe, expect, test } from "vitest";
import { mitVorschlag, zumSpeichern, type ZielEntwurf } from "../src/web/LernzielWahl";

// Was der Dialog "Neues Thema" aus Vorschlägen, Häkchen und eigenen Lernzielen zum Speichern schickt.

function ziel(wortlaut: string, teil: Partial<ZielEntwurf> = {}): ZielEntwurf {
  return {
    wortlaut,
    denkstufe: "apply",
    erkennbarAn: `Du kannst ${wortlaut}.`,
    fundstelle: "S. 1",
    grundlagen: [],
    an: true,
    eigen: false,
    ...teil,
  };
}

describe("zumSpeichern", () => {
  test("abgewählte fallen weg, Grundlagen zählen danach unter den gewählten", () => {
    const ziele = [ziel("A", { an: false }), ziel("B"), ziel("C", { grundlagen: [0, 1] })];

    expect(zumSpeichern(ziele, "")).toEqual([
      { wortlaut: "B", denkstufe: "apply", erkennbarAn: "Du kannst B.", grundlagen: [] },
      { wortlaut: "C", denkstufe: "apply", erkennbarAn: "Du kannst C.", grundlagen: [0] },
    ]);
  });

  test("Text im Eingabefeld zählt als eigenes Lernziel mit Denkstufe understand und offenem erkennbar an", () => {
    expect(zumSpeichern([], "  ein EKG selbst befunden ")).toEqual([
      { wortlaut: "ein EKG selbst befunden", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
    ]);
  });
});

// Ticket 561: Nach "Zurück" kommt ein Dokument dazu, und Turny schlägt noch einmal vor.
test("mitVorschlag: ein neuer Vorschlag lässt eigene und abgewählte Lernziele stehen, seine Grundlagen zeigen auf ihn selbst", () => {
  const bisher = [ziel("A", { an: false }), ziel("B", { eigen: true })];
  const neu = [ziel("C"), ziel("D", { grundlagen: [0] })];

  expect(mitVorschlag(bisher, neu).map((z) => [z.wortlaut, z.an, z.eigen, z.grundlagen])).toEqual([
    ["A", false, false, []],
    ["B", true, true, []],
    ["C", true, false, []],
    ["D", true, false, [2]],
  ]);
});
