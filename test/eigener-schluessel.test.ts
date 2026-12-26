import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { fehlerSchema, modellzugangSchema, profilSchema } from "../src/shared/schemas";
import { alleEreignisse, personAnmelden, TESTPREIS, umgebungErstellen, type Umgebung, turnyFragen } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 51: Eigener API-Schlüssel pro Person (ADR 0007). In den Einstellungen wählt die Person zwischen "Modell von
// turned" und "Eigener Schlüssel". Der Schlüssel liegt verschlüsselt in der Datenbank.

const SCHLUESSEL = "sk-or-v1-geheim-abcd1234";

async function zeilenRoh(u: Umgebung): Promise<unknown[]> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<Record<string, unknown>>("SELECT * FROM eigener_schluessel")).rows;
  } finally {
    await c.end();
  }
}

async function personIdVon(u: Umgebung, benutzername: string): Promise<string> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    const { rows } = await c.query<{ id: string }>("SELECT id FROM person WHERE username = $1", [benutzername]);
    return rows[0]?.id ?? "";
  } finally {
    await c.end();
  }
}

async function stand(u: Umgebung, cookie: string) {
  const antwort = await u.anfrage("/api/modellzugang", { cookie });
  expect(antwort.status).toBe(200);
  return modellzugangSchema.parse(await antwort.json());
}

describe("Schlüssel speichern", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen(["openrouter/hallo.sse"]);
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("ohne Schlüssel gilt Modell von turned", async () => {
    const cookie = await personAnmelden(u, "ohne");

    expect((await stand(u, cookie)).stand).toEqual({ modus: "turned" });
  });

  test("ein gespeicherter Schlüssel liegt nur verschlüsselt in der Datenbank und erscheint nur gekürzt", async () => {
    const cookie = await personAnmelden(u, "mit");

    const antwort = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-sonnet-5.5", guenstig: null, schluessel: SCHLUESSEL },
    });

    expect(antwort.status).toBe(200);
    expect((await stand(u, cookie)).stand).toEqual({
      modus: "eigenerSchluessel",
      anbieter: "openrouter",
      gut: "anthropic/claude-sonnet-5.5",
      guenstig: null,
      endung: "1234",
    });
    const roh = JSON.stringify(await zeilenRoh(u));
    expect(roh).not.toContain("geheim");
    expect(roh).not.toContain(SCHLUESSEL);
  });
});

describe("Prüfaufruf beim Speichern", () => {
  let u: Umgebung;
  let cookie: string;
  beforeAll(async () => {
    u = await umgebungErstellen([
      "openrouter/hallo.sse",
      { datei: "openrouter/schluessel-ungueltig.json", status: 401 },
      "openrouter/hallo.sse",
      "openrouter/hallo.sse",
    ]);
    cookie = await personAnmelden(u, "pia");
  });
  afterAll(async () => {
    await u.schliessen();
  });

  const speichern = (body: unknown) => u.anfrage("/api/modellzugang", { cookie, methode: "PUT", body });

  test("lehnt der Anbieter den Schlüssel ab, bleibt der alte Zustand", async () => {
    await speichern({ anbieter: "openrouter", gut: "anthropic/claude-sonnet-5.5", guenstig: null, schluessel: "sk-alt-0001" });

    const abgelehnt = await speichern({ anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: null, schluessel: "sk-neu-0002" });

    expect(abgelehnt.status).toBe(400);
    const fehler = fehlerSchema.parse(await abgelehnt.json());
    expect(fehler.code).toBe("schluessel_abgelehnt");
    expect(fehler.meldung).toContain("User not found");
    expect((await stand(u, cookie)).stand).toMatchObject({ gut: "anthropic/claude-sonnet-5.5", endung: "0001" });
  });

  test("der Prüfaufruf geht mit dem neuen Schlüssel an das gewählte Modell, ohne Daten der Person", async () => {
    const vorher = u.api.anfragen.length;

    await speichern({ anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: null, schluessel: "sk-neu-0003" });

    expect(u.api.anfragen.slice(vorher)).toEqual([
      expect.objectContaining({ model: "anthropic/claude-opus-5.5", messages: [{ role: "user", content: "Antworte nur mit OK." }] }),
    ]);
    expect(u.api.kopfzeilen.at(-1)?.get("authorization")).toBe("Bearer sk-neu-0003");
    expect((await stand(u, cookie)).stand).toMatchObject({ gut: "anthropic/claude-opus-5.5", endung: "0003" });
  });

  test("ohne neuen Schlüssel prüft und behält der Server den gespeicherten, beim selben Anbieter", async () => {
    const antwort = await speichern({ anbieter: "openrouter", gut: "anthropic/claude-haiku-5.5", guenstig: null });

    expect(antwort.status).toBe(200);
    expect(u.api.kopfzeilen.at(-1)?.get("authorization")).toBe("Bearer sk-neu-0003");
    expect((await stand(u, cookie)).stand).toMatchObject({ gut: "anthropic/claude-haiku-5.5", endung: "0003" });
  });

  test("ein neuer Anbieter braucht einen neuen Schlüssel", async () => {
    const antwort = await speichern({ anbieter: "anthropic", gut: "claude-opus-5-5", guenstig: null });

    expect(antwort.status).toBe(400);
    expect((await stand(u, cookie)).stand).toMatchObject({ anbieter: "openrouter" });
  });

  test("ein Modell ausserhalb der Auswahl lehnt der Server ab, ohne Aufruf", async () => {
    const vorher = u.api.anfragen.length;

    const antwort = await speichern({ anbieter: "google", gut: "gemini-3.1-flash-image", guenstig: null, schluessel: "sk-x" });

    expect(antwort.status).toBe(400);
    expect(u.api.anfragen.length).toBe(vorher);
  });
});

