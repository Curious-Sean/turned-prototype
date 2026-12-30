import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  dokumentInhaltSchema,
  dokumentSchema,
  fehlerSchema,
  zustimmungListeSchema,
  type DokumentInhalt,
} from "../src/shared/schemas";
import { seitentexteErneuern } from "../src/server/dokumente/einleser";
import { seitenLesen } from "../src/server/dokumente/seiten";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Upload und Einlesen, Ticket 07. Siehe 02-datenmodell.md ("Dokumente in einer Session", Tabellen dokument und seite),
// 05-transparenz-datenschutz.md ("Zustimmungen") und 01-architektur.md ("Material und Suche").
// Der Worker liest in diesen Tests sofort ein, ohne pg-boss. Die Warteschlange selbst prüft warteschlange.test.ts.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const ZWEI_SEITEN = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz"] }, { zeilen: ["Therapie"] }]) };

/** Ein PDF mit `n` Seiten, auf jeder eine Zeile mit `wort`, lang genug, dass LiteParse sie nicht als "no-text" meldet. */
const seiten = (n: number, wort: string) => pdfBauen(Array.from({ length: n }, () => ({ zeilen: [`${wort}: Herz und Kreislauf, Text der Seite`] })));

async function inhaltLesen(cookie: string, dokumentId: string): Promise<DokumentInhalt> {
  const antwort = await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie });
  expect(antwort.status).toBe(200);
  return dokumentInhaltSchema.parse(await antwort.json());
}

async function dokumenteLesen(cookie: string, themaId: string) {
  const antwort = await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie });
  expect(antwort.status).toBe(200);
  return dokumentSchema.array().parse(await antwort.json());
}

test("bricht die Person das Hochladen ab, entsteht kein Dokument (Ticket 707)", async () => {
  const cookie = await personAnmelden(u, "abgebrochen");
  const themaId = await themaAnlegen(u, cookie);
  const body = new FormData();
  body.set("datei", new File([new Uint8Array(ZWEI_SEITEN.daten)], ZWEI_SEITEN.name));
  body.set("nichtVertraulich", "true");

  await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie, body, signal: AbortSignal.abort() }).catch(() => null);

  expect(await dokumenteLesen(cookie, themaId)).toEqual([]);
});

describe("Häkchen nicht vertraulich", () => {
  test("ohne Häkchen lehnt der Server den Upload ab und speichert nichts", async () => {
    const cookie = await personAnmelden(u, "ohne_haekchen");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, ZWEI_SEITEN, false);

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("nicht_vertraulich_fehlt");
    expect(await dokumenteLesen(cookie, themaId)).toEqual([]);
    expect(u.auftraege).toHaveLength(0);
  });

  test("mit Häkchen ist die Zustimmung mit Wortlaut und Fassung gespeichert", async () => {
    const cookie = await personAnmelden(u, "mit_haekchen");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, ZWEI_SEITEN);

    expect(antwort.status).toBe(201);
    const dokument = dokumentSchema.parse(await antwort.json());
    expect(dokument).toMatchObject({ themaId, art: "pdf", dateiname: "skript.pdf", seitenzahl: 2, woerter: null });
    const zustimmungen = zustimmungListeSchema.parse(await (await u.anfrage("/api/zustimmungen", { cookie })).json());
    expect(zustimmungen.filter((z) => z.art === "nicht_vertraulich")).toEqual([
      expect.objectContaining({
        textfassung: "nicht_vertraulich/2026-12-22b/de",
        wortlaut:
          "Ich lade nur Dokumente hoch, die nicht vertraulich sind. Insbesondere keine Personendaten und geschützte Unterlagen.",
        widerrufenAm: null,
      }),
    ]);
  });
});

