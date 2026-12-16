import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  dokumentHochgeladenSchema,
  dokumentInhaltSchema,
  dokumentSchema,
  fehlerSchema,
  type DokumentInhalt,
} from "../src/shared/schemas";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 52: .txt und .md sind Text mit Seiten. Transkript sind sie nur, wenn die Person es beim Upload angibt und
// das Zeitstempelformat wählt. Siehe 02-datenmodell.md, "Dokumente in einer Session".

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function inhaltLesen(cookie: string, dokumentId: string): Promise<DokumentInhalt> {
  const antwort = await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie });
  expect(antwort.status).toBe(200);
  return dokumentInhaltSchema.parse(await antwort.json());
}

/** Lädt `daten` als Datei `name` in ein neues Thema einer neuen Person und gibt den eingelesenen Inhalt zurück. */
async function einlesen(person: string, name: string, daten: string, felder: Record<string, string> = {}) {
  const cookie = await personAnmelden(u, person);
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, { name, daten }, true, felder);
  expect(antwort.status).toBe(201);
  const d = dokumentSchema.parse(await antwort.json());
  return inhaltLesen(cookie, d.id);
}

describe("Text ohne Angabe", () => {
  test("ein .md ohne Angabe ist Text ohne Zeitmarken, auch wenn eine Zeile mit 12:30 beginnt", async () => {
    const inhalt = await einlesen("md_text", "notizen.md", "# Kardiologie\n\n12:30 Visite auf Station\nTermin um 14:30");

    expect(inhalt.dokument.art).toBe("text");
    expect(inhalt.seiten.map((s) => s.zeitmarke)).toEqual([null]);
    expect(inhalt.seiten[0]?.text).toContain("12:30 Visite auf Station");
  });
});

/** Alle Zeitmarken eines Dokuments mit dem Text, der an ihrer Stelle beginnt, bis zum Zeilenende. */
function zeitmarken(inhalt: DokumentInhalt): [string, string][] {
  return inhalt.seiten.flatMap((s) =>
    s.zeitmarken.map((z): [string, string] => [z.zeitmarke, s.text.slice(z.stelle).split("\n", 1)[0] ?? ""]),
  );
}

const TRANSKRIPT = { transkript: "true" };

describe("Zeilenanfang", () => {
  test(".txt mit [00:12:30] Text ergibt die Zeitmarke 00:12:30", async () => {
    const inhalt = await einlesen("zeilenanfang_txt", "vorlesung.txt", "[00:12:30] Text", {
      ...TRANSKRIPT,
      zeitstempelformat: "zeilenanfang",
    });

    expect(inhalt.dokument).toMatchObject({ art: "transkript", zeitstempelformat: "zeilenanfang" });
    expect(zeitmarken(inhalt)).toEqual([["00:12:30", "Text"]]);
    expect(inhalt.seiten[0]?.zeitmarke).toBe("00:12:30");
  });
});

describe("Zeilenanfang, Standard", () => {
  test(".md mit - 12:30 Text und ## 1:02:03 ergibt 00:12:30 und 01:02:03, eine Uhrzeit mitten im Satz keine", async () => {
    const md = ["# Vorlesung", "", "- 12:30 Herzinsuffizienz", "Termin um 14:30 im Hörsaal", "", "## 1:02:03", "Therapie"].join("\n");

    const inhalt = await einlesen("zeilenanfang_md", "vorlesung.md", md, TRANSKRIPT);

    expect(inhalt.dokument.zeitstempelformat).toBe("zeilenanfang");
    expect(zeitmarken(inhalt)).toEqual([
      ["00:12:30", "Herzinsuffizienz"],
      ["01:02:03", "Therapie"],
    ]);
    expect(inhalt.seiten[0]?.text).toContain("Termin um 14:30 im Hörsaal");
  });
});