describe("Gateway nach Modus", () => {
  let u: Umgebung;
  beforeAll(async () => {
    // Kostenlimit 0: Im Modus "Modell von turned" ist es sofort erreicht.
    u = await umgebungErstellen(
      // Je Person mit eigenem Schlüssel ein Prüfaufruf und eine Antwort.
      Array.from({ length: 6 }, () => "openrouter/hallo.sse"),
      undefined,
      { startwert: 0, katalog: { preis: (_anbieter, modell) => (modell === "openrouter/auto" ? undefined : TESTPREIS) } },
    );
  });
  afterAll(async () => {
    await u.schliessen();
  });

  async function personMitSchluessel(name: string, gut: string): Promise<string> {
    const cookie = await personAnmelden(u, name);
    const antwort = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut, guenstig: null, schluessel: `sk-${name}-9876` },
    });
    expect(antwort.status).toBe(200);
    return cookie;
  }

  test("mit eigenem Schlüssel antwortet Turny über Schlüssel und Modell der Person, ohne Kostenlimit", async () => {
    const cookie = await personMitSchluessel("eva", "anthropic/claude-sonnet-5.5");

    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect(ereignisse.at(-1)?.art).toBe("fertig");
    expect(u.api.anfragen.at(-1)).toMatchObject({ model: "anthropic/claude-sonnet-5.5" });
    expect(u.api.kopfzeilen.at(-1)?.get("authorization")).toBe("Bearer sk-eva-9876");
  });

  test("tokenverbrauch hält den Modus fest", async () => {
    const cookie = await personMitSchluessel("ida", "anthropic/claude-sonnet-5.5");
    await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect((await verbrauchLesen(u.db, await personIdVon(u, "ida"))).map((v) => v.modus)).toEqual(["eigenerSchluessel"]);
  });

  test("ein Modell ohne Preis antwortet, seine Kosten bleiben leer", async () => {
    const cookie = await personMitSchluessel("ole", "openrouter/auto");

    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect(ereignisse.at(-1)?.art).toBe("fertig");
    expect((await verbrauchLesen(u.db, await personIdVon(u, "ole"))).map((v) => v.kostenDollar)).toEqual([null]);
  });

  test("im Modus Modell von turned gilt das Kostenlimit weiter", async () => {
    const cookie = await personAnmelden(u, "tim");

    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect(ereignisse.at(-1)?.art).toBe("pausiert");
  });
});