describe("Doppelte Dateien und Seitengrenze", () => {
  test("dieselbe Datei zweimal im selben Thema ergibt zwei Dokumente, jedes mit eigener Datei, neu eingelesen", async () => {
    const cookie = await personAnmelden(u, "doppelt");
    const themaId = await themaAnlegen(u, cookie);
    const a = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, ZWEI_SEITEN)).json());

    const antwort = await hochladen(u, cookie, themaId, ZWEI_SEITEN);

    expect(antwort.status).toBe(201);
    const b = dokumentSchema.parse(await antwort.json());
    expect(u.auftraege.map((x) => x.dokumentId)).toEqual(expect.arrayContaining([a.id, b.id]));
    const personId = u.auftraege.at(-1)?.personId ?? "";
    expect(await u.ablage.lesen(personId, a.id)).toEqual(ZWEI_SEITEN.daten);
    expect(await u.ablage.lesen(personId, b.id)).toEqual(ZWEI_SEITEN.daten);
    expect((await dokumenteLesen(cookie, themaId)).map((d) => [d.id, d.dateiname, d.status])).toEqual([
      [a.id, "skript.pdf", "bereit"],
      [b.id, "skript.pdf", "bereit"],
    ]);
    expect((await inhaltLesen(cookie, b.id)).seiten.map((s) => s.text)).toEqual(["Herzinsuffizienz", "Therapie"]);
  });

  test("dieselbe Datei zweimal ohne Thema ergibt zwei nicht zugeordnete Dokumente", async () => {
    const cookie = await personAnmelden(u, "doppelt_ohne_thema");
    expect((await hochladen(u, cookie, null, ZWEI_SEITEN)).status).toBe(201);

    expect((await hochladen(u, cookie, null, ZWEI_SEITEN)).status).toBe(201);

    const nichtZugeordnet = dokumentSchema.array().parse(await (await u.anfrage("/api/dokumente", { cookie })).json());
    expect(nichtZugeordnet).toHaveLength(2);
  });

  test("ein Thema nimmt über 200 Seiten an, summiert über seine Dokumente", async () => {
    const cookie = await personAnmelden(u, "thema_ohne_grenze");
    const themaId = await themaAnlegen(u, cookie);
    expect((await hochladen(u, cookie, themaId, { name: "a.pdf", daten: seiten(150, "A") })).status).toBe(201);

    const antwort = await hochladen(u, cookie, themaId, { name: "b.pdf", daten: seiten(150, "B") });

    expect(antwort.status).toBe(201);
    expect((await dokumenteLesen(cookie, themaId)).map((d) => d.seitenzahl)).toEqual([150, 150]);
  });

  test("ein Dokument über 200 Seiten lehnt der Server ab, eines mit genau 200 nimmt er an", async () => {
    const cookie = await personAnmelden(u, "grenze");
    const themaId = await themaAnlegen(u, cookie);

    const zuViel = await hochladen(u, cookie, themaId, { name: "a.pdf", daten: seiten(201, "A") });
    expect(zuViel.status).toBe(422);
    expect(fehlerSchema.parse(await zuViel.json()).code).toBe("zu_viele_seiten");

    expect((await hochladen(u, cookie, themaId, { name: "b.pdf", daten: seiten(200, "B") })).status).toBe(201);
  });
});

