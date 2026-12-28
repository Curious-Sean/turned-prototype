import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { LESERFRAGE, REGELN_BILDSEITE } from "../src/server/dokumente/bildbeschreibung";
import { alsPerson } from "../src/server/db/client";
import { leserwahl } from "../src/server/db/schema";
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

describe("Jev wählt den Leser (Ticket 343)", () => {
  test("ab 0.95 für keines geht die Seite an kein Modell, Wahl und Wahrscheinlichkeiten stehen bei der Seite, der Aufruf im Verbrauch", async () => {
    const jev = jevAttrappe({ keines: 0.97, bildmodell: 0.02, mistral: 0.01 });
    u = await umgebungErstellen([], undefined, { jev: jev.fetch });

    const { personId, dokumentId } = await pdfHochladen("keines", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    expect(u.api.anfragen).toHaveLength(0);
    expect(jev.bilder).toEqual([1]);
    expect(await leserwahlenLesen(personId, dokumentId)).toEqual([
      { nr: 1, leser: "keines", wahrscheinlichkeiten: { keines: 0.97, bildmodell: 0.02, mistral: 0.01 } },
    ]);
    expect(await verbrauchLesen(u.db, personId)).toEqual([expect.objectContaining({ anbieter: "typesafe", eingabeTokens: 3400 })]);
  });

  test("unter 0.95 gilt die wahrscheinlichste der übrigen, ein Aufruf nur für die gemeldete Seite, und das günstige Modell liest auch für mistral", async () => {
    const jev = jevAttrappe({ keines: 0.9, mistral: 0.06, bildmodell: 0.04 });
    u = await umgebungErstellen(["bildseite-beschreibung.sse"], undefined, { jev: jev.fetch });

    const { personId, dokumentId } = await pdfHochladen(
      "mistral",
      pdfBauen([{ zeilen: VIEL }, { zeilen: ["Frank-Starling"], bild: true }]),
    );

    expect(jev.bilder).toEqual([1]);
    expect(await leserwahlenLesen(personId, dokumentId)).toEqual([
      { nr: 2, leser: "mistral", wahrscheinlichkeiten: { keines: 0.9, mistral: 0.06, bildmodell: 0.04 } },
    ]);
    const seiten = await seitenLesen(u.db, personId, dokumentId, [2]);
    expect(seiten[0]?.bildbeschreibung?.text).toBe(FRANK_STARLING);
  });

  test("fällt Jev aus, gilt bildmodell ohne Wahrscheinlichkeiten", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);

    const { personId, dokumentId } = await pdfHochladen("ausfall", pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]));

    expect(await leserwahlenLesen(personId, dokumentId)).toEqual([{ nr: 1, leser: "bildmodell", wahrscheinlichkeiten: null }]);
    expect(u.api.anfragen).toHaveLength(1);
  });
});

describe("Eigene Kriterien (Ticket 345)", () => {
  test("Jev bekommt den Satz der Person nur in der Beschreibung von bildmodell, ohne Beispielbild", async () => {
    const jev = jevAttrappe({ keines: 0.97, bildmodell: 0.02, mistral: 0.01 });
    u = await umgebungErstellen([], undefined, { jev: jev.fetch });
    const cookie = await personAnmelden(u, "kriterium");
    const satz = "Diagramme, die Gene, Loci oder Signalwege als Listen oder Netze zeigen.";
    expect((await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { bildkriterium: satz } })).status).toBe(200);

    const themaId = await themaAnlegen(u, cookie);
    await hochladen(u, cookie, themaId, { name: "k.pdf", daten: pdfBauen([{ zeilen: ["Venn"], bild: true }]) });

    expect(jev.bilder).toEqual([1]);
    expect(jev.optionen[0]?.bildmodell).toBe(`${LESERFRAGE.optionen.bildmodell} Dazu nach Regel der Person: ${satz}`);
    expect(jev.optionen[0]?.keines).toBe(LESERFRAGE.optionen.keines);
    expect(jev.optionen[0]?.mistral).toBe(LESERFRAGE.optionen.mistral);
  });
});

