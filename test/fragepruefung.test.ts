import { describe, expect, test } from "vitest";
import { frageDatenLesen, fragePruefen, maengelText, type Pruefgrundlage } from "../src/server/fragepruefung";
import type { Beleg } from "../src/shared/antwort";

// Prüfung einer Frage vor der Anzeige, Ticket 15. Siehe 01-architektur.md, "Prüfung einer Frage vor der Anzeige",
// und 03-lernablauf.md, "Was eine gute Frage ist".

const SEITEN: Record<string, string> = {
  "D1 S. 1": "ACE-Hemmer senken die Nachlast. Das Herz pumpt gegen weniger Druck.",
  "D1 S. 2": "Diuretika schwemmen Wasser aus.",
  "D2 00:12:30": "Ab 140/90 mmHg spricht man von Hypertonie.",
};

function grundlage(teil: Partial<Pruefgrundlage> = {}): Pruefgrundlage {
  return {
    lernziele: ["L1", "L2"],
    exaktWerte: "",
    materialtreue: "strikt",
    stelleLesen: (b: Beleg) => SEITEN[`${b.dokument} ${b.seite === null ? (b.zeitmarke ?? "") : `S. ${String(b.seite)}`}`] ?? null,
    ...teil,
  };
}

function daten(punkte: { wortlaut: string; fundstelle: string | null }[], lernziel: string | null = "L2") {
  return { lernziel, eigenschaften: [], punkte };
}