describe("Einlesen eines PDFs", () => {
  test("speichert den Text jeder Seite, wie PDF.js ihn liefert, mit einem Zeilenumbruch an jedem Zeilenende", async () => {
    const cookie = await personAnmelden(u, "text");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ zeilen: ["Herzinsuffizienz", "ist eine (Pump)schwäche"] }, { zeilen: ["Therapie"] }]);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "skript.pdf", daten })).json());

    const inhalt = await inhaltLesen(cookie, d.id);

    expect(inhalt.dokument.status).toBe("bereit");
    expect(inhalt.seiten.map((s) => [s.nr, s.text, s.zeitmarke])).toEqual([
      [1, "Herzinsuffizienz\nist eine (Pump)schwäche", null],
      [2, "Therapie", null],
    ]);
  });

  test("Wörter am Ende und am Anfang zweier Zeilen bleiben getrennt", async () => {
    const cookie = await personAnmelden(u, "zeilenenden");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ zeilen: ["Die Herzinsuffizienz ist", "eine Erkrankung"] }]);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "z.pdf", daten })).json());

    const [seite] = (await inhaltLesen(cookie, d.id)).seiten;

    expect(seite?.text.split(/\s+/)).toEqual(["Die", "Herzinsuffizienz", "ist", "eine", "Erkrankung"]);
  });

  test("Silbentrennung am Zeilenende bleibt, wie PDF.js sie liefert", async () => {
    const cookie = await personAnmelden(u, "silbentrennung");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ zeilen: ["Die Herz-", "insuffizienz ist eine Erkrankung"] }]);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "s.pdf", daten })).json());

    const [seite] = (await inhaltLesen(cookie, d.id)).seiten;

    expect(seite?.text).toBe("Die Herz-\ninsuffizienz ist eine Erkrankung");
  });

  test("ein vor Ticket 49 eingelesenes PDF bekommt beim Erneuern die Zeilenumbrüche, ohne neues Einlesen", async () => {
    const cookie = await personAnmelden(u, "erneuern");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ zeilen: ["Die Herzinsuffizienz ist", "eine Erkrankung"] }, { zeilen: ["Therapie"] }]);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "alt.pdf", daten })).json());
    const auftrag = u.auftraege.at(-1);
    if (!auftrag) throw new Error("Kein Auftrag an den Worker");
    // So stand der Text vor Ticket 49 in der Datenbank: die Stücke ohne Trennzeichen aneinander.
    await u.alsVerwaltung(`UPDATE seite SET text = replace(text, E'\\n', '') WHERE dokument_id = '${d.id}'`);
    expect((await inhaltLesen(cookie, d.id)).seiten[0]?.text).toBe("Die Herzinsuffizienz isteine Erkrankung");
    await u.alsVerwaltung(
      `INSERT INTO bildbeschreibung (person_id, dokument_id, nr, text) VALUES ('${auftrag.personId}', '${d.id}', 1, 'Ein Herz')`,
    );
    const auftraegeVorher = u.auftraege.length;

    const geaendert = await seitentexteErneuern(u, auftrag);

    expect(geaendert).toBe(1);
    expect((await inhaltLesen(cookie, d.id)).seiten.map((s) => s.text)).toEqual([
      "Die Herzinsuffizienz ist\neine Erkrankung",
      "Therapie",
    ]);
    expect(u.auftraege.length).toBe(auftraegeVorher);
    const [erste] = await seitenLesen(u.db, auftrag.personId, d.id, [1]);
    expect(erste?.bildbeschreibung?.text).toBe("Ein Herz");
    expect(await seitentexteErneuern(u, auftrag)).toBe(0);
  });

  test("übernimmt das Inhaltsverzeichnis aus dem PDF mit Ebenen", async () => {
    const cookie = await personAnmelden(u, "gliederung");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen(
      [{ zeilen: ["Titelfolie"] }, { zeilen: ["x"] }, { zeilen: ["y"] }],
      [{ titel: "Grundlagen", seite: 1, kinder: [{ titel: "Pathophysiologie", seite: 2 }] }, { titel: "Therapie", seite: 3 }],
    );
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "g.pdf", daten })).json());

    expect((await inhaltLesen(cookie, d.id)).inhaltsverzeichnis).toEqual([
      { titel: "Grundlagen", seite: 1, ebene: 1 },
      { titel: "Pathophysiologie", seite: 2, ebene: 2 },
      { titel: "Therapie", seite: 3, ebene: 1 },
    ]);
  });

  test("ohne Gliederung im PDF baut es das Inhaltsverzeichnis aus der ersten Zeile jeder Seite", async () => {
    const cookie = await personAnmelden(u, "erste_zeilen");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ zeilen: ["Herzinsuffizienz", "Definition"] }, {}, { zeilen: ["Therapie", "ACE-Hemmer"] }]);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "e.pdf", daten })).json());

    expect((await inhaltLesen(cookie, d.id)).inhaltsverzeichnis).toEqual([
      { titel: "Herzinsuffizienz", seite: 1, ebene: 1 },
      { titel: "Therapie", seite: 3, ebene: 1 },
    ]);
  });

  test("ein gescanntes PDF ohne Textschicht bekommt den Status ohne_textschicht", async () => {
    const cookie = await personAnmelden(u, "scan");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ bild: true }, { bild: true }]);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "scan.pdf", daten })).json());

    const inhalt = await inhaltLesen(cookie, d.id);

    expect(inhalt.dokument.status).toBe("ohne_textschicht");
    expect(inhalt.seiten.every((s) => s.bildlastig && s.text === "")).toBe(true);
  });

  test("eine kaputte PDF-Datei lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "kaputt");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, { name: "kaputt.pdf", daten: "%PDF-1.7 kein PDF" });

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("datei_unlesbar");
  });

  test("ein anderes Format lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "format");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, { name: "vortrag.mp3", daten: "ID3" });

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("format_unbekannt");
  });
});

