import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { dienstschluesselSchema, fehlerSchema, profilSchema, umschriftSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 203: Die Umschrift des Mikrofons läuft über Deepgram, mit dem Schlüssel von turned oder einem eigenen der Person
// (entschieden am 15.12.2026 vom Gründer). Aufrufe über turned zählen zum Kostenlimit, über den Schlüssel der Person
// nicht (entschieden am 16.12.2026, Option A). Deepgram antwortet hier nur als Attrappe.

/** Ein kurzes WAV: Kopf und ein paar Abtastwerte Stille. Was drin ist, prüft der Server nicht. */
const WAV = new Uint8Array([...new TextEncoder().encode("RIFF\x24\x00\x00\x00WAVEfmt "), 0, 0, 0, 0]);

const TEXT = "Die Vorlast dehnt die Kammer, dann steigt das Schlagvolumen.";

interface DeepgramAnfrage {
  url: URL;
  schluessel: string;
  typ: string | null;
  laenge: number;
}

/**
 * Die API von Deepgram als Attrappe. Sie hält Adresse, Schlüssel und Inhalt jeder Anfrage fest. Jede Umschrift dauert
 * `sekunden`. `ablehnen` lehnt einen Schlüssel ab, wie Deepgram es mit HTTP 401 tut.
 */
function deepgramAttrappe({ sekunden = 90, ablehnen = [] as string[], text = TEXT } = {}) {
  const anfragen: DeepgramAnfrage[] = [];
  const fetch = async (eingabe: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const schluessel = (headers.get("authorization") ?? "").replace(/^Token /, "");
    const body = init?.body;
    const laenge = body instanceof Uint8Array ? body.byteLength : body instanceof Blob ? body.size : 0;
    anfragen.push({ url: new URL(eingabe instanceof Request ? eingabe.url : eingabe), schluessel, typ: headers.get("content-type"), laenge });
    if (ablehnen.includes(schluessel)) {
      return Promise.resolve(new Response(JSON.stringify({ err_code: "INVALID_AUTH", err_msg: "Invalid credentials." }), { status: 401 }));
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          metadata: { request_id: "r1", duration: sekunden, channels: 1 },
          results: { channels: [{ alternatives: [{ transcript: text, confidence: 0.98 }] }] },
        }),
      ),
    );
  };
  return { anfragen, fetch };
}

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

function umschreiben(cookie: string): Promise<Response> {
  const formular = new FormData();
  formular.set("ton", new File([new Uint8Array(WAV)], "aufnahme.wav", { type: "audio/wav" }));
  return u.anfrage("/api/umschrift", { cookie, body: formular });
}

async function personId(cookie: string): Promise<string> {
  return (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
}

describe("Umschrift über den Schlüssel von turned", () => {
  test("die Aufnahme geht an Deepgram, der Text kommt zurück, die Zeile in tokenverbrauch nennt Dauer, Kosten und Modus turned", async () => {
    const api = deepgramAttrappe({ sekunden: 90 });
    u = await umgebungErstellen([], undefined, { deepgram: api.fetch });
    const cookie = await personAnmelden(u, "mia");

    const antwort = await umschreiben(cookie);

    expect(antwort.status).toBe(200);
    expect(umschriftSchema.parse(await antwort.json())).toEqual({ text: TEXT });
    expect(api.anfragen).toHaveLength(1);
    const [anfrage] = api.anfragen;
    expect(anfrage?.schluessel).toBe("dg-turned");
    expect(anfrage?.typ).toBe("audio/wav");
    expect(anfrage?.laenge).toBe(WAV.byteLength);
    // Deepgram nutzt die Aufnahme nicht zum Trainieren (Model Improvement Program).
    expect(anfrage?.url.searchParams.get("mip_opt_out")).toBe("true");
    expect(u.api.anfragen).toHaveLength(0);
    const zeilen = await verbrauchLesen(u.db, await personId(cookie));
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]).toMatchObject({ anbieter: "deepgram", zweck: "umschrift", modus: "turned", tonSekunden: 90, eingabeTokens: null });
    // 1.5 Minuten zu 0.0052 Dollar pro Minute, Nova-3 Multilingual laut deepgram.com/pricing.
    expect(zeilen[0]?.kostenDollar).toBeCloseTo(0.0078, 10);
  });
});

describe("ohne DEEPGRAM_API_KEY", () => {
  test("zeigt das Mikrofon einen Fehler und nimmt keinen anderen Anbieter", async () => {
    const api = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: api.fetch, ohneDeepgramSchluessel: true });
    const cookie = await personAnmelden(u, "ohne");

    const antwort = await umschreiben(cookie);

    expect(antwort.status).toBe(503);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("kein_schluessel");
    expect(api.anfragen).toEqual([]);
    expect(u.api.anfragen).toEqual([]);
  });
});

const PFAD = "/api/dienstschluessel/deepgram";
const SCHLUESSEL = "dg-person-geheim-abcd1234";

async function stand(cookie: string) {
  const antwort = await u.anfrage("/api/dienstschluessel", { cookie });
  expect(antwort.status).toBe(200);
  return dienstschluesselSchema.parse(await antwort.json());
}

async function speichern(cookie: string, schluessel = SCHLUESSEL): Promise<Response> {
  return u.anfrage(PFAD, { cookie, methode: "PUT", body: { schluessel } });
}