describe("YouTube kopiert", () => {
  // Anfang des Beispiels aus Ticket 52, "6 Levels of Claude Code Memory".
  const YOUTUBE = [
    "Kapitel 1: Intro: The 6 Levels of Claude Code Memory",
    "0:000 SekundenRight now, if you search for the best claw code memory system",
    "0:066 SekundenObsidian Wiki, Open Claw and Hermes",
    "1:001 MinuteWhen you give claw code a task",
    "1:081 Minute, 8 SekundenText",
    "Kapitel 2: Level 1: What Ships With Claude Code Natively",
    "41:1241 Minuten, 12 Sekundeninside the business operating system.",
  ].join("\n");

  test("der Vorlesetext nach dem Stempel gehört nicht zum Text, Kapitel sind Überschriften", async () => {
    const inhalt = await einlesen("youtube", "video.txt", YOUTUBE, { ...TRANSKRIPT, zeitstempelformat: "youtube" });

    expect(inhalt.dokument.zeitstempelformat).toBe("youtube");
    expect(zeitmarken(inhalt)).toEqual([
      ["00:00:00", "Right now, if you search for the best claw code memory system"],
      ["00:00:06", "Obsidian Wiki, Open Claw and Hermes"],
      ["00:01:00", "When you give claw code a task"],
      ["00:01:08", "Text"],
      ["00:41:12", "inside the business operating system."],
    ]);
    expect(inhalt.inhaltsverzeichnis.map((e) => e.titel)).toEqual([
      "Kapitel 1: Intro: The 6 Levels of Claude Code Memory",
      "Kapitel 2: Level 1: What Ships With Claude Code Natively",
    ]);
    // Überschriften sind kein gesprochener Text: Sie zählen nicht als Wörter.
    const gesprochen = "Right now, if you search for the best claw code memory system Obsidian Wiki, Open Claw and Hermes When you give claw code a task Text inside the business operating system.";
    expect(inhalt.dokument.woerter).toBe(gesprochen.split(" ").length);
  });
});

describe("Zeitbereich", () => {
  test("[00:12.000 --> 00:15.000] Text ergibt 00:00:12", async () => {
    const whisper = "[00:12.000 --> 00:15.000] Text\n[01:02:03.500 --> 01:02:09.000] Weiter";

    const inhalt = await einlesen("zeitbereich", "whisper.txt", whisper, { ...TRANSKRIPT, zeitstempelformat: "zeitbereich" });

    expect(zeitmarken(inhalt)).toEqual([
      ["00:00:12", "Text"],
      ["01:02:03", "Weiter"],
    ]);
  });
});

describe("Eigenes Format", () => {
  test("Beispiel <00:12:30> findet <01:02:03> Text, aber nicht 01:02:03 Text", async () => {
    const datei = "<01:02:03> Text\n01:02:03 Ohne Klammern\n<1:02:04> Kurze Stunde";

    const inhalt = await einlesen("eigen", "eigen.txt", datei, {
      ...TRANSKRIPT,
      zeitstempelformat: "eigen",
      zeitstempelBeispiel: "<00:12:30>",
    });

    expect(zeitmarken(inhalt)).toEqual([
      ["01:02:03", "Text"],
      ["01:02:04", "Kurze Stunde"],
    ]);
    expect(inhalt.seiten[0]?.text).toContain("01:02:03 Ohne Klammern");
  });

  test("ein Beispiel ohne Zeit lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "eigen_ohne_zeit");
    const themaId = await themaAnlegen(u, cookie);
    const felder = { ...TRANSKRIPT, zeitstempelformat: "eigen", zeitstempelBeispiel: "<Start>" };

    const antwort = await hochladen(u, cookie, themaId, { name: "eigen.txt", daten: "<Start> Text" }, true, felder);

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("ungueltige_eingabe");
  });
});