describe("Transkripte", () => {
  const woerter = (n: number, von = 0) => Array.from({ length: n }, (_, i) => `w${String(i + von)}`).join(" ");

  /** `n` kurze Zeilen ohne Leerzeile dazwischen, ein Absatz. Jede belegt eine Zeile der Seite. */
  const zeilen = (n: number) => Array.from({ length: n }, (_, i) => `w${String(i)}`).join("\n");

  test("Text hat Seiten zu 45 Zeilen wie Word, ein .txt ohne Angabe ist Text (Ticket 52 und 59)", async () => {
    const cookie = await personAnmelden(u, "transkript");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, { name: "vorlesung.txt", daten: zeilen(100) });

    expect(antwort.status).toBe(201);
    const d = dokumentSchema.parse(await antwort.json());
    expect(d).toMatchObject({ art: "text", seitenzahl: 3, woerter: 100 });
    const seiten = (await inhaltLesen(cookie, d.id)).seiten;
    expect(seiten.map((s) => s.text.split("\n").length)).toEqual([45, 45, 10]);
    expect(seiten[1]?.text.startsWith("w45\n")).toBe(true);
  });

  test("ein VTT-Transkript zählt nur gesprochene Wörter, jede Seite hat die Zeitmarke ihres ersten Wortes", async () => {
    const cookie = await personAnmelden(u, "vtt");
    const themaId = await themaAnlegen(u, cookie);
    // Der erste Block belegt 37 Zeilen, der zweite 40: Seite 2 beginnt im zweiten.
    const vtt = [
      "WEBVTT",
      "",
      "1",
      "00:00:01.000 --> 00:00:05.000",
      woerter(600),
      "",
      "2",
      "00:01:10.500 --> 00:01:20.000",
      woerter(600, 600),
    ].join("\n");

    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "v.vtt", daten: vtt })).json());

    expect(d).toMatchObject({ seitenzahl: 2, woerter: 1200 });
    const seiten = (await inhaltLesen(cookie, d.id)).seiten;
    expect(seiten.map((s) => s.zeitmarke)).toEqual(["00:00:01.000", "00:01:10.500"]);
    expect(seiten[0]?.text).not.toContain("-->");
  });

  test("ein Transkript zählt mit seinen Seiten zur Grenze von 200", async () => {
    const cookie = await personAnmelden(u, "transkript_grenze");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, { name: "lang.txt", daten: zeilen(45 * 200 + 1) });

    expect(antwort.status).toBe(422);
  });
});

describe("Zugriff", () => {
  test("eine andere Person sieht das Dokument nicht und lädt nicht in fremde Themen", async () => {
    const besitzer = await personAnmelden(u, "besitzer");
    const fremd = await personAnmelden(u, "fremd");
    const themaId = await themaAnlegen(u, besitzer);
    const d = dokumentSchema.parse(await (await hochladen(u, besitzer, themaId, ZWEI_SEITEN)).json());

    expect((await u.anfrage(`/api/dokumente/${d.id}`, { cookie: fremd })).status).toBe(404);
    expect((await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie: fremd })).status).toBe(404);
    expect((await hochladen(u, fremd, themaId, ZWEI_SEITEN)).status).toBe(404);
  });
});

describe("Datei für den Viewer", () => {
  // Ticket 09: Lector lädt das PDF selbst. Der Server gibt die hochgeladene Datei unverändert zurück.
  test("liefert der Besitzerin die hochgeladene Datei Byte für Byte, mit Art PDF", async () => {
    const cookie = await personAnmelden(u, "datei");
    const themaId = await themaAnlegen(u, cookie);
    const d = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, ZWEI_SEITEN)).json());

    const antwort = await u.anfrage(`/api/dokumente/${d.id}/datei`, { cookie });

    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toBe("application/pdf");
    expect(new Uint8Array(await antwort.arrayBuffer())).toEqual(ZWEI_SEITEN.daten);
  });

  test("eine andere Person bekommt die Datei nicht", async () => {
    const besitzer = await personAnmelden(u, "datei_besitzer");
    const fremd = await personAnmelden(u, "datei_fremd");
    const themaId = await themaAnlegen(u, besitzer);
    const d = dokumentSchema.parse(await (await hochladen(u, besitzer, themaId, ZWEI_SEITEN)).json());

    expect((await u.anfrage(`/api/dokumente/${d.id}/datei`, { cookie: fremd })).status).toBe(404);
  });
});
