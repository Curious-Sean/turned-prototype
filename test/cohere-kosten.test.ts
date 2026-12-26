import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { suchergebnisSchema } from "../src/shared/schemas";
import { cohereAttrappe, type CohereAttrappe } from "./cohere-attrappe";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 158: Embeddings und Reranker von Cohere zählen zum Kostenlimit der Person (01-architektur.md, "Kostenlimit").
// Preise: Embed 5 Fast 0.08 Dollar, Rerank 5 Fast 0.02 Dollar je Million Eingabe-Tokens (Vercel AI Gateway und
// OpenRouter, gelesen am 16.12.2026). Die Attrappe meldet 1000 Tokens je eingebettetem Text und 2000 je Rerank.

let u: Umgebung;
let cohere: CohereAttrappe;
afterEach(async () => {
  await u.schliessen();
});

async function personVon(cookie: string): Promise<string> {
  const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

async function suchen(cookie: string, anfrage: string) {
  const antwort = await u.anfrage(`/api/suche?${new URLSearchParams({ q: anfrage }).toString()}`, { cookie });
  expect(antwort.status).toBe(200);
  return suchergebnisSchema.parse(await antwort.json());
}

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Die Herzinsuffizienz ist eine Pumpstörung."] }, { zeilen: ["Die Niere filtert."] }]) };

describe("Kosten von Cohere", () => {
  test("Upload und Suche stehen mit Tokens und Dollar im Verbrauch der Person und zählen zum Limit", async () => {
    cohere = cohereAttrappe();
    u = await umgebungErstellen([], undefined, { cohere });
    const cookie = await personAnmelden(u, "cora");
    expect((await hochladen(u, cookie, await themaAnlegen(u, cookie), SKRIPT)).status).toBe(201);

    await suchen(cookie, "Herzschwäche");

    const vonCohere = (await verbrauchLesen(u.db, await personVon(cookie))).filter((v) => v.anbieter === "cohere");
    expect(vonCohere).toEqual([
      expect.objectContaining({ modell: "embed-v5.0-fast", zweck: "einbetten", eingabeTokens: 2000, kostenDollar: 0.00016, modus: "turned" }),
      expect.objectContaining({ modell: "embed-v5.0-fast", zweck: "suche", eingabeTokens: 1000, kostenDollar: 0.00008, modus: "turned" }),
      expect.objectContaining({ modell: "rerank-v5.0-fast", zweck: "suche", eingabeTokens: 2000, kostenDollar: 0.00004, modus: "turned" }),
    ]);
  });

  test("bei erreichtem Limit geht kein Aufruf an Cohere, die Suche findet nach Wortlaut", async () => {
    cohere = cohereAttrappe();
    u = await umgebungErstellen([], undefined, { cohere, startwert: 0 });
    const cookie = await personAnmelden(u, "nils");
    expect((await hochladen(u, cookie, await themaAnlegen(u, cookie), SKRIPT)).status).toBe(201);

    const { treffer } = await suchen(cookie, "Herzinsuffizienz");

    expect(cohere.anfragen).toEqual([]);
    expect(treffer.map((t) => t.seite)).toEqual([1]);
  });

  // Ticket 332: Mit eigenem Cohere-Schlüssel laufen Upload und Suche darüber und zählen nicht zum Kostenlimit.
  test("mit eigenem Schlüssel gehen die Aufrufe über ihn, im Modus eigenerSchluessel und trotz erreichtem Limit", async () => {
    cohere = cohereAttrappe();
    u = await umgebungErstellen([], undefined, { cohere, startwert: 0 });
    const cookie = await personAnmelden(u, "ida");
    const gespeichert = await u.anfrage("/api/dienstschluessel/cohere", { cookie, methode: "PUT", body: { schluessel: "co-eigen-1234" } });
    expect(gespeichert.status).toBe(200);
    expect((await hochladen(u, cookie, await themaAnlegen(u, cookie), SKRIPT)).status).toBe(201);

    await suchen(cookie, "Herzschwäche");

    // Prüfaufruf beim Speichern, Einbetten beim Upload, Einbetten und Rerank bei der Suche.
    expect(cohere.anfragen.map((a) => a.schluessel)).toEqual(["co-eigen-1234", "co-eigen-1234", "co-eigen-1234", "co-eigen-1234"]);
    const vonCohere = (await verbrauchLesen(u.db, await personVon(cookie))).filter((v) => v.anbieter === "cohere");
    expect(vonCohere.map((v) => v.modus)).toEqual(["eigenerSchluessel", "eigenerSchluessel", "eigenerSchluessel"]);
  });
});
