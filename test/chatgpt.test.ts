import pg from "pg";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { ABGELAUFEN, lokalerRuecksprung } from "../src/server/chatgpt-zugang";
import type { Auftrag } from "../src/server/gateway";
import { chatgptAdresseSchema, modellzugangSchema, type ChatGpt } from "../src/shared/schemas";
import { ablehnung, kannAlles, OpenAiAttrappe, textAntwort, VOLL, werkzeugAntwort } from "./openai-attrappe";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 584, ADR 0014: "Sign in with ChatGPT" gegen nachgestellte Server von OpenAI.

let openai: OpenAiAttrappe;
let u: Umgebung;
let uhr = Date.now();
let cookie = "";
let personId = "";
/** Alles, was der Server an den Browser schickt oder ins Protokoll schreibt. */
let sichtbar: string[] = [];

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

async function starten(baseUrl?: string) {
  openai = new OpenAiAttrappe();
  uhr = Date.now();
  u = await umgebungErstellen([], undefined, { chatgpt: { fetch: openai.fetch, jetzt: () => uhr, ...(baseUrl ? { baseUrl } : {}) } });
  cookie = await personAnmelden(u, "anna");
  personId = await personIdVon(u, "anna");
}

beforeEach(async () => {
  sichtbar = [];
  for (const art of ["log", "warn", "error"] as const) {
    vi.spyOn(console, art).mockImplementation((...teile: unknown[]) => {
      sichtbar.push(teile.map(String).join(" "));
    });
  }
  await starten();
});
afterEach(async () => {
  await u.schliessen();
  vi.restoreAllMocks();
  const alles = sichtbar.join("\n");
  for (const g of openai.geheimnisse.filter((x) => !x.startsWith("code_"))) expect(alles).not.toContain(g);
});

async function antwortLesen(antwort: Response): Promise<string> {
  const text = await antwort.text();
  sichtbar.push(text);
  return text;
}

async function zugang(methode?: string, pfad = "", body?: object) {
  const antwort = await u.anfrage(`/api/modellzugang${pfad}`, { cookie, ...(methode ? { methode } : {}), ...(body ? { body } : {}) });
  return modellzugangSchema.parse(JSON.parse(await antwortLesen(antwort)));
}

async function chatgpt(): Promise<ChatGpt> {
  const { chatgpt: c } = await zugang();
  if (!c) throw new Error("ChatGPT fehlt");
  return c;
}

async function beginnen(neu = false): Promise<string> {
  const antwort = await u.anfrage("/api/modellzugang/chatgpt/anmelden", { cookie, body: { neu } });
  return chatgptAdresseSchema.parse(JSON.parse(await antwortLesen(antwort))).adresse;
}

/** Der Rücksprung kommt ohne Cookie: Auf 127.0.0.1 gilt das von localhost nicht. */
async function zurueck(pfad: string) {
  const antwort = await u.anfrage(pfad);
  return { status: antwort.status, text: await antwortLesen(antwort) };
}

async function anmelden(neu = false) {
  const ergebnis = await zurueck(openai.zustimmen(await beginnen(neu)));
  await vi.waitFor(async () => { expect((await chatgpt()).test.laeuft).toBe(false); }, 10_000);
  return ergebnis;
}

const auftrag = (mehr: Partial<Auftrag> = {}): Auftrag => ({
  personId,
  zweck: "gespraech",
  regeln: "Du bist Turny.",
  rahmen: "",
  verlauf: [{ rolle: "person", text: "Hallo" }],
  ...mehr,
});
const nichts = () => Promise.resolve();
const stunden = (n: number) => {
  uhr += n * 3_600_000;
};

test("lokal ist Turned nur, wenn jede Adresse über http auf localhost oder 127.0.0.1 zeigt", () => {
  expect(lokalerRuecksprung("http://localhost:3000", ["http://localhost:5173"])).toBe("http://127.0.0.1:3000/api/chatgpt/rueckkehr");
  expect(lokalerRuecksprung("http://127.0.0.1:3200", ["http://127.0.0.1:3200"])).toBe("http://127.0.0.1:3200/api/chatgpt/rueckkehr");
  for (const adresse of ["https://localhost:3000", "http://turned.ch", "http://localhost.turned.ch", "http://192.168.1.5:3000", "http://0.0.0.0:3000"]) {
    expect(lokalerRuecksprung(adresse, [])).toBeNull();
    expect(lokalerRuecksprung("http://localhost:3000", [adresse])).toBeNull();
  }
});