describe("Auswahllisten", () => {
  let u: Umgebung;
  let cookie: string;
  beforeAll(async () => {
    // Prüfaufrufe: zwei für lea mit günstigem Modell, einer für max.
    u = await umgebungErstellen(Array.from({ length: 3 }, () => "openrouter/hallo.sse"));
    cookie = await personAnmelden(u, "lea");
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("zeigen alle fünf Anbieter, auch ohne Schlüssel von turned, und Modelle ohne Preis", async () => {
    const { auswahl } = await stand(u, cookie);

    expect(auswahl.gut.map((a) => a.anbieter)).toEqual(["anthropic", "openai", "mistral", "google", "openrouter"]);
    const openrouter = auswahl.gut.find((a) => a.anbieter === "openrouter")?.modelle ?? [];
    expect(openrouter).toContainEqual({
      id: "openrouter/auto",
      name: expect.any(String) as string,
      eingabe: null,
      ausgabe: null,
      bilder: true,
    });
    expect(openrouter.find((m) => m.id === "anthropic/claude-opus-5.5")?.eingabe).toBeGreaterThan(0);
  });

  test("filtern nach Fähigkeiten wie für das gute und das günstige Modell", async () => {
    const { auswahl } = await stand(u, cookie);
    const ids = (art: "gut" | "guenstig", anbieter: string) =>
      auswahl[art].find((a) => a.anbieter === anbieter)?.modelle.map((m) => m.id) ?? [];

    // Ohne Bilder als Eingabe nur für das gute, mit Angabe für den Hinweis (Ticket 264). Ohne Werkzeuge nur für das günstige.
    const nemotron = auswahl.gut.find((a) => a.anbieter === "openrouter")?.modelle.find((m) => m.id === "nvidia/nemotron-3.5-lightning");
    expect(nemotron?.bilder).toBe(false);
    expect(ids("guenstig", "openrouter")).not.toContain("nvidia/nemotron-3.5-lightning");
    expect(ids("gut", "openai")).not.toContain("gpt-image-2");
    expect(ids("guenstig", "openai")).toContain("gpt-image-2");
  });

  test("ein gewähltes günstiges Modell prüft der Server mit und Hilfsaufgaben laufen darüber", async () => {
    const vorher = u.api.anfragen.length;

    const antwort = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: "qwen/qwen3.7-flash", schluessel: "sk-lea" },
    });

    expect(antwort.status).toBe(200);
    expect(u.api.anfragen.slice(vorher).map((a) => (a as { model: string }).model)).toEqual([
      "anthropic/claude-opus-5.5",
      "qwen/qwen3.7-flash",
    ]);
    const id = await personIdVon(u, "lea");
    expect(await u.eigenerSchluessel.zugang(id, "guenstig")).toMatchObject({ modell: "qwen/qwen3.7-flash" });
  });

  test("ohne günstiges Modell übernimmt das gute", async () => {
    const cookieOhne = await personAnmelden(u, "max");
    await u.anfrage("/api/modellzugang", {
      cookie: cookieOhne,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: null, schluessel: "sk-max" },
    });

    expect(await u.eigenerSchluessel.zugang(await personIdVon(u, "max"), "guenstig")).toMatchObject({
      modell: "anthropic/claude-opus-5.5",
    });
  });
});

describe("Kosten im Profil", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen(Array.from({ length: 4 }, () => "openrouter/hallo.sse"), undefined, {
      katalog: { preis: (_anbieter, modell) => (modell === "openrouter/auto" ? undefined : TESTPREIS) },
    });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  async function profil(cookie: string) {
    return profilSchema.parse(await (await u.anfrage("/api/profil", { cookie })).json()).verbrauch;
  }

  async function mitSchluesselAntworten(cookie: string, gut: string) {
    await u.anfrage("/api/modellzugang", { cookie, methode: "PUT", body: { anbieter: "openrouter", gut, guenstig: null, schluessel: "sk-1" } });
    await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));
  }

  test("ein Aufruf ohne Preis macht die Kosten des Monats unbekannt", async () => {
    const cookie = await personAnmelden(u, "uli");

    await mitSchluesselAntworten(cookie, "openrouter/auto");

    expect((await profil(cookie)).dollarMonat).toBeNull();
  });

  test("Kosten mit eigenem Schlüssel zählen im Monat, aber nicht im Kostenlimit der Woche", async () => {
    const cookie = await personAnmelden(u, "vera");

    await mitSchluesselAntworten(cookie, "anthropic/claude-sonnet-5.5");

    const v = await profil(cookie);
    expect(v.dollarMonat).toBeGreaterThan(0);
    expect(v.restWoche).toBe(v.limitWoche);
  });
});

