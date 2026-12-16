import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { embeddingsNachholen } from "../src/server/bedeutung";
import { seitentexteErneuern } from "../src/server/dokumente/einleser";
import { dokumentSchema, suchergebnisSchema, type Suchergebnis } from "../src/shared/schemas";
import { cohereAttrappe, type CohereAttrappe } from "./cohere-attrappe";
import { pdfBauen, type TestSeite } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Suche nach Bedeutung, Ticket 30 (ADR 0004, Ergänzung vom 11.12.2026; 01-architektur.md, "Material und Suche").
// Beim Upload bekommt jede Seite ein Embedding von Cohere. Die Suche verbindet BM25, Teilwörter und Embeddings, danach
// ordnet der Reranker die besten Treffer neu. Cohere ist hier eine Attrappe, siehe cohere-attrappe.ts.

let u: Umgebung;
let cohere: CohereAttrappe;
beforeAll(async () => {
  cohere = cohereAttrappe();
  u = await umgebungErstellen([], undefined, { cohere });
});
afterAll(async () => {
  await u.schliessen();
});
beforeEach(() => {
  cohere.embedAus = false;
  cohere.rerankAus = false;
  delete cohere.rangfolge;
});

async function pdfHochladen(cookie: string, themaId: string, name: string, seiten: TestSeite[]): Promise<string> {
  const antwort = await hochladen(u, cookie, themaId, { name, daten: pdfBauen(seiten) });
  expect(antwort.status).toBe(201);
  return dokumentSchema.parse(await antwort.json()).id;
}

async function suchen(cookie: string, anfrage: string): Promise<Suchergebnis> {
  const antwort = await u.anfrage(`/api/suche?${new URLSearchParams({ q: anfrage }).toString()}`, { cookie });
  expect(antwort.status).toBe(200);
  return suchergebnisSchema.parse(await antwort.json());
}

/** Zwölf Seiten ohne Bezug zum Herz, Seite 9 nennt die Herzinsuffizienz. */
const SKRIPT: TestSeite[] = Array.from({ length: 12 }, (_, i) => ({
  zeilen: i === 8 ? ["Kardiologie", "Die Herzinsuffizienz ist eine Pumpstörung."] : [`Seite ${String(i + 1)} über die Niere`],
}));

describe("Bedeutung statt Wortlaut", () => {
  test("'Herzschwäche' findet die Seite zu 'Herzinsuffizienz' unter den ersten fünf (S12 Nr. 2)", async () => {
    const cookie = await personAnmelden(u, "lena");
    const id = await pdfHochladen(cookie, await themaAnlegen(u, cookie), "skript.pdf", SKRIPT);

    const { treffer, bedeutung } = await suchen(cookie, "Herzschwäche");

    expect(bedeutung).toBe("bereit");
    expect(treffer.slice(0, 5).map((t) => [t.dokumentId, t.seite])).toContainEqual([id, 9]);
  });
});

describe("Bis die Embeddings fertig sind", () => {
  test("fällt Cohere beim Upload aus, zeigt die Suche 'wird vorbereitet', bis das Nachholen sie einbettet", async () => {
    const cookie = await personAnmelden(u, "mara");
    cohere.embedAus = true;
    const id = await pdfHochladen(cookie, await themaAnlegen(u, cookie), "skript.pdf", SKRIPT);
    cohere.embedAus = false;

    const vorher = await suchen(cookie, "Herzschwäche");
    expect(vorher.bedeutung).toBe("wird_vorbereitet");
    expect(vorher.treffer.map((t) => t.seite)).not.toContain(9);

    const nachgeholt = await embeddingsNachholen({ db: u.db, bedeutung: u.bedeutung, verwaltungUrl: u.verwaltungUrl });
    expect(nachgeholt.offen).toBe(0);

    const nachher = await suchen(cookie, "Herzschwäche");
    expect(nachher.bedeutung).toBe("bereit");
    expect(nachher.treffer.slice(0, 5).map((t) => [t.dokumentId, t.seite])).toContainEqual([id, 9]);
  });

  test("ohne Cohere auf dem Server meldet die Suche 'aus' und findet nur Wortlaut", async () => {
    const ohne = await umgebungErstellen();
    try {
      const cookie = await personAnmelden(ohne, "nils");
      const antwort = await hochladen(ohne, cookie, await themaAnlegen(ohne, cookie), { name: "s.pdf", daten: pdfBauen(SKRIPT) });
      expect(antwort.status).toBe(201);
      const ergebnis = suchergebnisSchema.parse(await (await ohne.anfrage("/api/suche?q=Herzinsuffizienz", { cookie })).json());
      expect(ergebnis.bedeutung).toBe("aus");
      expect(ergebnis.treffer.map((t) => t.seite)).toEqual([9]);
    } finally {
      await ohne.schliessen();
    }
  });
});