describe("Hinweis ohne Zeitmarken", () => {
  test("findet der Code im gewählten Format keinen Stempel, sagt die Antwort des Uploads es", async () => {
    const cookie = await personAnmelden(u, "ohne_stempel");
    const themaId = await themaAnlegen(u, cookie);
    const datei = { name: "notizen.txt", daten: "Termin um 14:30 im Hörsaal" };

    const ohne = await hochladen(u, cookie, themaId, datei, true, { ...TRANSKRIPT, zeitstempelformat: "zeitbereich" });
    const mit = await hochladen(u, cookie, themaId, { name: "mit.txt", daten: "12:30 Text" }, true, TRANSKRIPT);
    const text = await hochladen(u, cookie, themaId, { name: "text.txt", daten: "Nur Notizen" });

    expect(ohne.status).toBe(201);
    expect(dokumentHochgeladenSchema.parse(await ohne.json()).ohneZeitmarken).toBe(true);
    expect(dokumentHochgeladenSchema.parse(await mit.json()).ohneZeitmarken).toBe(false);
    expect(dokumentHochgeladenSchema.parse(await text.json()).ohneZeitmarken).toBe(false);
  });
});

const woerter = (n: number, von = 0) => Array.from({ length: n }, (_, i) => `w${String(i + von)}`).join(" ");

describe("Jede Zeitmarke", () => {
  test("jede Seite hält alle ihre Zeitmarken mit der Stelle ihres Texts, nicht nur die erste", async () => {
    // Die Zeilen belegen 18, 19, 19 und 19 Zeilen der Seite (Ticket 59): Seite 2 beginnt mitten in der dritten.
    const datei = ["00:01 " + woerter(300), "00:02 " + woerter(300, 300), "00:03 " + woerter(300, 600), "00:04 " + woerter(300, 900)].join("\n");

    const inhalt = await einlesen("jede_zeitmarke", "lang.txt", datei, TRANSKRIPT);

    expect(inhalt.seiten.map((s) => [s.nr, s.zeitmarke, s.zeitmarken.map((z) => z.zeitmarke)])).toEqual([
      [1, "00:00:01", ["00:00:01", "00:00:02", "00:00:03"]],
      [2, "00:00:03", ["00:00:04"]],
    ]);
    expect(zeitmarken(inhalt).map(([, text]) => text.split(" ", 1)[0])).toEqual(["w0", "w300", "w600", "w900"]);
  });
});

describe("Untertitel wie bisher", () => {
  test(".srt liefert die Zeitmarken wie bisher, mit Komma als Punkt, und jede ist anspringbar", async () => {
    const srt = ["1", "00:00:01,000 --> 00:00:04,000", "Heute das Herz.", "", "2", "00:00:05,500 --> 00:00:08,000", "Dann die Lunge."].join("\n");

    const inhalt = await einlesen("srt", "vorlesung.srt", srt, TRANSKRIPT);

    expect(inhalt.dokument).toMatchObject({ art: "transkript", zeitstempelformat: null });
    expect(inhalt.seiten.map((s) => [s.zeitmarke, s.text])).toEqual([["00:00:01.000", "Heute das Herz.\nDann die Lunge."]]);
    expect(zeitmarken(inhalt)).toEqual([
      ["00:00:01.000", "Heute das Herz."],
      ["00:00:05.500", "Dann die Lunge."],
    ]);
  });
});

describe("Dieselbe Datei in einem anderen Thema", () => {
  test("als Transkript statt als Text liest der Worker sie neu ein, mit Zeitmarken", async () => {
    const cookie = await personAnmelden(u, "anders_gelesen");
    const erstes = await themaAnlegen(u, cookie, "Kardiologie");
    const zweites = await themaAnlegen(u, cookie, "Pharmakologie");
    const datei = { name: "vorlesung.txt", daten: "12:30 Herzinsuffizienz" };
    expect((await hochladen(u, cookie, erstes, datei)).status).toBe(201);
    const auftraegeVorher = u.auftraege.length;

    const antwort = await hochladen(u, cookie, zweites, datei, true, TRANSKRIPT);

    expect(u.auftraege).toHaveLength(auftraegeVorher + 1);
    const inhalt = await inhaltLesen(cookie, dokumentSchema.parse(await antwort.json()).id);
    expect(zeitmarken(inhalt)).toEqual([["00:12:30", "Herzinsuffizienz"]]);
  });
});
