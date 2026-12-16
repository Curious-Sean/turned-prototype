import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentInhaltSchema, dokumentSchema, type DokumentInhalt } from "../src/shared/schemas";
import { textseitenErneuern } from "../src/server/dokumente/einleser";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 59: Text und Transkripte haben Seiten wie Word beim Drucken auf A4, etwa 80 Zeichen pro Zeile und 45 Zeilen
// pro Seite. Siehe 02-datenmodell.md, "Dokumente in einer Session".

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Lädt `daten` als Datei `name` in ein neues Thema einer neuen Person und gibt den eingelesenen Inhalt zurück. */
async function einlesen(person: string, name: string, daten: string, felder: Record<string, string> = {}): Promise<DokumentInhalt> {
  const cookie = await personAnmelden(u, person);
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, { name, daten }, true, felder);
  expect(antwort.status).toBe(201);
  const d = dokumentSchema.parse(await antwort.json());
  return inhalt(cookie, d.id);
}

async function inhalt(cookie: string, dokumentId: string): Promise<DokumentInhalt> {
  const antwort = await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie });
  expect(antwort.status).toBe(200);
  return dokumentInhaltSchema.parse(await antwort.json());
}

/** `n` kurze Zeilen, jede eine Zeile der Seite: "a1", "a2" ... mit Präfix `p`. */
const zeilen = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${String(i + 1)}`);

describe("Absätze", () => {
  test("ein Absatz, der nicht mehr auf die Seite passt, beginnt auf der nächsten Seite", async () => {
    const datei = [...zeilen("a", 30), "", ...zeilen("b", 20)].join("\n");

    const inhalt = await einlesen("absatz_ganz", "notizen.txt", datei);

    expect(inhalt.seiten.map((s) => s.text)).toEqual([zeilen("a", 30).join("\n"), zeilen("b", 20).join("\n")]);
    expect(inhalt.dokument.seitenzahl).toBe(2);
  });

  test("ein Absatz, länger als eine Seite, füllt die Seite und bricht um", async () => {
    const datei = [...zeilen("a", 10), "", ...zeilen("b", 50)].join("\n");

    const inhalt = await einlesen("absatz_lang", "notizen.txt", datei);

    expect(inhalt.seiten.map((s) => s.text)).toEqual([
      [...zeilen("a", 10), "", ...zeilen("b", 34)].join("\n"),
      zeilen("b", 50).slice(34).join("\n"),
    ]);
  });

  test("keine Zeile eines langen Absatzes steht allein oben auf der nächsten Seite", async () => {
    const inhalt = await einlesen("absatz_witwe", "notizen.txt", zeilen("b", 46).join("\n"));

    expect(inhalt.seiten.map((s) => s.text.split("\n").length)).toEqual([44, 2]);
  });

  test("keine Zeile eines langen Absatzes steht allein unten auf der Seite", async () => {
    const datei = [...zeilen("a", 43), "", ...zeilen("b", 50)].join("\n");

    const inhalt = await einlesen("absatz_waise", "notizen.txt", datei);

    expect(inhalt.seiten.map((s) => s.text.split("\n")[0])).toEqual(["a1", "b1", "b46"]);
  });
});

describe("Lange Zeilen", () => {
  /** Eine Zeile aus fünf Wörtern zu 79 Zeichen: Jedes füllt mit dem Leerzeichen danach eine Zeile (Ticket 62). */
  const LANG = Array.from({ length: 5 }, () => "x".repeat(79)).join(" ");

  test("eine Zeile aus fünf Wörtern zu 79 Zeichen zählt als fünf Zeilen der Seite", async () => {
    expect(LANG).toHaveLength(399);
    const passt = [LANG, "", ...zeilen("b", 39)].join("\n");
    const zuViel = [LANG, "", ...zeilen("b", 40)].join("\n");

    const eine = await einlesen("lang_passt", "notizen.txt", passt);
    const zwei = await einlesen("lang_zu_viel", "notizen.txt", zuViel);

    expect(eine.seiten).toHaveLength(1);
    expect(zwei.seiten.map((s) => s.text.split("\n")[0])).toEqual([LANG, "b1"]);
  });
});

describe("Überschriften", () => {
  test("eine Überschrift in .md, die als letzte Zeile der Seite stünde, beginnt die nächste Seite", async () => {
    const datei = [...zeilen("a", 43), "", "## Therapie", ...zeilen("b", 3)].join("\n");

    const inhalt = await einlesen("ueberschrift_md", "notizen.md", datei);

    expect(inhalt.seiten.map((s) => s.text)).toEqual([zeilen("a", 43).join("\n"), ["## Therapie", ...zeilen("b", 3)].join("\n")]);
  });

  test("vor einem langen Absatz bleibt die Überschrift bei seinen ersten zwei Zeilen", async () => {
    const datei = [...zeilen("a", 42), "", "# Therapie", ...zeilen("b", 50)].join("\n");

    const inhalt = await einlesen("ueberschrift_lang", "notizen.md", datei);

    expect(inhalt.seiten.map((s) => s.text.split("\n")[0])).toEqual(["a1", "# Therapie", "b45"]);
  });

  test("ein Kapitel aus YouTube steht nie als letzte Zeile einer Seite", async () => {
    // 44 Zeilen Text, dann das Kapitel als 45. Zeile, dann ein Stempel mit Text.
    const vorher = Array.from({ length: 44 }, (_, i) => `0:${String(10 + i)}${String(10 + i)} SekundenSatz ${String(i + 1)}`);
    const datei = [...vorher, "Kapitel 2: Therapie", "1:001 MinuteWeiter"].join("\n");

    const inhalt = await einlesen("ueberschrift_youtube", "video.txt", datei, { transkript: "true", zeitstempelformat: "youtube" });

    expect(inhalt.seiten.map((s) => s.text.split("\n")[0])).toEqual(["Satz 1", "Kapitel 2: Therapie"]);
    expect(inhalt.inhaltsverzeichnis).toEqual([{ titel: "Kapitel 2: Therapie", seite: 2, ebene: 1 }]);
  });
});

describe("Eigenes Format mit Position", () => {
  /** Alle Zeitmarken eines Dokuments mit dem Text, der an ihrer Stelle beginnt, bis zum Zeilenende. */
  const zeitmarken = (inhalt: DokumentInhalt) =>
    inhalt.seiten.flatMap((s) => s.zeitmarken.map((z) => [z.zeitmarke, s.text.slice(z.stelle).split("\n", 1)[0]]));

  test("(00:12:30) irgendwo in der Zeile findet Sprecher 1 (00:12:30): Text, aber nicht um 14:30", async () => {
    const datei = ["Sprecher 1 (00:12:30): Text", "Termin um 14:30 im Hörsaal", "Sprecher 2 (01:02:03): Weiter"].join("\n");

    const inhalt = await einlesen("eigen_irgendwo", "eigen.txt", datei, {
      transkript: "true",
      zeitstempelformat: "eigen",
      zeitstempelBeispiel: "(00:12:30)",
      zeitstempelPosition: "irgendwo",
    });

    expect(inhalt.dokument.zeitstempelPosition).toBe("irgendwo");
    expect(zeitmarken(inhalt)).toEqual([
      ["00:12:30", "Sprecher 1: Text"],
      ["01:02:03", "Sprecher 2: Weiter"],
    ]);
    expect(inhalt.seiten[0]?.text).toContain("Termin um 14:30 im Hörsaal");
  });

  test("ohne Angabe der Position steht der Stempel am Zeilenanfang", async () => {
    const datei = "(00:00:05) Anfang\nSprecher 1 (00:12:30): Text";

    const inhalt = await einlesen("eigen_anfang", "eigen.txt", datei, {
      transkript: "true",
      zeitstempelformat: "eigen",
      zeitstempelBeispiel: "(00:12:30)",
    });

    expect(inhalt.dokument.zeitstempelPosition).toBe("zeilenanfang");
    expect(zeitmarken(inhalt)).toEqual([["00:00:05", "Anfang"]]);
  });
});

// Wie Text-Dokumente mit Seiten nach älteren Regeln beim Start neue bekommen, prüft umbruch-zwischen-woertern.test.ts.
describe("Früher eingelesene Dokumente", () => {
  test("ein PDF bleibt, wie es ist", async () => {
    const cookie = await personAnmelden(u, "alte_seiten_pdf");
    const themaId = await themaAnlegen(u, cookie);
    await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herz"] }]) });
    const auftrag = u.auftraege.at(-1);
    if (!auftrag) throw new Error("Kein Auftrag an den Worker");

    expect(await textseitenErneuern(u, auftrag)).toBe(false);
  });
});