describe("Anmeldung", () => {
  test("schickt die Person mit allen verlangten Angaben zu OpenAI", async () => {
    const adresse = new URL(await beginnen());
    expect(adresse.origin + adresse.pathname).toBe("https://auth.openai.com/api/accounts/authorize");
    expect(Object.fromEntries(adresse.searchParams)).toMatchObject({
      client_id: "dynamic_agent_client",
      agent_name_hint: "Turned",
      response_type: "code",
      redirect_uri: "http://127.0.0.1:3000/api/chatgpt/rueckkehr",
      scope: VOLL,
      resource: "https://api.openai.com/v1",
      code_challenge_method: "S256",
    });
    expect(adresse.searchParams.get("ext_agent_host_id")).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test("gilt nach dem Rücksprung ohne Cookie, prüft sich selbst und speichert die Token verschlüsselt", async () => {
    expect(await anmelden()).toMatchObject({ status: 200 });

    const z = await zugang();
    expect(z.stand).toEqual({ modus: "chatgpt", gut: "gpt-stark", guenstig: "gpt-stark" });
    expect(z.chatgpt).toMatchObject({ stand: "angemeldet", email: "a@beispiel.ch", hinweis: null, modelle: [{ id: "gpt-stark", name: "GPT Stark" }, { id: "gpt-klein", name: "GPT Klein" }] });
    expect(z.chatgpt?.test.ergebnisse.map((e) => [e.punkt, e.geht])).toEqual([["text", "ja"], ["form", "ja"], ["werkzeuge", "ja"], ["bild", "ja"]]);

    const c = new pg.Client({ connectionString: u.verwaltungUrl });
    await c.connect();
    const { rows } = await c.query("SELECT * FROM chatgpt_zugang");
    await c.end();
    sichtbar.push(JSON.stringify(rows));
  });

  // Ticket 610: Fragt die Seite genau während des Tauschs nach, soll sie weiter nachfragen, sonst bleibt sie stehen.
  test("gilt als offen, bis der Tausch gegen Token fertig ist", async () => {
    let waehrend: ChatGpt | null = null;
    openai.vorTausch = async () => {
      waehrend = await chatgpt();
    };
    await anmelden();
    expect(waehrend).toMatchObject({ stand: "abgemeldet", anmeldungOffen: true });
    expect(await chatgpt()).toMatchObject({ stand: "angemeldet", anmeldungOffen: false });
  });

  test("nimmt jeden Rücksprung nur einmal und nur 10 Minuten lang", async () => {
    const pfad = openai.zustimmen(await beginnen());
    expect((await zurueck(pfad)).status).toBe(200);
    expect((await zurueck(pfad)).status).toBe(400);
    const spaet = openai.zustimmen(await beginnen());
    stunden(1);
    expect((await zurueck(spaet)).status).toBe(400);
    expect((await zurueck("/api/chatgpt/rueckkehr?state=erfunden&code=x&client_id=y")).status).toBe(400);
  });

  test.each([
    ["falsche nonce", () => { openai.idToken = { nonce: "fremd" }; }],
    ["fremder Aussteller", () => { openai.idToken = { iss: "https://boese.ch" }; }],
  ])("lehnt ein ID-Token ab: %s", async (_, stellen) => {
    stellen();
    expect((await zurueck(openai.zustimmen(await beginnen()))).status).toBe(400);
    expect(await chatgpt()).toMatchObject({ stand: "abgemeldet", hinweis: { art: "gescheitert" } });
    expect(openai.widerrufen).toHaveLength(1);
  });

  test("ohne Erlaubnis für das Abo gilt nichts, der nächste Versuch fragt erneut danach", async () => {
    openai.scope = "openid profile email offline_access";
    await anmelden();
    const z = await zugang();
    expect(z.stand.modus).toBe("turned");
    expect(z.chatgpt?.hinweis?.art).toBe("ohne_freigabe");
    expect(new URL(await beginnen()).searchParams.get("prompt")).toBe("consent");
  });

  test("nach invalid_grant beginnt der nächste Versuch mit der vergebenen client_id, der übernächste neu", async () => {
    openai.tauschScheitert = true;
    const pfad = openai.zustimmen(await beginnen());
    const vergeben = new URLSearchParams(pfad.split("?")[1]).get("client_id");
    const antwort = await zurueck(pfad);
    expect(antwort.status).toBe(400);
    expect(antwort.text).toContain("Gratiskonto");
    expect((await chatgpt()).hinweis).toEqual({ art: "nicht_eingeloest", wortlaut: "HTTP 400: invalid_grant" });

    const zweiter = await beginnen();
    expect(new URL(zweiter).searchParams.get("client_id")).toBe(vergeben);
    expect(new URL(zweiter).searchParams.has("agent_name_hint")).toBe(false);
    await zurueck(openai.zustimmen(zweiter));
    expect(new URL(await beginnen()).searchParams.get("client_id")).toBe("dynamic_agent_client");

    openai.tauschScheitert = false;
    await anmelden();
    expect(await chatgpt()).toMatchObject({ stand: "angemeldet", hinweis: null });
  });

  test("meldet eine Ablehnung und tauscht nichts", async () => {
    const state = new URL(await beginnen()).searchParams.get("state") ?? "";
    await zurueck(`/api/chatgpt/rueckkehr?error=access_denied&state=${state}`);
    expect((await chatgpt()).hinweis?.art).toBe("abgelehnt");
  });

  test("wechselt das ChatGPT-Konto nur auf ausdrücklichen Wunsch", async () => {
    await anmelden();
    await zugang("DELETE", "/chatgpt");
    openai.konto = { sub: "konto-2", email: "b@beispiel.ch" };

    await anmelden();
    expect(await chatgpt()).toMatchObject({ stand: "abgemeldet", hinweis: { art: "anderes_konto" } });

    await anmelden(true);
    expect(await chatgpt()).toMatchObject({ stand: "angemeldet", email: "b@beispiel.ch" });
  });
});

describe("Token", () => {
  test("erneuert vor dem Ablauf nur einmal, auch bei gleichzeitigen Aufrufen", async () => {
    await anmelden();
    stunden(1);
    await Promise.all([1, 2, 3].map(() => u.gateway.antworten(auftrag(), nichts)));
    expect(openai.erneuert).toBe(1);
  });

  test("erneuert nach 401 einmal und wiederholt den Aufruf", async () => {
    await anmelden();
    openai.zugriff = "von-openai-ersetzt";
    expect(await u.gateway.antworten(auftrag(), nichts)).toBe("OK");
    expect(openai.erneuert).toBe(1);
  });

  test("eine abgelaufene Anmeldung führt zu einer Meldung, nie zum Modell von Turned", async () => {
    await anmelden();
    stunden(1);
    openai.erneuern = () => Response.json({ error: "refresh_token_expired" }, { status: 400 });
    await expect(u.gateway.antworten(auftrag(), nichts)).rejects.toThrow(ABGELAUFEN);
    await expect(u.gateway.antworten(auftrag(), nichts)).rejects.toThrow(ABGELAUFEN);
    expect(u.api.anfragen).toHaveLength(0);
    expect((await zugang()).stand.modus).toBe("chatgpt");
    expect((await chatgpt()).stand).toBe("abgelaufen");

    openai.erneuern = null;
    await anmelden();
    expect(await u.gateway.antworten(auftrag(), nichts)).toBe("OK");
  });

  test("behält die Anmeldung bei einer Störung", async () => {
    await anmelden();
    stunden(1);
    openai.erneuern = () => new Response("kaputt", { status: 503 });
    await expect(u.gateway.antworten(auftrag(), nichts)).rejects.toThrow("liess sich nicht erneuern");
    expect((await chatgpt()).stand).toBe("angemeldet");
  });

  test("Abmelden widerruft bei OpenAI, bricht laufende Aufrufe ab und schaltet zurück", async () => {
    await anmelden();
    openai.antworten = () => new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    const laufend = expect(u.gateway.antworten(auftrag(), nichts)).rejects.toThrow("abgemeldet");
    await vi.waitFor(() => { expect(openai.anfragen.at(-1)?.input).toHaveLength(2); });
    const z = await zugang("DELETE", "/chatgpt");
    await laufend;
    expect(openai.widerrufen).toHaveLength(1);
    expect(z.stand.modus).toBe("turned");
    expect(z.chatgpt).toMatchObject({ stand: "abgemeldet", bekannt: true, email: null, hinweis: null });
  });

  test("sagt, wenn OpenAI den Widerruf nicht bestätigt, und löscht trotzdem", async () => {
    await anmelden();
    openai.widerrufScheitert = true;
    expect((await zugang("DELETE", "/chatgpt")).chatgpt).toMatchObject({ stand: "abgemeldet", hinweis: { art: "widerruf_offen" } });
  });
});

describe("Aufrufe", () => {
  test("schickt nur erlaubte Felder, Werkzeuge im Namensraum und protokolliert ohne Kosten", async () => {
    await anmelden();
    openai.anfragen.length = 0;
    openai.antworten = (a) => (openai.anfragen.length === 1 ? werkzeugAntwort(a.model, "suche", { anfrage: "Digoxin" }) : textAntwort(a.model, "Seite 3"));

    const text = await u.gateway.antworten(
      auftrag({
        werkzeuge: {
          suche: (anfrage: string) => Promise.resolve({ text: "Seite 3: Herzglykosid", schritt: { art: "suche", anfrage, treffer: 1 } }),
          seitenLesen: () => Promise.reject(new Error("ungenutzt")),
        },
      }),
      nichts,
    );

    expect(text).toBe("Seite 3");
    const [erste, zweite] = openai.anfragen;
    expect(erste).toMatchObject({ store: false, stream: true });
    expect(erste).not.toHaveProperty("max_output_tokens");
    expect(erste?.input.map((e) => e.role)).not.toContain("system");
    expect(erste?.tools).toHaveLength(1);
    expect(erste?.tools?.[0]).toMatchObject({ type: "namespace", name: "turned" });
    expect(zweite?.input.map((e) => e.type)).toEqual(expect.arrayContaining(["function_call", "function_call_output"]));
    expect(zweite?.input.map((e) => e.type)).not.toContain("item_reference");
  });

  test("die Nutzungsgrenze meldet OpenAI im Wortlaut, ohne Wiederholung und ohne anderen Zugang", async () => {
    await anmelden();
    openai.anfragen.length = 0;
    openai.antworten = () => ablehnung(429, "subscription_sharing_usage_limit_exceeded", "Usage limit reached");
    await expect(u.gateway.antworten(auftrag(), nichts)).rejects.toThrow("Usage limit reached (subscription_sharing_usage_limit_exceeded)");
    expect(openai.anfragen).toHaveLength(1);
    expect(u.api.anfragen).toHaveLength(0);
  });

  test("eine abgebrochene Antwort gilt nicht als fertig", async () => {
    await anmelden();
    openai.antworten = (a) => textAntwort(a.model, "Halb", false);
    await expect(u.gateway.antworten(auftrag(), nichts)).rejects.toThrow("brach ab");
  });

  test("der Selbsttest nennt je Punkt die Meldung von OpenAI, das Gateway richtet sich danach", async () => {
    openai.antworten = (a) => {
      if (a.text?.format?.type === "json_schema") return ablehnung(400, "subscription_sharing_unsupported_capability", "text.format is not supported");
      if (JSON.stringify(a.input).includes("input_image")) return textAntwort(a.model, "Blau");
      return kannAlles(a);
    };
    await anmelden();
    const { ergebnisse } = (await chatgpt()).test;
    expect(ergebnisse.map((e) => [e.punkt, e.geht])).toEqual([["text", "ja"], ["form", "nein"], ["werkzeuge", "ja"], ["bild", "nein"]]);
    expect(ergebnisse[1]?.meldung).toContain("text.format is not supported");
    expect(await u.gateway.liestBilder(personId)).toBe(false);

    // Ohne feste Antwortform läuft die Form über ein Werkzeug.
    openai.antworten = (a) => werkzeugAntwort(a.model, "antwort_abgeben", { ok: true });
    expect(await u.gateway.geformt(auftrag(), z.object({ ok: z.boolean() }))).toEqual({ ok: true });
    expect(openai.anfragen.at(-1)).toMatchObject({ tool_choice: "required" });
  });

  test("eine Form mit freiwilligem Feld läuft über das Werkzeug, weil OpenAI sie im strikten Modus ablehnt", async () => {
    await anmelden();
    openai.antworten = (a) => (a.text?.format?.type === "json_schema" ? textAntwort(a.model, '{"schritte":["A"]}') : werkzeugAntwort(a.model, "antwort_abgeben", { schritte: ["A"] }));
    const schritte = z.array(z.string());
    expect(await u.gateway.geformt(auftrag(), z.object({ name: z.string().optional(), schritte }))).toEqual({ schritte: ["A"] });
    expect(openai.anfragen.at(-1)).toMatchObject({ tool_choice: "required" });

    // Sind alle Felder Pflicht, bleibt es beim strikten Modus.
    expect(await u.gateway.geformt(auftrag(), z.object({ schritte }))).toEqual({ schritte: ["A"] });
    expect(openai.anfragen.at(-1)?.text?.format).toMatchObject({ type: "json_schema", strict: true });
  });

  test("neue Modelle prüft Turned erneut, fremde lehnt es ab", async () => {
    await anmelden();
    const antwort = await u.anfrage("/api/modellzugang/chatgpt/modelle", { cookie, methode: "PUT", body: { gut: "gpt-intern", guenstig: "gpt-klein" } });
    expect(antwort.status).toBe(400);
    await zugang("PUT", "/chatgpt/modelle", { gut: "gpt-stark", guenstig: "gpt-klein" });
    await vi.waitFor(async () => { expect((await chatgpt()).test).toMatchObject({ laeuft: false }); });
    expect(new Set((await chatgpt()).test.ergebnisse.map((e) => e.modell))).toEqual(new Set(["gpt-stark", "gpt-klein"]));
  });
});

test("ohne lokale Adresse fehlt der Zugang, auch wenn eine Anfrage localhost behauptet", async () => {
  await u.schliessen();
  await starten("https://turned.ch");
  expect((await zugang()).chatgpt).toBeNull();
  expect((await u.anfrage("/api/modellzugang/chatgpt/anmelden", { cookie, body: { neu: false } })).status).toBe(404);
});

test("der Export enthält keine Token, Alles löschen widerruft bei OpenAI", async () => {
  cookie = await personAnmelden(u, "berta");
  await anmelden();
  const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));
  const text = new TextDecoder().decode([...dateien].find(([n]) => n.endsWith("chatgpt_zugang.json"))?.[1]);
  expect(text).toContain("gpt-stark");
  expect(text).not.toContain("geheimnis");

  expect((await u.anfrage("/api/konto", { cookie, methode: "DELETE" })).status).toBe(204);
  await vi.waitFor(() => { expect(openai.widerrufen).toHaveLength(1); });
});

test("Turned zurücksetzen widerruft bei OpenAI nur mit den Einstellungen, danach geht eine neue Anmeldung", async () => {
  cookie = await personAnmelden(u, "carla");
  await anmelden();
  const zuruecksetzen = async (einstellungen: boolean) =>
    (await u.anfrage("/api/konto/zuruecksetzen", { cookie, body: { einstellungen } })).status;

  expect(await zuruecksetzen(false)).toBe(204);
  expect((await chatgpt()).stand).toBe("angemeldet");
  expect(openai.widerrufen).toHaveLength(0);

  expect(await zuruecksetzen(true)).toBe(204);
  await vi.waitFor(() => { expect(openai.widerrufen).toHaveLength(1); });
  expect(await chatgpt()).toMatchObject({ stand: "abgemeldet", hinweis: null });
  await anmelden();
  expect((await chatgpt()).stand).toBe("angemeldet");
});
