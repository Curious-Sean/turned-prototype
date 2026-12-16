import { afterEach, describe, expect, test } from "vitest";
import { fehlerSchema, lernzielListeSchema, lernzielSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 224: Die Person ändert auf der Themenseite den Wortlaut eines Lernziels und sein "Daran erkennst du es",
// Ausnahme vom Mockup, entschieden am 16.12.2026 vom Nutzer. Ihr Stand bleibt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const EINS = [{ wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }];

async function einLernziel(umgebung: Umgebung, cookie: string): Promise<{ themaId: string; id: string }> {
  const themaId = await themaAnlegen(umgebung, cookie);
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: EINS } });
  const [l] = lernzielListeSchema.parse(await antwort.json());
  if (!l) throw new Error("Kein Lernziel");
  return { themaId, id: l.id };
}

describe("Wortlaut eines Lernziels ändern, Ticket 224", () => {
  test("die Themenseite liest den neuen Wortlaut, Kurznummer, Stand und Priorität bleiben", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "nora");
    const { themaId, id } = await einLernziel(u, cookie);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'hinted', prioritaet = 'hoch' WHERE id = '${id}'`);

    const antwort = await u.anfrage(`/api/lernziele/${id}`, {
      methode: "PATCH",
      cookie,
      body: { wortlaut: " die drei häufigsten Ursachen nennen ", erkennbarAn: "nennt KHK, Hypertonie und Klappenfehler" },
    });

    expect(antwort.status).toBe(200);
    const erwartet = {
      id,
      kurznummer: "L1",
      wortlaut: "die drei häufigsten Ursachen nennen",
      erkennbarAn: "nennt KHK, Hypertonie und Klappenfehler",
      stand: "hinted",
      prioritaet: "hoch",
    };
    expect(lernzielSchema.parse(await antwort.json())).toMatchObject(erwartet);
    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(lernzielListeSchema.parse(await gelesen.json())).toMatchObject([erwartet]);
  });

  test("ohne Wortlaut oder mit zu langem Text speichert der Server nichts", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "otto");
    const { themaId, id } = await einLernziel(u, cookie);

    for (const body of [
      { wortlaut: "  ", erkennbarAn: "" },
      { wortlaut: "x".repeat(301), erkennbarAn: "" },
      { wortlaut: "kurz", erkennbarAn: "x".repeat(501) },
    ]) {
      const antwort = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body });
      expect(antwort.status).toBe(400);
      expect(fehlerSchema.parse(await antwort.json()).code).toBe("ungueltige_eingabe");
    }
    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(lernzielListeSchema.parse(await gelesen.json())).toMatchObject([{ wortlaut: "die Ursachen nennen", erkennbarAn: "" }]);
  });
});
