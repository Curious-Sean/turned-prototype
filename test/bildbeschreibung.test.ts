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
      { zeilen: ["Nur Text, kein Bild auf dieser Seite"] },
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

  test("ist das Kostenlimit erreicht, enden nur die acht begonnenen Aufrufe, für die übrigen Seiten fragt der Worker nicht mehr", async () => {
    // Ein Aufruf aus der Aufnahme kostet zum Testpreis rund 0.007 Dollar und überschreitet so das Limit.
    u = await umgebungErstellen(Array.from({ length: 12 }, () => "bildseite-beschreibung.sse"), undefined, { wochenlimit: 0.005 });

    const { personId, dokumentId } = await pdfHochladen(
      "limit",
      pdfBauen(Array.from({ length: 12 }, (_, i) => ({ zeilen: [`Vorlast ${String(i)}`], bild: true }))),
    );

    // Welche Seiten vor dem Limit ans Modell gehen, hängt davon ab, welcher der acht Leser zuerst fragt (Ticket 801).
    const seiten = await seitenLesen(u.db, personId, dokumentId, Array.from({ length: 12 }, (_, i) => i + 1));
    const angefragt = seiten.map((s) => u.api.anfragen.some((a) => JSON.stringify(a).includes(JSON.stringify(`Text der Seite:\n${s.text}`))));
    expect(seiten.map((s) => s.bildbeschreibung?.text ?? null)).toEqual(angefragt.map((ja) => (ja ? FRANK_STARLING : null)));
    expect(u.api.anfragen.length).toBeGreaterThanOrEqual(1);
    expect(u.api.anfragen.length).toBeLessThanOrEqual(8);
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
        bildFehlt: false,
      },
    ]);
  });

  test("eine andere Person liest die Seiten und ihre Beschreibung nicht", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);
    const { dokumentId } = await pdfHochladen("eigentuemer", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));
    const { personId: fremd } = await kontoAnlegen(u.personen, "fremd");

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
      { nr: 1, zeitmarke: null, zeitmarken: [], text: "Schwerhörigkeit", bildbeschreibung: null, bildFehlt: false },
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
    // Die Seiten lesen mehrere Leser gleichzeitig. Die Überlastung trifft die Seite, nach der das Modell zuerst gefragt wird (Ticket 801).
    const zuerst = JSON.stringify(u.api.anfragen[0]).includes(JSON.stringify("Text der Seite:\nVorlast")) ? "Vorlast" : "Nachlast";
    const seiten = await seitenLesen(u.db, personId, dokumentId, [1, 2]);
    expect(seiten.map((s) => [s.text, s.bildbeschreibung?.text ?? null])).toEqual([
      ["Vorlast", zuerst === "Vorlast" ? null : FRANK_STARLING],
      ["Nachlast", zuerst === "Nachlast" ? null : FRANK_STARLING],
    ]);
    expect(u.api.anfragen).toHaveLength(2);
    // Ticket 800: Die Liste des Themas nennt die ungelesene Seite, denn Turned liest sie nicht mehr.
    const liste = z.array(dokumentSchema).parse(await (await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie })).json());
    expect(liste[0]?.bilder).toEqual({ seiten: 2, gelesen: 1, fertig: true });
  });

  test("ohne erreichbaren Anbieter ist das Dokument bereit, mit Text und ohne Beschreibung", async () => {
    u = await umgebungErstellen([]);

    const { personId, dokumentId } = await pdfHochladen("offline", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    const [seite] = await seitenLesen(u.db, personId, dokumentId, [1]);
    expect(seite).toMatchObject({ text: "Frank-Starling", bildbeschreibung: null });
  });
});