describe("eigener Deepgram-Schlüssel", () => {
  test("der Prüfaufruf schickt Stille mit dem neuen Schlüssel an Deepgram, nichts in tokenverbrauch, gespeichert nur die Endung sichtbar", async () => {
    const api = deepgramAttrappe({ sekunden: 0.5, text: "" });
    u = await umgebungErstellen([], undefined, { deepgram: api.fetch });
    const cookie = await personAnmelden(u, "mia");

    const antwort = await speichern(cookie);

    expect(antwort.status).toBe(200);
    expect(dienstschluesselSchema.parse(await antwort.json()).deepgram).toEqual({ endung: "1234" });
    expect(api.anfragen).toHaveLength(1);
    expect(api.anfragen[0]?.schluessel).toBe(SCHLUESSEL);
    expect(api.anfragen[0]?.url.searchParams.get("mip_opt_out")).toBe("true");
    // Eine halbe Sekunde Stille: 44 Bytes Kopf und 16 000 Bytes Abtastwerte.
    expect(api.anfragen[0]?.laenge).toBe(16_044);
    expect(await verbrauchLesen(u.db, await personId(cookie))).toEqual([]);
    expect((await stand(cookie)).typesafe).toBeNull();
  });

  test("lehnt Deepgram den Schlüssel ab, bleibt der alte, und die Person sieht den Grund", async () => {
    u = await umgebungErstellen([], undefined, { deepgram: deepgramAttrappe({ ablehnen: ["dg-falsch-0000"] }).fetch });
    const cookie = await personAnmelden(u, "mia");
    await speichern(cookie);

    const antwort = await speichern(cookie, "dg-falsch-0000");

    expect(antwort.status).toBe(400);
    const fehler = fehlerSchema.parse(await antwort.json());
    expect(fehler.code).toBe("schluessel_abgelehnt");
    expect(fehler.meldung).toContain("Deepgram");
    expect(fehler.meldung).toContain("Invalid credentials.");
    expect((await stand(cookie)).deepgram).toEqual({ endung: "1234" });
  });

  test("mit eigenem Schlüssel läuft die Umschrift darüber, auch ohne Schlüssel von turned, und zählt nicht zum Kostenlimit", async () => {
    const api = deepgramAttrappe({ sekunden: 60 });
    u = await umgebungErstellen([], undefined, { deepgram: api.fetch, ohneDeepgramSchluessel: true });
    const cookie = await personAnmelden(u, "tom");
    expect((await speichern(cookie)).status).toBe(200);

    const antwort = await umschreiben(cookie);

    expect(antwort.status).toBe(200);
    expect(umschriftSchema.parse(await antwort.json())).toEqual({ text: TEXT });
    expect(api.anfragen.at(-1)?.schluessel).toBe(SCHLUESSEL);
    const zeilen = await verbrauchLesen(u.db, await personId(cookie));
    expect(zeilen.map((z) => [z.anbieter, z.modus, z.tonSekunden])).toEqual([["deepgram", "eigenerSchluessel", 60]]);
    expect(zeilen[0]?.kostenDollar).toBeCloseTo(0.0052, 10);
    const v = profilSchema.parse(await (await u.anfrage("/api/profil", { cookie })).json()).verbrauch;
    expect(v.restWoche).toBe(v.limitWoche);
  });

  test("nach dem Löschen läuft die Umschrift wieder über turned", async () => {
    const api = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: api.fetch });
    const cookie = await personAnmelden(u, "ana");
    await speichern(cookie);

    const antwort = await u.anfrage(PFAD, { cookie, methode: "DELETE" });

    expect(antwort.status).toBe(200);
    expect(dienstschluesselSchema.parse(await antwort.json()).deepgram).toBeNull();
    await umschreiben(cookie);
    expect(api.anfragen.at(-1)?.schluessel).toBe("dg-turned");
  });

  test("Daten herunterladen nennt Dienst und Endung, aber nicht den Schlüssel", async () => {
    u = await umgebungErstellen([], undefined, { deepgram: deepgramAttrappe().fetch });
    const cookie = await personAnmelden(u, "exa");
    await speichern(cookie);

    const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));

    const zeilen = JSON.parse(new TextDecoder().decode(dateien.get("Tabellen/dienstschluessel.json"))) as unknown;
    expect(zeilen).toEqual([{ dienst: "deepgram", endung: "1234", geaendert_am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown }]);
    const alles = [...dateien.values()].map((d) => new TextDecoder().decode(d)).join("\n");
    expect(alles).not.toContain(SCHLUESSEL);
  });
});

describe("Kostenlimit", () => {
  test("ist es erreicht, geht über den Schlüssel von turned keine Aufnahme an Deepgram, über den eigenen schon", async () => {
    const api = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: api.fetch, startwert: 0 });
    const cookie = await personAnmelden(u, "leo");

    const ohne = await umschreiben(cookie);

    expect(ohne.status).toBe(429);
    expect(fehlerSchema.parse(await ohne.json()).code).toBe("kostenlimit_erreicht");
    expect(api.anfragen).toEqual([]);
    await speichern(cookie);
    expect((await umschreiben(cookie)).status).toBe(200);
  });
});

describe("Deepgram scheitert", () => {
  test("die Person sieht den Grund", async () => {
    const fetch = () => Promise.resolve(new Response(JSON.stringify({ err_code: "INSUFFICIENT_FUNDS", err_msg: "Project does not have enough credits." }), { status: 402 }));
    u = await umgebungErstellen([], undefined, { deepgram: fetch });
    const cookie = await personAnmelden(u, "kai");

    const antwort = await umschreiben(cookie);

    expect(antwort.status).toBe(502);
    const fehler = fehlerSchema.parse(await antwort.json());
    expect(fehler.code).toBe("umschrift_fehler");
    expect(fehler.meldung).toContain("402");
    expect(fehler.meldung).toContain("Project does not have enough credits.");
  });
});
