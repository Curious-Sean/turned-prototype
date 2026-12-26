import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { bildkriteriumVorschlagSchema, dokumentSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 345, eigene Kriterien für Bildseiten (01-architektur.md, "Pipeline zum Einlesen", Punkt 4): Aus bis zu 3
// Beispielseiten schlägt das günstige Modell einen Satz vor. Es antwortet aus test/aufnahmen/, nie über eine echte API.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

/** Viel Text auf einer Seite: Sie geht beim Einlesen an kein Modell. */
const VIEL = Array.from({ length: 20 }, (_, i) => `Zeile ${String(i)} mit ausreichend viel erklärendem Text`);

async function pdfAnlegen(cookie: string): Promise<string> {
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, { name: "path.pdf", daten: pdfBauen([{ zeilen: VIEL }, { zeilen: VIEL }]) });
  return dokumentSchema.parse(await antwort.json()).id;
}

describe("Vorschlag aus Beispielseiten", () => {
  test("das günstige Modell sieht genau die markierten Seiten und schlägt einen Satz vor, der Aufruf zählt als Bildbeschreibung", async () => {
    u = await umgebungErstellen(["bildkriterium-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "ana");
    const dokumentId = await pdfAnlegen(cookie);

    const antwort = await u.anfrage("/api/bildkriterium/vorschlag", {
      cookie,
      body: { seiten: [{ dokumentId, seite: 1 }, { dokumentId, seite: 2 }] },
    });

    expect(antwort.status).toBe(200);
    expect(bildkriteriumVorschlagSchema.parse(await antwort.json())).toEqual({
      satz: "Diagramme, die Gene oder Signalwege als Listen oder Netze zeigen.",
    });
    expect(u.api.anfragen).toHaveLength(1);
    expect(JSON.stringify(u.api.anfragen[0]).match(/"type":"image"/g)).toHaveLength(2);
    const [person] = u.auftraege;
    expect(await verbrauchLesen(u.db, person?.personId ?? "")).toEqual([expect.objectContaining({ zweck: "bildbeschreibung" })]);
  });

  test("eine fremde Seite und mehr als 3 Seiten gehen an kein Modell", async () => {
    u = await umgebungErstellen(["bildkriterium-vorschlag.sse"]);
    const dokumentId = await pdfAnlegen(await personAnmelden(u, "ana"));
    const ben = await personAnmelden(u, "ben");

    const fremd = await u.anfrage("/api/bildkriterium/vorschlag", { cookie: ben, body: { seiten: [{ dokumentId, seite: 1 }] } });
    const vier = await u.anfrage("/api/bildkriterium/vorschlag", {
      cookie: ben,
      body: { seiten: [1, 1, 1, 1].map((seite) => ({ dokumentId, seite })) },
    });

    expect(fremd.status).toBe(404);
    expect(vier.status).toBe(400);
    expect(u.api.anfragen).toHaveLength(0);
  });
});
