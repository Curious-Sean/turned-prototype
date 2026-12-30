import { expect, test } from "vitest";
import { seiteLesen, type Webabruf } from "../src/server/webseite";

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
