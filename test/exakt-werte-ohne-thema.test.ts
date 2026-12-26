import { afterEach, describe, expect, test } from "vitest";
import { exaktVorschlagSchema, sessionSchema } from "../src/shared/schemas";
import { hochladen, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 422, entschieden am 23.12.2026 vom Gründer: Eine Session ohne Thema bekommt das Feld Exakt-Werte in "Neue
// Session", mit Umschreibung, Vorschlag und Streichen wie beim Thema. Die Session gibt es dabei noch nicht.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "elektrolyte.txt", daten: "Normwerte im Serum: Kalium 3,5–5,0 mmol/l, Natrium 135–145 mmol/l." };

describe("Exakt-Werte in Neue Session ohne Thema", () => {
  test("Turny schlägt zur Umschreibung die Zahlen aus dem gewählten Material vor", async () => {
    u = await umgebungErstellen(["exakt-werte-vorschlag.sse"]);
    const lena = await personAnmelden(u, "lena");
    const { id } = (await (await hochladen(u, lena, null, SKRIPT)).json()) as { id: string };

    const antwort = await u.anfrage("/api/exakt-werte/vorschlag", {
      cookie: lena,
      body: { dokumentIds: [id], umschreibung: "alle Normwerte der Elektrolyte", bisher: [] },
    });

    expect(antwort.status).toBe(200);
    expect(exaktVorschlagSchema.array().parse(await antwort.json())).toEqual([
      { wert: "3,5–5,0 mmol/l", bedeutung: "Normwert Kalium im Serum", fundstelle: "S. 1", dokument: "elektrolyte.txt", gestrichen: false },
      { wert: "135–145 mmol/l", bedeutung: "Normwert Natrium im Serum", fundstelle: "S. 1", dokument: "elektrolyte.txt", gestrichen: false },
    ]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("<umschreibung>\\nalle Normwerte der Elektrolyte\\n</umschreibung>");
    // Ein Dokument, das sie nicht wählen darf, gibt es für sie nicht.
    const fremd = await u.anfrage("/api/exakt-werte/vorschlag", {
      cookie: await personAnmelden(u, "mara"),
      body: { dokumentIds: [id], umschreibung: "Normwerte", bisher: [] },
    });
    expect(fremd.status).toBe(404);
  });

  test("die Exakt-Werte aus dem Dialog gelten nach dem Start für Turny, gestrichene Zahlen und die Umschreibung nicht", async () => {
    u = await umgebungErstellen(["plan-ohne-thema.sse"]);
    const lena = await personAnmelden(u, "lena");
    const gestartet = await u.anfrage("/api/sessions", {
      cookie: lena,
      body: {
        themaId: null,
        schwerpunkt: "wie ein EKG entsteht",
        exaktWerte: "Calcium 2,2–2,6 mmol/l\nalle Normwerte der Elektrolyte",
        exaktVorschlaege: [
          { wert: "3,5–5,0 mmol/l", bedeutung: "Normwert Kalium", fundstelle: "S. 1", dokument: "elektrolyte.txt", gestrichen: false },
          { wert: "135–145 mmol/l", bedeutung: "Normwert Natrium", fundstelle: "S. 1", dokument: "elektrolyte.txt", gestrichen: true },
        ],
      },
    });
    expect(gestartet.status).toBe(201);
    const { id } = sessionSchema.parse(await gestartet.json());

    await u.anfrage(`/api/sessions/${id}/plan`, { cookie: lena, methode: "POST" });

    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain("Exakt-Werte: Calcium 2,2–2,6 mmol/l; 3,5–5,0 mmol/l (Normwert Kalium)");
    expect(anfrage).not.toContain("135–145");
  });
});