describe("frageDatenLesen", () => {
  test("liest den Datensatz aus dem Tag fragedaten in Turnys Antwort", () => {
    const text =
      'Gut.\n<fragedaten>{"lernziel":"L2","eigenschaften":["transfer"],"punkte":[{"wortlaut":"senkt die Nachlast","fundstelle":"[D1 S. 1]"}]}</fragedaten>\n<frage>Warum?</frage>';
    expect(frageDatenLesen(text)).toEqual({
      lernziel: "L2",
      eigenschaften: ["transfer"],
      punkte: [{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" }],
    });
  });

  test("ohne Tag, mit kaputtem JSON oder ohne Bewertungspunkt gibt es keinen Datensatz", () => {
    expect(frageDatenLesen("<frage>Warum?</frage>")).toBeNull();
    expect(frageDatenLesen('<fragedaten>{"lernziel":"L2",</fragedaten>')).toBeNull();
    expect(frageDatenLesen('<fragedaten>{"lernziel":"L2","punkte":[]}</fragedaten>')).toBeNull();
  });
});

describe("fragePruefen", () => {
  test("eine Frage mit Lernziel und gestützten Punkten besteht", () => {
    const ergebnis = fragePruefen(
      daten([
        { wortlaut: "ACE-Hemmer senken die Nachlast", fundstelle: "[D1 S. 1]" },
        { wortlaut: "Das Herz pumpt dann gegen weniger Druck", fundstelle: "[D1 S. 1]" },
      ]),
      grundlage(),
    );
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.punkte.map((p) => [p.beleg, p.pruefergebnis])).toEqual([
      [{ dokument: "D1", seite: 1, zeitmarke: null }, "gestuetzt"],
      [{ dokument: "D1", seite: 1, zeitmarke: null }, "gestuetzt"],
    ]);
  });

  test("abgewandelte Wortformen zählen als Treffer", () => {
    expect(fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" }]), grundlage()).maengel).toEqual([]);
  });

  test("ohne Datensatz fällt die Frage durch", () => {
    expect(fragePruefen(null, grundlage()).maengel).toEqual([{ art: "datensatz_fehlt" }]);
  });

  test("das Lernziel muss es im Thema geben", () => {
    expect(fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" }], "L9"), grundlage()).maengel).toEqual([
      { art: "lernziel_unbekannt", lernziel: "L9" },
    ]);
    expect(fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" }], null), grundlage()).maengel).toEqual([
      { art: "lernziel_unbekannt", lernziel: null },
    ]);
  });

  test("Ticket 92: nennt die Vorgabe ein anstehendes Lernziel, fällt eine Frage zu einem anderen durch", () => {
    const punkt = { wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" };
    const mitL1 = grundlage({ anstehend: "L1" });
    expect(fragePruefen(daten([punkt], "L1"), mitL1).maengel).toEqual([]);
    expect(fragePruefen(daten([punkt], "L2"), mitL1).maengel).toEqual([{ art: "lernziel_nicht_anstehend", lernziel: "L2", anstehend: "L1" }]);
    expect(fragePruefen(daten([punkt], "L9"), mitL1).maengel).toEqual([{ art: "lernziel_unbekannt", lernziel: "L9" }]);
    expect(maengelText([{ art: "lernziel_nicht_anstehend", lernziel: "L2", anstehend: "L1" }])).toBe(
      "- Die Vorgabe verlangte eine Frage zu L1. Deine Frage gehört zu L2.",
    );
  });

  test("ohne Lernziele, etwa in einer Session ohne Thema, hängt die Frage an keinem", () => {
    const ohne = grundlage({ lernziele: [] });
    expect(fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" }], null), ohne).maengel).toEqual([]);
  });

  test("Ticket 437: der Code meldet jede Zahl in Ziffern, die nicht unter Exakt-Werte steht, mit oder ohne Einheit", () => {
    const punkt = { wortlaut: "Hypertonie ab 140/90 mmHg", fundstelle: "[D2 00:12:30]" };
    expect(fragePruefen(daten([punkt]), grundlage()).maengel).toEqual([{ art: "zahl", punkt: 1, zahl: "140/90" }]);
    expect(fragePruefen(daten([punkt]), grundlage({ exaktWerte: "Grenze der Hypertonie 140/90 mmHg" })).maengel).toEqual([]);
    const ohneEinheit = { wortlaut: "Diuretika schwemmen Wasser aus, 2 Wege", fundstelle: "[D1 S. 2]" };
    expect(fragePruefen(daten([ohneEinheit]), grundlage()).maengel).toEqual([{ art: "zahl", punkt: 1, zahl: "2" }]);
  });

  test("ohne Fundstelle fällt ein Punkt durch, bei Materialtreue flexibel gilt er als unbelegt", () => {
    const punkt = { wortlaut: "Das Herz wird entlastet", fundstelle: null };
    expect(fragePruefen(daten([punkt]), grundlage()).maengel).toEqual([{ art: "fundstelle_fehlt", punkt: 1 }]);
    expect(fragePruefen(daten([punkt]), grundlage({ materialtreue: "normal" })).maengel).toEqual([{ art: "fundstelle_fehlt", punkt: 1 }]);
    const flexibel = fragePruefen(daten([punkt]), grundlage({ materialtreue: "flexibel" }));
    expect(flexibel.maengel).toEqual([]);
    expect(flexibel.punkte[0]?.pruefergebnis).toBe("unbelegt");
  });

  test("eine Fundstelle, die es nicht gibt, fällt durch", () => {
    expect(fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 9]" }]), grundlage()).maengel).toEqual([
      { art: "fundstelle_unbekannt", punkt: 1, fundstelle: "[D1 S. 9]" },
    ]);
    expect(fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "Skript S. 1" }]), grundlage()).maengel).toEqual([
      { art: "fundstelle_unbekannt", punkt: 1, fundstelle: "Skript S. 1" },
    ]);
  });

  test("stehen die Kernwörter nicht an der Fundstelle, fällt der Punkt durch", () => {
    const ergebnis = fragePruefen(
      daten([
        { wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1]" },
        { wortlaut: "Betablocker senken die Herzfrequenz", fundstelle: "[D1 S. 2]" },
      ]),
      grundlage(),
    );
    expect(ergebnis.maengel).toEqual([{ art: "kernwoerter_fehlen", punkt: 2, fundstelle: "[D1 S. 2]" }]);
    expect(ergebnis.punkte.map((p) => p.pruefergebnis)).toEqual(["gestuetzt", "nicht_gestuetzt"]);
  });
});