describe("Modelle fest eingetragen", () => {
  test("Embeddings mit embed-v5.0-fast, Seiten als Dokument, die Anfrage als Suchanfrage; Reranker rerank-v5.0-fast", async () => {
    const cookie = await personAnmelden(u, "olga");
    await pdfHochladen(cookie, await themaAnlegen(u, cookie), "s.pdf", [{ zeilen: ["Epistaxis bei Kindern"] }]);
    const seit = cohere.anfragen.length;

    await suchen(cookie, "Nasenbluten");

    const neu = cohere.anfragen.slice(seit);
    expect(neu.map((a) => [a.pfad, a.koerper.model, a.koerper.input_type ?? null])).toEqual([
      ["/v2/embed", "embed-v5.0-fast", "search_query"],
      ["/v2/rerank", "rerank-v5.0-fast", null],
    ]);
    const beimUpload = cohere.anfragen.slice(0, seit).filter((a) => a.koerper.texts?.some((t) => t.includes("Epistaxis")));
    expect(beimUpload.map((a) => [a.koerper.model, a.koerper.input_type, a.koerper.output_dimension])).toEqual([
      ["embed-v5.0-fast", "search_document", 1024],
    ]);
    expect(new Set(cohere.anfragen.map((a) => a.schluessel))).toEqual(new Set(["co-test"]));
  });
});

describe("Reranker", () => {
  /** Drei Seiten, alle mit "Epistaxis". BM25 setzt die mit dem Wort dreimal zuerst. */
  const SEITEN: TestSeite[] = [
    { zeilen: ["Epistaxis Epistaxis Epistaxis"] },
    { zeilen: ["Epistaxis und Tamponade"] },
    { zeilen: ["Epistaxis, Koagulopathie bei Leberzirrhose"] },
  ];

  test("er ordnet die besten Treffer neu", async () => {
    const cookie = await personAnmelden(u, "pia");
    await pdfHochladen(cookie, await themaAnlegen(u, cookie), "nase.pdf", SEITEN);
    cohere.rangfolge = (_anfrage, dokumente) => {
      const leber = dokumente.findIndex((d) => d.includes("Leberzirrhose"));
      return [leber, ...dokumente.map((_, i) => i).filter((i) => i !== leber)];
    };

    expect((await suchen(cookie, "Epistaxis")).treffer[0]?.seite).toBe(3);
  });

  test("fällt er aus, kommen die Treffer ohne Neuordnung", async () => {
    const cookie = await personAnmelden(u, "ole");
    await pdfHochladen(cookie, await themaAnlegen(u, cookie), "nase.pdf", SEITEN);
    cohere.rerankAus = true;

    const { treffer } = await suchen(cookie, "Epistaxis");

    expect(treffer.map((t) => t.seite)).toEqual([1, 2, 3]);
  });
});

describe("Ausfall der Embeddings", () => {
  test("fällt das Embedding-Modell bei der Suche aus, sucht sie mit BM25 und Teilwörtern weiter", async () => {
    const cookie = await personAnmelden(u, "max");
    const id = await pdfHochladen(cookie, await themaAnlegen(u, cookie), "skript.pdf", SKRIPT);
    cohere.embedAus = true;

    const nachWort = await suchen(cookie, "insuffizienz");
    const nachSinn = await suchen(cookie, "Herzschwäche");

    expect(nachWort.treffer.map((t) => [t.dokumentId, t.seite])).toEqual([[id, 9]]);
    expect(nachSinn.treffer).toEqual([]);
  });
});

describe("Embeddings bleiben", () => {
  test("erneuert turned den Seitentext eines PDFs, findet die Suche die Seite weiter nach Bedeutung, ohne neu einzubetten", async () => {
    const cookie = await personAnmelden(u, "ute");
    const id = await pdfHochladen(cookie, await themaAnlegen(u, cookie), "skript.pdf", SKRIPT);
    const auftrag = u.auftraege.at(-1);
    if (!auftrag) throw new Error("Kein Auftrag an den Worker");
    // Text wie vor Ticket 49, ohne Zeilenumbrüche. Das Erneuern ersetzt dann jede Seite.
    await u.alsVerwaltung(`UPDATE seite SET text = replace(text, E'\\n', '') WHERE dokument_id = '${id}'`);
    const seit = cohere.anfragen.length;

    expect(await seitentexteErneuern(u, auftrag)).toBeGreaterThan(0);

    expect(cohere.anfragen.length).toBe(seit);
    const { treffer, bedeutung } = await suchen(cookie, "Herzschwäche");
    expect(bedeutung).toBe("bereit");
    expect(treffer.slice(0, 5).map((t) => [t.dokumentId, t.seite])).toContainEqual([id, 9]);
  });
});
