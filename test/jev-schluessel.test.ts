import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { modelleOrdnen } from "../src/server/entscheidermodelle";
import { verbrauchLesen } from "../src/server/gateway";
import { dienstschluesselSchema, fehlerSchema, profilSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 202: Eigener Schlüssel für Jev von TypeSafe, entschieden am 15.12.2026 vom Gründer. Nur der Schlüssel, keine
// Adresse und kein Modell. Entschieden am 16.12.2026 (Option A): Der Jev-Schlüssel gilt unabhängig vom Modus für die
// Sprachmodelle. Aufrufe über den Schlüssel der Person zählen nicht zum Kostenlimit.

const SCHLUESSEL = "ts-person-geheim-wxyz9876";
const WAHLFRAGE = { a: { anweisung: "?", optionen: { ja: "j", nein: "n" } } };

/**
 * Die API von Jev als Attrappe. Sie hält Schlüssel und Inhalt jeder Anfrage fest. `ablehnen` lehnt einen Schlüssel ab,
 * wie TypeSafe es mit HTTP 401 tut. Jede Wahl meldet 1 000 000 Eingabe-Tokens, das kostet laut `JEV_PREIS` 0.042 Dollar.
 */
function jevAttrappe(ablehnen: string[] = []) {
  const anfragen: { schluessel: string; body: { state: string; questions: Record<string, unknown> } }[] = [];
  const fetch = (_url: string | URL | Request, init?: RequestInit) => {
    const schluessel = (new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, "");
    const body = JSON.parse(init?.body as string) as { state: string; questions: Record<string, unknown> };
    anfragen.push({ schluessel, body });
    if (ablehnen.includes(schluessel)) return Promise.resolve(new Response(JSON.stringify({ error: "invalid api key" }), { status: 401 }));
    const answers = Object.fromEntries(
      Object.keys(body.questions).map((id) => [id, { choice: "ja", probabilities: { ja: 0.9, nein: 0.1 }, confidence: 0.9 }]),
    );
    return Promise.resolve(new Response(JSON.stringify({ model: "jev-1.14.0", answers, usage: { input_tokens: 1_000_000, output_tokens: 10 } })));
  };
  return { anfragen, fetch };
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

async function zeilenRoh(u: Umgebung): Promise<unknown[]> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<Record<string, unknown>>("SELECT * FROM dienstschluessel")).rows;
  } finally {
    await c.end();
  }
}

const PFAD = "/api/dienstschluessel/typesafe";

async function stand(u: Umgebung, cookie: string) {
  const antwort = await u.anfrage("/api/dienstschluessel", { cookie });
  expect(antwort.status).toBe(200);
  return dienstschluesselSchema.parse(await antwort.json());
}

describe("Jev-Schlüssel speichern, ersetzen und löschen", () => {
  let u: Umgebung;
  let cookie: string;
  const api = jevAttrappe(["ts-falsch-0000"]);
  beforeAll(async () => {
    u = await umgebungErstellen([], undefined, { jev: api.fetch });
    cookie = await personAnmelden(u, "mia");
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("ohne Schlüssel läuft Jev über turned", async () => {
    const cookie = await personAnmelden(u, "ohne");

    expect(await stand(u, cookie)).toMatchObject({ verfuegbar: { typesafe: true, deepgram: true }, typesafe: null, deepgram: null });
  });

  test("der Prüfaufruf geht mit dem neuen Schlüssel an Jev, ohne Daten der Person; gespeichert liegt er nur verschlüsselt", async () => {
    const vorher = api.anfragen.length;

    const antwort = await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });

    expect(antwort.status).toBe(200);
    expect(dienstschluesselSchema.parse(await antwort.json()).typesafe).toEqual({ endung: "9876", modell: null });
    const pruefung = api.anfragen.slice(vorher);
    expect(pruefung).toHaveLength(1);
    expect(pruefung[0]?.schluessel).toBe(SCHLUESSEL);
    expect(pruefung[0]?.body.state).toBe("Prüfaufruf von turned.");
    const roh = JSON.stringify(await zeilenRoh(u));
    expect(roh).not.toContain(SCHLUESSEL);
    expect(roh).not.toContain("geheim");
  });

  test("ein Prüfaufruf hält nichts in tokenverbrauch fest", async () => {
    expect(await verbrauchLesen(u.db, await personIdVon(u, "mia"))).toEqual([]);
  });

  test("lehnt TypeSafe den neuen Schlüssel ab, bleibt der alte", async () => {

    const antwort = await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: "ts-falsch-0000" } });

    expect(antwort.status).toBe(400);
    const fehler = fehlerSchema.parse(await antwort.json());
    expect(fehler.code).toBe("schluessel_abgelehnt");
    expect(fehler.meldung).toContain("401");
    expect((await stand(u, cookie)).typesafe).toEqual({ endung: "9876", modell: null });
  });

  test("ein neuer Schlüssel ersetzt den alten", async () => {

    await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: "ts-neu-5555" } });

    expect((await stand(u, cookie)).typesafe).toEqual({ endung: "5555", modell: null });
    expect(await zeilenRoh(u)).toHaveLength(1);
  });

  test("Löschen entfernt den Schlüssel, danach läuft Jev wieder über turned", async () => {

    const antwort = await u.anfrage(PFAD, { cookie, methode: "DELETE" });

    expect(antwort.status).toBe(200);
    expect(dienstschluesselSchema.parse(await antwort.json()).typesafe).toBeNull();
    expect(await zeilenRoh(u)).toEqual([]);
    await u.jev.waehlen("Lage", WAHLFRAGE, { personId: await personIdVon(u, "mia"), sessionId: randomUUID() });
    expect(api.anfragen.at(-1)?.schluessel).toBe("ts-turned");
  });
});

