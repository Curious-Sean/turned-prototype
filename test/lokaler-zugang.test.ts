import pg from "pg";
import { afterEach, describe, expect, test } from "vitest";
import type { Auftrag } from "../src/server/gateway";
import { adressePruefen } from "../src/server/lokaler-zugang";
import { lokaleModelleSchema, modellzugangSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 634: Turny über einen Modellserver unter eigener Adresse. Der Server ist nachgestellt.

const SCHLUESSEL = "sk-lokal-geheim-4711";

interface Aufruf {
  adresse: string;
  schluessel: string | null;
  koerper: { model?: string; tools?: unknown; response_format?: unknown; messages?: { role: string; content: unknown }[] };
}

/** Ein Modellserver, der "Chat Completions" als Strom beantwortet. `kann` steuert, was das Modell beherrscht. */
class Modellserver {
  aufrufe: Aufruf[] = [];
  kann = { text: true, form: true, werkzeuge: true, bild: true };
  laeuft = true;
  verlangt: string | null = null;
  /** Falsch: Der Server lehnt jede Anfrage mit Denkstufe ab. */
  kenntDenkstufen = true;

  fetch: typeof globalThis.fetch = (ziel, init) => {
    if (!this.laeuft) return Promise.reject(new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) }));
    const adresse = ziel instanceof Request ? ziel.url : String(ziel);
    const koerper = (typeof init?.body === "string" ? JSON.parse(init.body) : {}) as Aufruf["koerper"];
    const schluessel = new Headers(init?.headers).get("authorization");
    this.aufrufe.push({ adresse, schluessel, koerper });
    if (this.verlangt !== null && schluessel !== `Bearer ${this.verlangt}`) return Promise.resolve(Response.json({ error: { message: "Invalid key" } }, { status: 401 }));
    if (adresse.endsWith("/models")) return Promise.resolve(Response.json({ data: [{ id: "qwen" }, { id: "gemma" }] }));
    return Promise.resolve(this.#antwort(koerper));
  };

  #antwort(k: Aufruf["koerper"]): Response {
    const letzte = k.messages?.at(-1);
    const inhalt = JSON.stringify(letzte?.content ?? "");
    if (!this.kann.text) return Response.json({ error: { message: `model not loaded, key ${SCHLUESSEL}` } }, { status: 404 });
    if (!this.kenntDenkstufen && "reasoning_effort" in k) return Response.json({ error: { message: "unknown field reasoning_effort" } }, { status: 400 });
    if (k.response_format) return this.kann.form ? strom({ content: '{"tage":7}' }) : Response.json({ error: { message: "response_format unsupported" } }, { status: 400 });
    if (JSON.stringify(k.tools ?? "").includes("raumnummer") && letzte?.role !== "tool" && this.kann.werkzeuge) {
      return strom({ tool_calls: [{ index: 0, id: "a1", type: "function", function: { name: "raumnummer", arguments: '{"vorlesung":"Anatomie"}' } }] }, "tool_calls");
    }
    if (inhalt.includes("image_url")) return this.kann.bild ? strom({ content: "Rot" }) : Response.json({ error: { message: "no vision" } }, { status: 400 });
    return strom({ content: "<think>kurz überlegen</think>Hallo aus dem Modellserver" });
  }
}

function strom(delta: object, ende = "stop"): Response {
  const teil = (d: object, finish: string | null, mehr = {}) =>
    `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "qwen", choices: [{ index: 0, delta: d, finish_reason: finish }], ...mehr })}\n\n`;
  const text = teil({ role: "assistant", ...delta }, null) + teil({}, ende, { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }) + "data: [DONE]\n\n";
  return new Response(text, { headers: { "content-type": "text/event-stream" } });
}

let u: Umgebung;
let server: Modellserver;
let cookie = "";
let personId = "";

async function abfragen<T extends object>(sql: string): Promise<T[]> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<T>(sql)).rows;
  } finally {
    await c.end();
  }
}

async function starten(nutzbar = true) {
  server = new Modellserver();
  u = await umgebungErstellen([], undefined, { lokal: { fetch: server.fetch, nutzbar } });
  cookie = await personAnmelden(u, "anna");
  personId = (await abfragen<{ id: string }>("SELECT id FROM person WHERE username = 'anna'"))[0]?.id ?? "";
}

const WAHL = { adresse: "127.0.0.1:8080", gut: "qwen", guenstig: "qwen" };
const einschalten = (mehr: object = {}) => u.anfrage("/api/modellzugang/lokal", { cookie, methode: "PUT", body: { ...WAHL, ...mehr } });
const lesen = async () => modellzugangSchema.parse(await (await u.anfrage("/api/modellzugang", { cookie })).json());
const auftrag = (mehr: Partial<Auftrag> = {}): Auftrag => ({
  personId,
  zweck: "gespraech",
  regeln: "Du bist Turny.",
  rahmen: "",
  verlauf: [{ rolle: "person", text: "Hallo" }],
  ...mehr,
});
const nichts = () => Promise.resolve();

describe("Adresse", () => {
  test("http nur auf diesem Computer, sonst https, ohne Pfad gilt /v1", () => {
  expect(adressePruefen(" 127.0.0.1:8080 ")).toBe("http://127.0.0.1:8080/v1");
  expect(adressePruefen("http://localhost:11434/v1/")).toBe("http://localhost:11434/v1");
  expect(adressePruefen("http://[::1]:1234")).toBe("http://[::1]:1234/v1");
  expect(adressePruefen("https://ki.example.org/api")).toBe("https://ki.example.org/api");
  for (const a of ["http://192.168.1.5:8080/v1", "http://localhost.example.org", "http://127.0.0.1.example.org", "ftp://127.0.0.1", "http://a:b@127.0.0.1", "http://127.0.0.1/v1?x=1", "http://"]) {
    expect(() => adressePruefen(a), a).toThrow();
  }
  });
});