// Ticket 400: Turny schreibt Zeilen auch als Z1-Z7 und nennt mehrere Marken in einem Feld, getrennt durch ";".
describe("Fundstelle mit mehreren Marken", () => {
  const zweiSeiten = { wortlaut: "ACE-Hemmer senken die Nachlast, Diuretika schwemmen Wasser aus", fundstelle: "[D1 S. 1 Z1-7; D1 S. 2 Z1-9]" };

  test("Zeilen mit Z vor beiden Zahlen gelten wie Z1-7", () => {
    const ergebnis = fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle: "[D1 S. 1 Z1-Z7]" }]), grundlage());
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.punkte[0]?.beleg).toEqual({ dokument: "D1", seite: 1, zeitmarke: null, zeilen: { von: 1, bis: 7 } });
  });

  test("ein Punkt über zwei Seiten ist gestützt, wenn seine Kernwörter auf beiden zusammen stehen", () => {
    const ergebnis = fragePruefen(daten([zweiSeiten]), grundlage());
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.punkte[0]?.pruefergebnis).toBe("gestuetzt");
    expect(ergebnis.punkte[0]?.belege.map((b) => b.seite)).toEqual([1, 2]);
  });

  test("auch Marken in eigenen Klammern, getrennt durch Komma, gelten einzeln", () => {
    const ergebnis = fragePruefen(daten([{ ...zweiSeiten, fundstelle: "[D1 S. 1 Z1-7], [D1 S. 2 Z1-9]" }]), grundlage());
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.punkte[0]?.belege.map((b) => b.seite)).toEqual([1, 2]);
  });

  test("auch Marken in eigenen Klammern, verbunden mit \"und\", gelten einzeln", () => {
    const ergebnis = fragePruefen(daten([{ ...zweiSeiten, fundstelle: "[D1 S. 1 Z1-Z7] und [D1 S. 2 Z1-Z9]" }]), grundlage());
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.punkte[0]?.belege.map((b) => b.seite)).toEqual([1, 2]);
  });

  test("eine Marke ohne Kürzel gilt im Dokument der Marke davor", () => {
    const ergebnis = fragePruefen(daten([{ ...zweiSeiten, fundstelle: "[D1 S. 1 Z1-Z7; S. 2 Z1-Z9]" }]), grundlage());
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.punkte[0]?.belege.map((b) => [b.dokument, b.seite])).toEqual([["D1", 1], ["D1", 2]]);
  });

  test("eine Marke auf einer fehlenden Seite fällt durch, auch neben einer gültigen", () => {
    const fundstelle = "[D1 S. 1 Z1-Z7; D1 S. 9 Z1-Z3]";
    const ergebnis = fragePruefen(daten([{ wortlaut: "senkt die Nachlast", fundstelle }]), grundlage());
    expect(ergebnis.maengel).toEqual([{ art: "fundstelle_unbekannt", punkt: 1, fundstelle }]);
    expect(ergebnis.punkte[0]?.pruefergebnis).toBe("nicht_gestuetzt");
  });
});

// Ticket 23: Jede Frage hat genau ein Format (GLOSSARY.md, "Frageformat"). Standard ist Free Recall, Multiple Choice
// bringt Optionen und die richtige Option mit (03-lernablauf.md, "Format").
describe("Frageformat", () => {
  const punkt = { wortlaut: "ACE-Hemmer senken die Nachlast", fundstelle: "[D1 S. 1]" };

  test("ohne Format ist die Frage Free Recall", () => {
    const ergebnis = fragePruefen(daten([punkt]), grundlage());
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.format).toEqual({ art: "free_recall" });
  });

  test("Multiple Choice bringt Optionen und die richtige Option als Buchstabe mit", () => {
    const ergebnis = fragePruefen(
      { ...daten([punkt]), format: "multiple_choice", optionen: ["Vorlast", "Nachlast", "Frequenz"], richtig: "B" },
      grundlage(),
    );
    expect(ergebnis.maengel).toEqual([]);
    expect(ergebnis.format).toEqual({ art: "multiple_choice", optionen: ["Vorlast", "Nachlast", "Frequenz"], richtig: 1 });
  });

  test("Multiple Choice ohne zwei Optionen oder ohne gültige richtige Option fällt durch und gilt als Free Recall", () => {
    for (const falsch of [
      { optionen: ["Nachlast"], richtig: "A" },
      { optionen: ["Vorlast", "Nachlast"], richtig: "C" },
      { optionen: ["Vorlast", "Nachlast"] },
    ]) {
      const ergebnis = fragePruefen({ ...daten([punkt]), format: "multiple_choice", ...falsch }, grundlage());
      expect(ergebnis.maengel).toEqual([{ art: "format_unklar" }]);
      expect(ergebnis.format).toEqual({ art: "free_recall" });
    }
  });

  test("eine Free-Recall-Frage mit Optionen hat zwei Formate und fällt durch", () => {
    const ergebnis = fragePruefen({ ...daten([punkt]), format: "free_recall", optionen: ["Vorlast", "Nachlast"] }, grundlage());
    expect(ergebnis.maengel).toEqual([{ art: "format_unklar" }]);
    expect(ergebnis.format).toEqual({ art: "free_recall" });
    expect(maengelText(ergebnis.maengel)).toContain("Format");
  });

  test("frageDatenLesen liest Format, Optionen und richtige Option mit", () => {
    const text =
      '<fragedaten>{"lernziel":"L2","format":"multiple_choice","optionen":["Vorlast","Nachlast"],"richtig":"B","punkte":[{"wortlaut":"senkt die Nachlast","fundstelle":"[D1 S. 1]"}]}</fragedaten>';
    expect(frageDatenLesen(text)).toMatchObject({ format: "multiple_choice", optionen: ["Vorlast", "Nachlast"], richtig: "B" });
  });
});