describe("Jev-Aufrufe und Kostenlimit", () => {
  let u: Umgebung;
  const api = jevAttrappe();
  beforeAll(async () => {
    // Ein Prüfaufruf für den eigenen Schlüssel der Sprachmodelle.
    u = await umgebungErstellen(["openrouter/hallo.sse"], undefined, { jev: api.fetch });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  async function verbrauch(cookie: string) {
    return profilSchema.parse(await (await u.anfrage("/api/profil", { cookie })).json()).verbrauch;
  }

  test("Modus Modell von turned mit Jev-Schlüssel: Jev läuft über den Schlüssel der Person und zählt nicht zum Limit", async () => {
    const cookie = await personAnmelden(u, "tom");
    expect((await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } })).status).toBe(200);
    const personId = await personIdVon(u, "tom");

    await u.jev.waehlen("Lage", WAHLFRAGE, { personId, sessionId: randomUUID() });

    expect(api.anfragen.at(-1)?.schluessel).toBe(SCHLUESSEL);
    const zeilen = await verbrauchLesen(u.db, personId);
    expect(zeilen.map((z) => [z.anbieter, z.modus])).toEqual([["typesafe", "eigenerSchluessel"]]);
    expect(zeilen[0]?.kostenDollar).toBeCloseTo(0.042, 10);
    const v = await verbrauch(cookie);
    expect(v.restWoche).toBe(v.limitWoche);
  });

  test("Modus Eigener Schlüssel ohne Jev-Schlüssel: Jev läuft über turned und zählt zum Limit", async () => {
    const cookie = await personAnmelden(u, "ana");
    const modell = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "openrouter", gut: "anthropic/claude-sonnet-5.5", guenstig: null, schluessel: "sk-or-ana" },
    });
    expect(modell.status).toBe(200);
    const personId = await personIdVon(u, "ana");

    await u.jev.waehlen("Lage", WAHLFRAGE, { personId, sessionId: randomUUID() });

    expect(api.anfragen.at(-1)?.schluessel).toBe("ts-turned");
    expect((await verbrauchLesen(u.db, personId)).map((z) => [z.anbieter, z.modus])).toEqual([["typesafe", "turned"]]);
    const v = await verbrauch(cookie);
    expect(v.limitWoche - v.restWoche).toBeCloseTo(0.042, 10);
  });
});

describe("Daten herunterladen", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen([], undefined, { jev: jevAttrappe().fetch });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("nennt Dienst, Endung und Zeitpunkt, aber den Schlüssel weder im Klartext noch verschlüsselt", async () => {
    const cookie = await personAnmelden(u, "exa");
    await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });
    const verschluesselt = String((await zeilenRoh(u) as { schluessel: string }[])[0]?.schluessel);

    const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));

    const zeilen = JSON.parse(new TextDecoder().decode(dateien.get("Tabellen/dienstschluessel.json"))) as unknown;
    expect(zeilen).toEqual([{ dienst: "typesafe", endung: "9876", geaendert_am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown }]);
    const alles = [...dateien.values()].map((d) => new TextDecoder().decode(d)).join("\n");
    expect(alles).not.toContain(SCHLUESSEL);
    expect(alles).not.toContain(verschluesselt);
  });
});

describe("ohne SCHLUESSEL_GEHEIMNIS", () => {
  let u: Umgebung;
  const api = jevAttrappe();
  beforeAll(async () => {
    u = await umgebungErstellen([], undefined, { jev: api.fetch, ohneSchluesselGeheimnis: true });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("bietet der Server den Jev-Schlüssel nicht an und speichert keinen", async () => {
    const cookie = await personAnmelden(u, "kai");

    const antwort = await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });

    expect(antwort.status).toBe(400);
    expect(await stand(u, cookie)).toMatchObject({ verfuegbar: { typesafe: false, deepgram: false }, typesafe: null, deepgram: null });
    expect(api.anfragen).toEqual([]);
  });
});