describe("Schalter \"Mistral liest Bildseiten\" (Ticket 693)", () => {
  const ZWEI_SEITEN = pdfBauen([{ zeilen: VIEL }, { zeilen: ["JAK-STAT"], bild: true }]);
  const EIGENER = "mistral-eigen-1234";

  /** Lädt das PDF mit einer Bildseite als neue Person hoch, mit eigenem Mistral-Schlüssel und Schalter nach `wahl`. */
  async function mitWahl(name: string, wahl: { schluessel: boolean; an: boolean }) {
    const cookie = await personAnmelden(u, name);
    if (wahl.schluessel) expect((await u.anfrage("/api/dienstschluessel/mistral", { cookie, methode: "PUT", body: { schluessel: EIGENER } })).status).toBe(200);
    if (wahl.an) expect((await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { mistralOcr: true } })).status).toBe(200);
    expect((await hochladen(u, cookie, await themaAnlegen(u, cookie), { name: "seiten.pdf", daten: ZWEI_SEITEN })).status).toBe(201);
    const auftrag = u.auftraege.at(-1);
    const [seite] = await seitenLesen(u.db, auftrag?.personId ?? "", auftrag?.dokumentId ?? "", [2]);
    return { personId: auftrag?.personId ?? "", beschreibung: seite?.bildbeschreibung };
  }

  test("ohne Schalter oder ohne eigenen Schlüssel liest das Bildmodell der Person", async () => {
    const mistral = mistralAttrappe();
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "bildseite-beschreibung.sse"], undefined, { mistral: mistral.fetch });

    expect((await mitWahl("nur_schluessel", { schluessel: true, an: false })).beschreibung?.text).toBe(FRANK_STARLING);
    expect((await mitWahl("nur_schalter", { schluessel: false, an: true })).beschreibung?.text).toBe(FRANK_STARLING);
    expect(mistral.anfragen).toHaveLength(0);
  });

  test("an mit eigenem Schlüssel: Mistral bekommt nur die Bildseite, ihr Markdown mit der Annotation des Bildes ist die Abschrift", async () => {
    const mistral = mistralAttrappe();
    u = await umgebungErstellen([], undefined, { mistral: mistral.fetch });

    const { personId, beschreibung } = await mitWahl("mistral_liest", { schluessel: true, an: true });

    expect(mistral.anfragen).toHaveLength(1);
    const [anfrage] = mistral.anfragen;
    expect(anfrage?.schluessel).toBe(EIGENER);
    expect(anfrage?.body).toMatchObject({ model: "mistral-ocr-4-1", pages: [0], extract_header: true, extract_footer: true });
    expect(anfrage?.seitentexte).toEqual(["JAK-STAT"]);
    expect(beschreibung).toEqual({
      art: "abschrift",
      text: "# JAK-STAT\n\nText im Bild:\nIL-6R\nJAK1\n\nVerbindungen im Bild:\nIL-6R -> JAK1\n\nQuelle: Lehrbuch",
      fundstelleImWortlaut: false,
    });
    expect(u.api.anfragen).toHaveLength(0);
    expect(await verbrauchLesen(u.db, personId)).toContainEqual(
      expect.objectContaining({ anbieter: "mistral-ocr", modell: "mistral-ocr-4-1", zweck: "bildbeschreibung", kostenDollar: 0.005, modus: "eigenerSchluessel" }),
    );
  });

  test("fällt Mistral aus, liest das Bildmodell die Seite", async () => {
    const ausfall = (_url: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(init?.method === "POST" ? new Response("Service Unavailable", { status: 503 }) : Response.json({ data: [] }));
    u = await umgebungErstellen(["bildseite-beschreibung.sse"], undefined, { mistral: ausfall });

    expect((await mitWahl("ausfall", { schluessel: true, an: true })).beschreibung?.text).toBe(FRANK_STARLING);
  });
});

/**
 * Attrappe der API von Mistral OCR. Hält Schlüssel, Anfrage und den Text der Seiten im geschickten PDF fest und antwortet
 * für jede verlangte Seite mit einem Bild samt Annotation, Kopf- und Fusszeile getrennt. Der Prüfaufruf eines Schlüssels
 * (GET) bekommt eine leere Liste.
 */
function mistralAttrappe() {
  const anfragen: { schluessel: string; body: Record<string, unknown>; seitentexte: string[] }[] = [];
  const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
    const schluessel = (new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, "");
    if (init?.method !== "POST") return Response.json({ data: [] });
    const body = z
      .object({ document: z.object({ document_url: z.string() }), pages: z.array(z.number()) })
      .loose()
      .parse(JSON.parse(init.body as string));
    const pdf = Buffer.from(body.document.document_url.replace(/^data:application\/pdf;base64,/, ""), "base64");
    const seiten = await seitenTexte(pdf);
    anfragen.push({ schluessel, body, seitentexte: seiten.map((s) => s.trim()) });
    const annotation = JSON.stringify({ text: "IL-6R\nJAK1", struktur: "IL-6R -> JAK1" });
    return Response.json({
      model: "mistral-ocr-4-1",
      pages: body.pages.map((index) => ({
        index,
        markdown: "# JAK-STAT\n\n![img-0.jpeg](img-0.jpeg)\n\nQuelle: Lehrbuch",
        header: "UNIVERSITÄT",
        footer: "Seite 2",
        images: [{ id: "img-0.jpeg", image_annotation: annotation }],
      })),
      usage_info: { pages_processed: body.pages.length },
    });
  };
  return { anfragen, fetch };
}

/** Der Text jeder Seite eines PDFs, mit PDF.js gelesen. */
async function seitenTexte(pdf: Uint8Array): Promise<string[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const dokument = await getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
  const texte: string[] = [];
  for (let nr = 1; nr <= dokument.numPages; nr++) {
    const inhalt = await (await dokument.getPage(nr)).getTextContent();
    texte.push(inhalt.items.map((s) => ("str" in s ? s.str : "")).join(""));
  }
  await dokument.destroy();
  return texte;
}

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
