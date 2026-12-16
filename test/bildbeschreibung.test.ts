import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { REGELN_BILDSEITE } from "../src/server/dokumente/bildbeschreibung";
import { seitenLesen } from "../src/server/dokumente/seiten";
import { verbrauchLesen } from "../src/server/gateway";
import { kontoAnlegen } from "../src/server/konto";
import { dokumentInhaltSchema, dokumentSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Bildbeschreibung beim Upload, Ticket 08, und Seiten mit eigenem Bild, Ticket 69: Das günstige Modell antwortet in
// fester Form mit "nichts nötig", Beschreibung oder Abschrift. Siehe 01-architektur.md ("Material und Suche", Upload in
// der Tabelle der Hooks) und ADR 0004, Ergänzung vom 09.12.2026.
// Das günstige Modell antwortet aus Aufnahmen in test/aufnahmen/, nie über eine echte API.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

/** Was das günstige Modell in `bildseite-beschreibung.sse` als Beschreibung und in `bildbeschreibung.sse` frei antwortet. */
const FRANK_STARLING = "Schema des Frank-Starling-Mechanismus: Mehr Vorlast dehnt die Kammer, das Schlagvolumen steigt.";

/** Was das günstige Modell in `bildseite-abschrift.sse` abschreibt. */
const ABSCHRIFT = "| | Examination | Intervention |\n|---|---|---|\n| A | airway noises | open; suction |";

/** Viel Text auf einer Seite. */
const VIEL = Array.from({ length: 20 }, (_, i) => `Zeile ${String(i)} mit ausreichend viel erklärendem Text`);

/** Lädt ein PDF hoch und gibt Person und Dokument zurück. Der Worker liest sofort ein. */
async function pdfHochladen(name: string, daten: Uint8Array): Promise<{ personId: string; dokumentId: string }> {
  const cookie = await personAnmelden(u, name);
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, { name: `${name}.pdf`, daten });
  expect(antwort.status).toBe(201);
  const dokumentId = dokumentSchema.parse(await antwort.json()).id;
  const auftrag = u.auftraege.at(-1);
  if (!auftrag) throw new Error("Kein Auftrag an den Worker");
  return { personId: auftrag.personId, dokumentId };
}

describe("Nur markierte Seiten", () => {
  test("nur die Seite mit eigenem Bild bekommt eine Beschreibung, das Modell sieht nur ihr Bild", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);
    const daten = pdfBauen([
      { zeilen: VIEL, bild: "klein" },
      { zeilen: ["Frank-Starling"], bild: true },
      { zeilen: ["Nur Text"] },
    ]);

    const { personId, dokumentId } = await pdfHochladen("markiert", daten);

    const seiten = await seitenLesen(u.db, personId, dokumentId, [1, 2, 3]);
    expect(seiten.map((s) => [s.nr, s.bildbeschreibung?.text ?? null])).toEqual([
      [1, null],
      [2, FRANK_STARLING],
      [3, null],
    ]);
    expect(u.api.anfragen).toHaveLength(1);
    expect(bilderIn(u.api.anfragen[0])).toEqual(["image/png"]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Frank-Starling");
  });

  test("das günstige Modell bekommt die Regeln für Seiten mit eigenem Bild", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);

    await pdfHochladen("regeln", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain(JSON.stringify(REGELN_BILDSEITE).slice(1, -1));
  });

  test("dieselbe Datei in einem zweiten Thema bekommt ihre eigene Beschreibung, das Modell wird erneut gefragt", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "bildseite-beschreibung.sse"]);
    const cookie = await personAnmelden(u, "zwei_themen");
    const datei = { name: "folien.pdf", daten: pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]) };
    expect((await hochladen(u, cookie, await themaAnlegen(u, cookie, "Kardiologie"), datei)).status).toBe(201);
    const personId = u.auftraege[0]?.personId ?? "";

    const antwort = await hochladen(u, cookie, await themaAnlegen(u, cookie, "Physiologie"), datei);

    const zweites = dokumentSchema.parse(await antwort.json()).id;
    const [seite] = await seitenLesen(u.db, personId, zweites, [1]);
    expect(seite?.bildbeschreibung?.text).toBe(FRANK_STARLING);
    expect(u.api.anfragen).toHaveLength(2);
  });
});

describe("Nie das ganze Dokument", () => {
  test("ein gescanntes PDF ohne Textschicht geht nicht ans Modell", async () => {
    u = await umgebungErstellen([]);

    await pdfHochladen("scan", pdfBauen([{ bild: true }, { bild: true }]));

    expect(u.api.anfragen).toHaveLength(0);
  });
});

describe("Über Gateway und Warteschlange", () => {
  test("die Beschreibung entsteht im Auftrag des Workers und zählt im Verbrauch als Bildbeschreibung", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);

    const { personId } = await pdfHochladen("verbrauch", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    expect(u.auftraege).toHaveLength(1);
    expect(await verbrauchLesen(u.db, personId)).toEqual([
      expect.objectContaining({
        zweck: "bildbeschreibung",
        modell: "claude-haiku-5-5",
        eingabeTokens: 1650,
        ausgabeTokens: 38,
      }),
    ]);
  });

  test("ist das Kostenlimit erreicht, fragt der Worker für die übrigen Seiten nicht mehr", async () => {
    // Ein Aufruf aus der Aufnahme kostet zum Testpreis rund 0.007 Dollar und überschreitet so das Limit.
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "bildseite-beschreibung.sse"], undefined, { startwert: 0.005 });

    const { personId, dokumentId } = await pdfHochladen(
      "limit",
      pdfBauen([{ zeilen: ["Vorlast"], bild: true }, { zeilen: ["Nachlast"], bild: true }]),
    );

    const seiten = await seitenLesen(u.db, personId, dokumentId, [1, 2]);
    expect(seiten.map((s) => [s.text, s.bildbeschreibung?.text ?? null])).toEqual([
      ["Vorlast", FRANK_STARLING],
      ["Nachlast", null],
    ]);
    expect(u.api.anfragen).toHaveLength(1);
  });
});