// Ticket 683
describe("Entscheidungsmodell bei OpenRouter", () => {
  const MODELL = "perplexity/pplx-decider-v1.3:free";
  let u: Umgebung;
  const anfragen: { url: string; schluessel: string; body: { model: string; state: unknown; provider?: unknown } }[] = [];
  /** Wie OpenRouter: Das Modell "ohne/wahrscheinlichkeiten" nennt nur die Wahl. */
  const fetch = (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as { model: string; state: unknown; questions: Record<string, { type: string; criteria?: Record<string, string> }> };
    anfragen.push({ url: url as string, schluessel: (new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, ""), body });
    const answers: unknown = Object.fromEntries(
      Object.entries(body.questions).map(([id, f]) => {
        if (f.type === "noul") return [id, { type: "noul", noul: 0.9 }];
        const choice = Object.keys(f.criteria ?? {})[0] ?? "";
        return [id, { type: "choice", choice, ...(body.model === "ohne/wahrscheinlichkeiten" ? {} : { probabilities: { [choice]: 0.9 }, confidence: 0.9 }) }];
      }),
    );
    return Promise.resolve(new Response(JSON.stringify({ model: body.model, answers, usage: { input_tokens: 100, output_tokens: 1, cost: 0.002 } })));
  };
  beforeAll(async () => {
    u = await umgebungErstellen([], undefined, { jev: fetch });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("Schlüssel und Modell gelten für alle Aufrufe der Person, mit den Kosten von OpenRouter und ohne Anbieter, die speichern", async () => {
    const cookie = await personAnmelden(u, "lea");
    const antwort = await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: "sk-or-lea-1234", modell: MODELL } });
    expect(dienstschluesselSchema.parse(await antwort.json()).typesafe).toEqual({ endung: "1234", modell: MODELL });
    const personId = await personIdVon(u, "lea");

    await u.jev.waehlen("Lage", WAHLFRAGE, { personId, sessionId: randomUUID() });
    await u.jev.bildWaehlen(new Uint8Array([1, 2]), WAHLFRAGE.a, { personId, sessionId: null });

    for (const a of anfragen) {
      expect(a).toMatchObject({ url: "https://openrouter.ai/api/v1/decisions", schluessel: "sk-or-lea-1234", body: { model: MODELL, provider: { data_collection: "deny" } } });
    }
    expect(anfragen.at(-1)?.body.state).toEqual(["bild:", { type: "image_url", image_url: { url: "data:image/png;base64,AQI=" } }]);
    const zeilen = await verbrauchLesen(u.db, personId);
    expect(zeilen.map((z) => [z.anbieter, z.modell, z.modus, z.kostenDollar])).toEqual([
      ["openrouter", MODELL, "eigenerSchluessel", 0.002],
      ["openrouter", MODELL, "eigenerSchluessel", 0.002],
    ]);
  });

  test("ein anderes Modell braucht den Schlüssel nicht nochmals, ein Schlüssel von TypeSafe geht aber nie an OpenRouter", async () => {
    const cookie = await personAnmelden(u, "nora");
    await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: "sk-or-nora-5678", modell: MODELL } });
    expect((await u.anfrage(PFAD, { cookie, methode: "PUT", body: { modell: "liquid/d1.3" } })).status).toBe(200);
    expect(anfragen.at(-1)).toMatchObject({ schluessel: "sk-or-nora-5678", body: { model: "liquid/d1.3" } });

    await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });
    const vorher = anfragen.length;
    expect((await u.anfrage(PFAD, { cookie, methode: "PUT", body: { modell: MODELL } })).status).toBe(400);
    expect(anfragen).toHaveLength(vorher);
    expect((await stand(u, cookie)).typesafe).toEqual({ endung: "9876", modell: null });
  });

  test("ein Modell ohne Wahrscheinlichkeiten lässt sich nicht speichern", async () => {
    const cookie = await personAnmelden(u, "udo");
    const antwort = await u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel: "sk-or-udo-0000", modell: "ohne/wahrscheinlichkeiten" } });
    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("schluessel_abgelehnt");
    expect((await stand(u, cookie)).typesafe).toBeNull();
  });
});

test("die Liste der Modelle nennt kostenlose zuerst und lässt Verweise auf andere Modelle weg", () => {
  const m = (id: string, prompt: string, ein: string[]) => ({ id, name: id, pricing: { prompt, completion: "0" }, architecture: { input_modalities: ein } });
  expect(modelleOrdnen({ data: [m("b/teuer", "0.0000001", ["text"]), m("a/billig", "0.00000002", ["text", "image"]), m("~a/neustes", "0", ["text"]), m("c/x:free", "0", ["text"])] })).toEqual([
    { id: "c/x:free", name: "c/x:free", eingabeDollar: 0, gratis: true, bilder: false },
    { id: "a/billig", name: "a/billig", eingabeDollar: expect.closeTo(0.02, 5) as number, gratis: false, bilder: true },
    { id: "b/teuer", name: "b/teuer", eingabeDollar: expect.closeTo(0.1, 5) as number, gratis: false, bilder: false },
  ]);
});