describe("Lokale KI", () => {
  afterEach(async () => {
    await u.schliessen();
  });

  test("nennt die Modelle, prüft vor dem Einschalten und Turny antwortet ohne das Denken", async () => {
    await starten();
    const liste = await u.anfrage("/api/modellzugang/lokal/modelle", { cookie, body: { adresse: "127.0.0.1:8080" } });
    expect(lokaleModelleSchema.parse(await liste.json())).toEqual({ adresse: "http://127.0.0.1:8080/v1", modelle: ["qwen", "gemma"] });

    const neu = modellzugangSchema.parse(await (await einschalten()).json());
    expect(neu.stand).toEqual({ modus: "lokal", adresse: "http://127.0.0.1:8080/v1", gut: "qwen", guenstig: "qwen", endung: "" });
    expect(neu.lokal?.ergebnisse.map((e) => [e.punkt, e.geht])).toEqual([["text", "ja"], ["form", "ja"], ["werkzeuge", "ja"], ["bild", "ja"]]);

    server.aufrufe = [];
    const antwort = await u.gateway.antworten(auftrag(), nichts);
    expect(antwort).toBe("Hallo aus dem Modellserver");
    expect(server.aufrufe.map((a) => a.adresse)).toEqual(["http://127.0.0.1:8080/v1/chat/completions"]);
    // Kein Anbieter von Turned bekam etwas.
    expect(u.api.anfragen).toHaveLength(0);
  });

  test("die tiefste Denkstufe geht mit, und lehnt der Server sie ab, geht die Anfrage ohne sie, Ticket 798", async () => {
    await starten();
    await einschalten();
    server.aufrufe = [];
    await u.gateway.antworten(auftrag({ denktiefe: "tiefste" }), nichts);
    expect(server.aufrufe.map((a) => a.koerper)).toEqual([expect.objectContaining({ reasoning_effort: "none" })]);

    server.kenntDenkstufen = false;
    server.aufrufe = [];
    expect(await u.gateway.antworten(auftrag({ denktiefe: "tiefste" }), nichts)).toBe("Hallo aus dem Modellserver");
    expect(server.aufrufe.map((a) => "reasoning_effort" in a.koerper)).toEqual([true, false]);
  });

  test("der Schlüssel liegt verschlüsselt, gilt nur für seine Adresse und steht nicht im Export", async () => {
    await starten();
    server.verlangt = SCHLUESSEL;
    expect((await einschalten()).status).toBe(400);
    const neu = modellzugangSchema.parse(await (await einschalten({ schluessel: SCHLUESSEL })).json());
    expect(neu.stand).toMatchObject({ modus: "lokal", endung: "4711" });
    expect(JSON.stringify(neu)).not.toContain(SCHLUESSEL);
    const zeilen = JSON.stringify(await abfragen("SELECT * FROM lokaler_zugang"));
    expect(zeilen).toContain("127.0.0.1");
    expect(zeilen).not.toContain(SCHLUESSEL);

    server.aufrufe = [];
    await u.anfrage("/api/modellzugang/lokal/modelle", { cookie, body: { adresse: "https://fremd.example.org/v1" } });
    await u.anfrage("/api/modellzugang/lokal/modelle", { cookie, body: { adresse: WAHL.adresse } });
    expect(server.aufrufe.map((a) => a.schluessel)).toEqual([null, `Bearer ${SCHLUESSEL}`]);

    const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));
    expect(JSON.stringify([...dateien].map(([n, d]) => [n, new TextDecoder().decode(d)]))).not.toContain(SCHLUESSEL);
  });

  test("antwortet das Modell nicht, bleibt alles beim Alten und die Meldung verrät den Schlüssel nicht", async () => {
    await starten();
    server.kann.text = false;
    const antwort = await einschalten({ schluessel: SCHLUESSEL });
    expect(antwort.status).toBe(400);
    const text = await antwort.text();
    expect(text).toContain("model not loaded");
    expect(text).not.toContain(SCHLUESSEL);
    expect((await lesen()).stand.modus).not.toBe("lokal");
  });

  test("läuft der Modellserver nicht mehr, sagt die Meldung das und Turny wechselt nicht den Anbieter", async () => {
    await starten();
    await einschalten();
    server.laeuft = false;
    await expect(u.gateway.antworten(auftrag(), nichts)).rejects.toMatchObject({ anbieter: "lokal" });
    expect(u.api.anfragen).toHaveLength(0);
    const suche = await u.anfrage("/api/modellzugang/lokal/modelle", { cookie, body: { adresse: WAHL.adresse } });
    expect(await suche.text()).toContain("antwortet nichts");
  });

  test("Ausschalten geht zurück zum Standard", async () => {
    await starten();
    await einschalten();
    const neu = modellzugangSchema.parse(await (await u.anfrage("/api/modellzugang/lokal", { cookie, methode: "DELETE" })).json());
    expect(neu.stand.modus).not.toBe("lokal");
    expect(neu.lokal).toEqual({ nutzbar: true, ergebnisse: [] });
  });

  test("läuft Turned nicht nur auf diesem Computer, gibt es den Weg nicht", async () => {
    await starten(false);
    expect((await lesen()).lokal).toBeNull();
    expect((await einschalten()).status).toBe(400);
    expect((await u.anfrage("/api/modellzugang/lokal/modelle", { cookie, body: { adresse: WAHL.adresse } })).status).toBe(400);
    expect(server.aufrufe).toHaveLength(0);
  });
});
