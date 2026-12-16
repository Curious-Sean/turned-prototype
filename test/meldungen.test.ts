import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { administratorMachen } from "../src/server/konto";
import { meldungenSchema } from "../src/shared/schemas";
import { alleEreignisse, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 72: Meldungen aus dem Feedback-Fenster gehen anonym an den Gründer. Nur der Administrator liest sie.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen(["hallo.sse"]);
});
afterAll(async () => {
  await u.schliessen();
});

async function meldungenDesAdministrators(): Promise<ReturnType<typeof meldungenSchema.parse>> {
  const cookie = await personAnmelden(u, `admin${String(Math.random()).slice(2, 8)}`);
  const ich = await u.anfrage("/api/ich", { cookie });
  const { benutzername } = (await ich.json()) as { benutzername: string };
  await administratorMachen(u.auth, benutzername);
  const antwort = await u.anfrage("/api/admin/meldungen", { cookie });
  expect(antwort.status).toBe(200);
  return meldungenSchema.parse(await antwort.json());
}

describe("Eine Meldung führt nicht zur Person", () => {
  test("die Tabelle hat nur Ort, Kategorien, Freitext, Kontext, Fassung des Häkchens und Tag, ohne Fremdschlüssel", async () => {
    const db = new pg.Client({ connectionString: u.verwaltungUrl });
    await db.connect();
    try {
      const spalten = await db.query<{ name: string; typ: string }>(
        "SELECT column_name AS name, data_type AS typ FROM information_schema.columns WHERE table_name = 'meldung' ORDER BY column_name",
      );
      const fremd = await db.query("SELECT 1 FROM pg_constraint WHERE conrelid = 'meldung'::regclass AND contype = 'f'");

      expect(spalten.rows.map((s) => s.name)).toEqual(["freitext", "haekchen_fassung", "id", "kategorien", "kontext", "ort", "tag"]);
      // Nur der Tag, keine Uhrzeit: Sie liesse sich mit Protokollen der Person abgleichen.
      expect(spalten.rows.find((s) => s.name === "tag")?.typ).toBe("date");
      expect(fremd.rowCount).toBe(0);
    } finally {
      await db.end();
    }
  });

  test("ohne Häkchen geht nur Ort, Kategorien und Freitext, der Kontext bleibt leer", async () => {
    const cookie = await personAnmelden(u, "paula");
    const turny = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));
    const fertig = turny.at(-1);
    if (fertig?.art !== "fertig") throw new Error("Turny antwortete nicht");

    const antwort = await u.anfrage("/api/meldungen", {
      cookie,
      body: {
        ort: "turny",
        kategorien: ["frage_unklar"],
        freitext: "Ohne Kontext",
        kontextMitschicken: false,
        nachrichtId: fertig.nachricht.id,
      },
    });

    expect(antwort.status).toBe(204);
    const meldung = (await meldungenDesAdministrators()).find((m) => m.freitext === "Ohne Kontext");
    expect(meldung).toMatchObject({ ort: "turny", kategorien: ["frage_unklar"], kontext: null });
  });

  test("mit Häkchen geht eine Kopie der Turny-Nachricht mit Modell und Fassung des Prompts mit", async () => {
    const u2 = await umgebungErstellen(["hallo.sse"]);
    try {
      const cookie = await personAnmelden(u2, "rosa");
      const fertig = (await alleEreignisse(await u2.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }))).at(-1);
      if (fertig?.art !== "fertig") throw new Error("Turny antwortete nicht");

      await u2.anfrage("/api/meldungen", {
        cookie,
        body: { ort: "turny", kategorien: ["inhalt_falsch"], kontextMitschicken: true, nachrichtId: fertig.nachricht.id },
      });

      const admin = await personAnmelden(u2, "sven");
      await administratorMachen(u2.auth, "sven");
      const [meldung] = meldungenSchema.parse(await (await u2.anfrage("/api/admin/meldungen", { cookie: admin })).json());
      expect(meldung?.kontext).toEqual({
        wortlaut: "Hallo, ich bin Turny. Was möchtest du lernen?",
        modell: expect.stringMatching(/^anthropic\//) as string,
        promptFassung: expect.stringMatching(/^[0-9a-f]{12}$/) as string,
      });
    } finally {
      await u2.schliessen();
    }
  });

  test("andere als der Administrator bekommen 403", async () => {
    const cookie = await personAnmelden(u, "quirin");

    const antwort = await u.anfrage("/api/admin/meldungen", { cookie });

    expect(antwort.status).toBe(403);
  });
});