describe("Mistral liest die Seiten mit Wahl mistral (Ticket 344)", () => {
  test("Mistral bekommt nur die Seite, ihr Markdown mit der Annotation des Bildes ist die Abschrift, der Verbrauch zählt die Seite", async () => {
    const jev = jevAttrappe({ keines: 0.01, mistral: 0.9, bildmodell: 0.09 });
    const mistral = mistralAttrappe();
    u = await umgebungErstellen([], undefined, { jev: jev.fetch, mistral: mistral.fetch });

    const { personId, dokumentId } = await pdfHochladen(
      "mistral_liest",
      pdfBauen([{ zeilen: VIEL }, { zeilen: ["JAK-STAT"], bild: true }]),
    );

    expect(mistral.anfragen).toHaveLength(1);
    const [anfrage] = mistral.anfragen;
    expect(anfrage?.schluessel).toBe("mistral-turned");
    expect(anfrage?.body).toMatchObject({ model: "mistral-ocr-4-1", pages: [0], extract_header: true, extract_footer: true });
    expect(anfrage?.seitentexte).toEqual(["JAK-STAT"]);
    const [seite] = await seitenLesen(u.db, personId, dokumentId, [2]);
    expect(seite?.bildbeschreibung).toEqual({
      art: "abschrift",
      text: "# JAK-STAT\n\nText im Bild:\nIL-6R\nJAK1\n\nVerbindungen im Bild:\nIL-6R -> JAK1\n\nQuelle: Lehrbuch",
      fundstelleImWortlaut: false,
    });
    expect(u.api.anfragen).toHaveLength(0);
    expect(await verbrauchLesen(u.db, personId)).toContainEqual(
      expect.objectContaining({ anbieter: "mistral-ocr", modell: "mistral-ocr-4-1", zweck: "bildbeschreibung", kostenDollar: 0.005, modus: "turned" }),
    );
  });

  test("der eigene Mistral-Schlüssel der Person geht vor", async () => {
    const jev = jevAttrappe({ keines: 0.01, mistral: 0.9, bildmodell: 0.09 });
    const mistral = mistralAttrappe();
    u = await umgebungErstellen([], undefined, { jev: jev.fetch, mistral: mistral.fetch });
    const cookie = await personAnmelden(u, "eigen");
    const gespeichert = await u.anfrage("/api/dienstschluessel/mistral", { cookie, methode: "PUT", body: { schluessel: "mistral-eigen-1234" } });
    expect(gespeichert.status).toBe(200);
    const themaId = await themaAnlegen(u, cookie);
    expect((await hochladen(u, cookie, themaId, { name: "eigen.pdf", daten: pdfBauen([{ zeilen: ["JAK-STAT"], bild: true }]) })).status).toBe(201);

    expect(mistral.anfragen.at(-1)?.schluessel).toBe("mistral-eigen-1234");
    const personId = u.auftraege.at(-1)?.personId ?? "";
    expect(await verbrauchLesen(u.db, personId)).toContainEqual(expect.objectContaining({ anbieter: "mistral-ocr", modus: "eigenerSchluessel" }));
  });

  test("ausgeschaltet geht keine Seite an Mistral, auch mit eigenem Schlüssel; wieder an liest Mistral mit demselben Schlüssel (Ticket 562)", async () => {
    const jev = jevAttrappe({ keines: 0.01, mistral: 0.9, bildmodell: 0.09 });
    const mistral = mistralAttrappe();
    u = await umgebungErstellen(["bildseite-beschreibung.sse"], undefined, { jev: jev.fetch, mistral: mistral.fetch });
    const cookie = await personAnmelden(u, "aus");
    expect((await u.anfrage("/api/dienstschluessel/mistral", { cookie, methode: "PUT", body: { schluessel: "mistral-eigen-1234" } })).status).toBe(200);
    const themaId = await themaAnlegen(u, cookie);
    const schalten = async (an: boolean) => {
      expect((await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { mistralOcr: an } })).status).toBe(200);
    };

    await schalten(false);
    expect((await hochladen(u, cookie, themaId, { name: "aus.pdf", daten: pdfBauen([{ zeilen: ["Frank-Starling"], bild: true }]) })).status).toBe(201);
    expect(mistral.anfragen).toHaveLength(0);
    const auftrag = u.auftraege.at(-1);
    const [seite] = await seitenLesen(u.db, auftrag?.personId ?? "", auftrag?.dokumentId ?? "", [1]);
    expect(seite?.bildbeschreibung?.text).toBe(FRANK_STARLING);

    await schalten(true);
    expect((await hochladen(u, cookie, themaId, { name: "an.pdf", daten: pdfBauen([{ zeilen: ["JAK-STAT"], bild: true }]) })).status).toBe(201);
    expect(mistral.anfragen.map((a) => a.schluessel)).toEqual(["mistral-eigen-1234"]);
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
 * Attrappe der API von Jev: wählt die Option mit der höchsten Wahrscheinlichkeit aus `wahrscheinlichkeiten`.
 * `bilder` zählt pro Anfrage die mitgeschickten Bilder.
 */
function jevAttrappe(wahrscheinlichkeiten: Record<string, number>) {
  const bilder: number[] = [];
  const optionen: Record<string, string>[] = [];
  const wahl = Object.entries(wahrscheinlichkeiten).sort((a, b) => b[1] - a[1])[0]?.[0];
  const fetch = (_url: string | URL | Request, init?: RequestInit) => {
    const body = z
      .object({
        assets: z.record(z.string(), z.unknown()).optional(),
        questions: z.record(z.string(), z.object({ criteria: z.record(z.string(), z.string()) })),
      })
      .parse(JSON.parse(init?.body as string));
    bilder.push(Object.keys(body.assets ?? {}).length);
    optionen.push(...Object.values(body.questions).map((q) => q.criteria));
    const answers = { frage: { choice: wahl, probabilities: wahrscheinlichkeiten, confidence: 0.9 } };
    return Promise.resolve(new Response(JSON.stringify({ answers, usage: { input_tokens: 3400 } })));
  };
  return { bilder, optionen, fetch };
}

async function leserwahlenLesen(personId: string, dokumentId: string) {
  return alsPerson(u.db, personId, (tx) =>
    tx
      .select({ nr: leserwahl.nr, leser: leserwahl.leser, wahrscheinlichkeiten: leserwahl.wahrscheinlichkeiten })
      .from(leserwahl)
      .where(eq(leserwahl.dokumentId, dokumentId))
      .orderBy(leserwahl.nr),
  );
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
