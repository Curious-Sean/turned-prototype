import { expect, test } from "vitest";
import { KalenderAbrufFehler } from "../src/server/kalender-abruf";
import { jinaLeser } from "../src/server/jina";
import { seiteLesen, type Fensterabruf, type Webabruf } from "../src/server/webseite";
import { pdfBauen } from "./pdf";

// Ticket 708: der ganze Text einer Seite aus dem Web. Die übrigen Fälle prüft evidenz.test.ts an den Routen.

const VOLLTEXT = "Digoxin did not reduce overall mortality, but it reduced hospitalisation. ".repeat(20);

test("einen Artikel bei PubMed Central holt der Server über E-Utilities; fehlt dort der Volltext, bleibt der Auszug", async () => {
  const gerufen: string[] = [];
  const antwortet = (xml: string): Webabruf => (adresse) => {
    gerufen.push(adresse);
    return Promise.resolve({ daten: Buffer.from(xml), typ: "text/xml" });
  };
  const artikel = (body: string) => `<pmc-articleset><article><front><article-title>DIG</article-title></front>${body}</article></pmc-articleset>`;

  const inhalt = await seiteLesen("https://pmc.ncbi.nlm.nih.gov/articles/PMC123/", antwortet(artikel(`<body><sec><title>Results</title><p>${VOLLTEXT}</p></sec></body>`)));

  expect(gerufen).toEqual(["https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=123"]);
  expect(inhalt).toMatchObject({ art: "text", text: expect.stringContaining("Results") as string });
  expect(await seiteLesen("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC123/", antwortet(artikel("")))).toBe("gesperrt");
});

test("von PubMed holt der Server das Abstract über E-Utilities, es gilt nicht als ganzer Text", async () => {
  const gerufen: string[] = [];
  const xml = '<PubmedArticle><ArticleTitle>DIG</ArticleTitle><Abstract><AbstractText Label="RESULTS" NlmCategory="RESULTS">Mortality p&lt;0.05 was <i>unaffected</i>.</AbstractText></Abstract></PubmedArticle>';
  const inhalt = await seiteLesen("https://pubmed.ncbi.nlm.nih.gov/9036306/", (adresse) => {
    gerufen.push(adresse);
    return Promise.resolve({ daten: Buffer.from(xml), typ: "text/xml" });
  });

  expect(gerufen).toEqual(["https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=9036306"]);
  expect(inhalt).toEqual({ art: "abstract", text: expect.stringMatching(/DIG\s+RESULTS: Mortality p<0\.05 was unaffected\./) as string });
});

// Ticket 723: Was Turned ohne Fenster nicht lesen kann, liest die App in einem eigenen Fenster und speichert es als PDF.

test("lehnt eine Seite den Abruf ab, liest die App sie im Fenster, und das PDF der Seite wird der Inhalt", async () => {
  const lehntAb: Webabruf = () => Promise.reject(new KalenderAbrufFehler("nicht_erreichbar"));
  const pdf = pdfBauen([{ zeilen: ["Vitamine und Mineralien"] }]);
  const geoeffnet: string[] = [];
  const fenster: Fensterabruf = (adresse) => {
    geoeffnet.push(adresse);
    return Promise.resolve({ html: "<p>Vitamine</p>", pdf });
  };

  expect(await seiteLesen("https://www.amway.ch/", lehntAb, fenster)).toEqual({ art: "pdf", daten: pdf, seiten: 1 });
  expect(geoeffnet).toEqual(["https://www.amway.ch/"]);
});

test("baut eine Seite ihren Inhalt erst im Browser auf, liest sie die App im Fenster; eine Bezahlschranke bleibt gesperrt", async () => {
  const huelle: Webabruf = () => Promise.resolve({ daten: Buffer.from('<html><body><div id="app"></div><script src="app.js"></script></body></html>'), typ: "text/html" });
  const pdf = pdfBauen([{ zeilen: ["Artistry"] }, { zeilen: ["Make-up"] }]);
  const zeigt = (html: string): Fensterabruf => () => Promise.resolve({ html, pdf });

  expect(await seiteLesen("https://www.amway.ch/artistry", huelle, zeigt("<main>Artistry</main>"))).toEqual({ art: "pdf", daten: pdf, seiten: 2 });
  expect(await seiteLesen("https://example.org/bezahlt", huelle, zeigt('<script type="application/ld+json">{"isAccessibleForFree": false}</script>'))).toBe("gesperrt");
});

// Ticket 724: Kann Turned eine Seite weder selbst noch im Fenster lesen, liest Jina Reader sie, wenn die Person einen
// Schlüssel für Jina gespeichert hat.

test("ohne Fenster liest Jina Reader die Seite; eine Bezahlschranke bleibt gesperrt; ohne Schlüssel geht nichts an Jina", async () => {
  const lehntAb: Webabruf = () => Promise.reject(new KalenderAbrufFehler("nicht_erreichbar"));
  const anfragen: { adresse: string; kopf: Headers; body: URLSearchParams }[] = [];
  const jina = (html: string) => jinaLeser("jina_test", (adresse, init) => {
    anfragen.push({ adresse: adresse as string, kopf: new Headers(init?.headers), body: init?.body as URLSearchParams });
    return Promise.resolve(new Response(html, { headers: { "content-type": "text/plain; charset=utf-8" } }));
  });

  expect(await seiteLesen("https://www.amway.ch/", lehntAb, null, jina(`<main><p>${VOLLTEXT}</p></main>`))).toMatchObject({ art: "text", text: expect.stringContaining("Digoxin") as string });
  expect(anfragen).toHaveLength(1);
  expect(anfragen[0]?.adresse).toBe("https://r.jina.ai/");
  expect(anfragen[0]?.kopf.get("authorization")).toBe("Bearer jina_test");
  expect(anfragen[0]?.body.get("url")).toBe("https://www.amway.ch/");

  expect(await seiteLesen("https://example.org/bezahlt", lehntAb, null, jina(`<script type="application/ld+json">{"isAccessibleForFree": false}</script><p>${VOLLTEXT}</p>`))).toBe("gesperrt");
  expect(await seiteLesen("https://www.amway.ch/", lehntAb, null, null)).toBe("gesperrt");
});