describe("Schlüssel löschen", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen(["openrouter/hallo.sse", "hallo.sse"]);
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("Löschen entfernt den Schlüssel und schaltet zurück auf Modell von turned", async () => {
    const cookie = await personAnmelden(u, "rea");
    await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: null, schluessel: "sk-rea-5555" },
    });

    const antwort = await u.anfrage("/api/modellzugang", { cookie, methode: "DELETE" });

    expect(antwort.status).toBe(200);
    expect(modellzugangSchema.parse(await antwort.json()).stand).toEqual({ modus: "turned" });
    expect(await zeilenRoh(u)).toEqual([]);
    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));
    expect(ereignisse.at(-1)?.art).toBe("fertig");
    expect(u.api.kopfzeilen.at(-1)?.get("x-api-key")).toBe("nur-fuer-tests");
  });

  test("Löschen ohne gespeicherten Schlüssel geht ebenfalls", async () => {
    const cookie = await personAnmelden(u, "sam");

    const antwort = await u.anfrage("/api/modellzugang", { cookie, methode: "DELETE" });

    expect(antwort.status).toBe(200);
  });
});

describe("ohne SCHLUESSEL_GEHEIMNIS", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen([], undefined, { ohneSchluesselGeheimnis: true });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("bietet der Server den eigenen Schlüssel nicht an und speichert keinen", async () => {
    const cookie = await personAnmelden(u, "kai");

    const antwort = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: null, schluessel: "sk-kai" },
    });

    expect(antwort.status).toBe(400);
    expect((await stand(u, cookie)).verfuegbar).toBe(false);
    expect(u.api.anfragen).toEqual([]);
  });
});

describe("Daten herunterladen", () => {
  // Entscheidung des Gründers, 14.12.2026: Der Export enthält den Schlüssel nicht, auch nicht verschlüsselt, nur Anbieter,
  // Modelle, die letzten vier Zeichen und den Zeitpunkt der Änderung (05-transparenz-datenschutz.md, "Herausgabe").
  let u: Umgebung;
  beforeAll(async () => {
    // Prüfaufrufe: je einer für das gute und das günstige Modell.
    u = await umgebungErstellen(["openrouter/hallo.sse", "openrouter/hallo.sse"]);
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("enthält Anbieter, Modelle, Endung und Zeitpunkt, aber den Schlüssel weder im Klartext noch verschlüsselt", async () => {
    const cookie = await personAnmelden(u, "exa");
    const gespeichert = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-sonnet-5.5", guenstig: "qwen/qwen3.7-flash", schluessel: SCHLUESSEL },
    });
    expect(gespeichert.status).toBe(200);
    const verschluesselt = String((await zeilenRoh(u) as { schluessel: string }[])[0]?.schluessel);

    const antwort = await u.anfrage("/api/export", { cookie });

    expect(antwort.status).toBe(200);
    const dateien = zipLesen(new Uint8Array(await antwort.arrayBuffer()));
    const zeilen = JSON.parse(new TextDecoder().decode(dateien.get("Tabellen/eigener_schluessel.json"))) as Record<string, unknown>[];
    expect(zeilen).toEqual([
      {
        anbieter: "openrouter",
        modell_gut: "anthropic/claude-sonnet-5.5",
        modell_guenstig: "qwen/qwen3.7-flash",
        endung: "1234",
        geaendert_am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown,
      },
    ]);
    const alles = [...dateien.values()].map((d) => new TextDecoder().decode(d)).join("\n");
    expect(alles).not.toContain(SCHLUESSEL);
    expect(alles).not.toContain(verschluesselt);
  });
});