describe("Ohne Fundstelle im Wortlaut", () => {
  test("Seiten lesen gibt die Beschreibung getrennt vom Seitentext zurück, gekennzeichnet als nicht im Dokument", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);

    const { personId, dokumentId } = await pdfHochladen("kennzeichen", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    expect(await seitenLesen(u.db, personId, dokumentId, [1])).toEqual([
      {
        nr: 1,
        zeitmarke: null,
        zeitmarken: [],
        text: "Frank-Starling",
        bildbeschreibung: { art: "beschreibung", text: FRANK_STARLING, fundstelleImWortlaut: false },
      },
    ]);
  });

  test("eine andere Person liest die Seiten und ihre Beschreibung nicht", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);
    const { dokumentId } = await pdfHochladen("eigentuemer", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));
    const { personId: fremd } = await kontoAnlegen(u.auth, { benutzername: "fremd", startpasswort: randomUUID() });

    expect(await seitenLesen(u.db, fremd, dokumentId, [1])).toEqual([]);
  });
});

describe("Antwort in fester Form", () => {
  test("eine Abschrift gibt Seiten lesen als Abschrift zurück, nicht als Fundstelle im Wortlaut", async () => {
    u = await umgebungErstellen(["bildseite-abschrift.sse"]);

    const { personId, dokumentId } = await pdfHochladen("abschrift", pdfBauen([{ zeilen: ["ABCDE"], bild: true }]));

    const [seite] = await seitenLesen(u.db, personId, dokumentId, [1]);
    expect(seite?.bildbeschreibung).toEqual({ art: "abschrift", text: ABSCHRIFT, fundstelleImWortlaut: false });
  });

  test("bei nichts nötig gibt Seiten lesen nur den Seitentext zurück", async () => {
    u = await umgebungErstellen(["bildseite-nichts.sse"]);

    const { personId, dokumentId } = await pdfHochladen("deko", pdfBauen([{ zeilen: ["Schwerhörigkeit"], bild: true }]));

    expect(await seitenLesen(u.db, personId, dokumentId, [1])).toEqual([
      { nr: 1, zeitmarke: null, zeitmarken: [], text: "Schwerhörigkeit", bildbeschreibung: null },
    ]);
  });

  test("fällt die Antwort zweimal durch, beschreibt das Modell die Seite frei und sie gilt als Beschreibung", async () => {
    u = await umgebungErstellen(["form-kaputt.sse", "form-kaputt.sse", "bildbeschreibung.sse"]);

    const { personId, dokumentId } = await pdfHochladen("ungueltig", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    const [seite] = await seitenLesen(u.db, personId, dokumentId, [1]);
    expect(seite?.bildbeschreibung).toEqual({ art: "beschreibung", text: FRANK_STARLING, fundstelleImWortlaut: false });
    expect(u.api.anfragen).toHaveLength(3);
  });
});

describe("Scheitert der Aufruf", () => {
  test("bleibt der Seitentext nutzbar und die übrigen Seiten bekommen ihre Beschreibung", async () => {
    u = await umgebungErstellen(["ueberlastet.sse", "bildseite-beschreibung.sse"]);
    const cookie = await personAnmelden(u, "ueberlastet");
    const themaId = await themaAnlegen(u, cookie);
    const daten = pdfBauen([{ zeilen: ["Vorlast"], bild: true }, { zeilen: ["Nachlast"], bild: true }]);
    const antwort = await hochladen(u, cookie, themaId, { name: "folien.pdf", daten });
    const dokumentId = dokumentSchema.parse(await antwort.json()).id;
    const personId = u.auftraege[0]?.personId ?? "";

    const inhalt = dokumentInhaltSchema.parse(await (await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie })).json());
    expect(inhalt.dokument.status).toBe("bereit");
    const seiten = await seitenLesen(u.db, personId, dokumentId, [1, 2]);
    expect(seiten.map((s) => [s.text, s.bildbeschreibung?.text ?? null])).toEqual([
      ["Vorlast", null],
      ["Nachlast", FRANK_STARLING],
    ]);
  });

  test("ohne erreichbaren Anbieter ist das Dokument bereit, mit Text und ohne Beschreibung", async () => {
    u = await umgebungErstellen([]);

    const { personId, dokumentId } = await pdfHochladen("offline", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    const [seite] = await seitenLesen(u.db, personId, dokumentId, [1]);
    expect(seite).toMatchObject({ text: "Frank-Starling", bildbeschreibung: null });
  });
});

/**
 * Die Bilder in einer Anfrage an die Messages-API, als Medientyp. Nur Bilder, deren Daten wirklich mit der
 * PNG-Signatur beginnen, zählen als "image/png".
 */
function bilderIn(anfrage: unknown): string[] {
  const bilder: string[] = [];
  JSON.stringify(anfrage, (schluessel: string, wert: unknown) => {
    const bild = bildSchema.safeParse(wert);
    if (bild.success) {
      const png = Buffer.from(bild.data.source.data, "base64").subarray(0, 8).equals(PNG_SIGNATUR);
      bilder.push(png ? bild.data.source.media_type : "kein PNG");
    }
    return wert;
  });
  return bilder;
}

const bildSchema = z.object({
  type: z.literal("image"),
  source: z.object({ type: z.literal("base64"), media_type: z.string(), data: z.string() }),
});
const PNG_SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
