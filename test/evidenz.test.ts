import { chmodSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";
import type { Aufnahme } from "../scripts/aufnahme";
import { cliSuchen } from "../src/server/gateway/claude-code-cli";
import { KalenderAbrufFehler } from "../src/server/kalender-abruf";
import type { Webabruf } from "../src/server/webseite";
import { chatgptAdresseSchema, evidenzDokumentSchema, evidenzSchema, evidenzStandSchema, fehlerSchema, modellzugangSchema } from "../src/shared/schemas";
import { kannAlles, OpenAiAttrappe, textAntwort, websuchen } from "./openai-attrappe";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 708, ADR 0017: Turny sucht externe Evidenz in Schritten, über Tavily oder den Modellzugang der Person. Suchdienst,
// Modell und Web sind nachgestellt.

let u: Umgebung;
let cookie = "";
afterEach(async () => {
  await u.schliessen();
});

const DIG = "https://example.org/dig";
const LEITLINIE = "https://example.org/leitlinie.pdf";
const GESPERRT = "https://example.org/bezahlt";
const VOLLTEXT = "Digoxin did not reduce overall mortality, but it reduced hospitalisation. ".repeat(20);

/** Drei Seiten: eine Webseite mit ganzem Text, ein PDF und eine hinter einer Bezahlschranke. Jede andere gibt es nicht. */
const web: Webabruf = (adresse) => {
  if (adresse === DIG) return Promise.resolve({ daten: Buffer.from(`<html><head><title>x</title></head><body><nav>Menü</nav><main><h1>DIG</h1><p>${VOLLTEXT}</p></main></body></html>`), typ: "text/html" });
  if (adresse === LEITLINIE) return Promise.resolve({ daten: Buffer.from(pdfBauen([{ zeilen: ["Empfehlung IIb"] }, { zeilen: ["Dosis"] }])), typ: "application/pdf" });
  if (adresse === GESPERRT) return Promise.resolve({ daten: Buffer.from(`<script type="application/ld+json">{"isAccessibleForFree": false}</script><p>${VOLLTEXT}</p>`), typ: "text/html" });
  return Promise.reject(new KalenderAbrufFehler("nicht_erreichbar", true));
};

const quelle = (url: string, titel = "DIG Trial") => ({ titel, url, auszug: "No effect on overall mortality.", art: "Studie", jahr: 1997 });
const nichts = { quellen: [], bericht: null };

/** Eine Antwort des Modells mit diesem Inhalt. */
const sagt = (inhalt: object): Aufnahme => ({
  datei: "websuche-suchtext.sse",
  ersetzen: { von: '\\"digoxin heart failure mortality guideline\\"\\n', durch: JSON.stringify(JSON.stringify(inhalt)).slice(1, -1) },
});

function tavilyAttrappe() {
  const anfragen: Record<string, unknown>[] = [];
  const fetch = (_: string | URL | Request, init?: RequestInit) => {
    anfragen.push(JSON.parse(init?.body as string) as Record<string, unknown>);
    const results = [DIG, LEITLINIE, GESPERRT].map((url) => ({ title: `Titel ${url}`, url, content: `Auszug ${url}`, score: 0.9 }));
    return Promise.resolve(Response.json({ query: "q", results, usage: { credits: 1 } }));
  };
  return { anfragen, fetch };
}

const suchen = (auftrag: string) => u.anfrage("/api/evidenz/suche", { cookie, body: { auftrag } });
const stand = async () => evidenzStandSchema.parse(await (await u.anfrage("/api/evidenz", { cookie })).json()).weg;

describe("über Tavily", () => {
  test("sucht in Schritten nach, liest Seiten und nennt je Quelle, ob der ganze Text frei zugänglich ist", async () => {
    const tavily = tavilyAttrappe();
    u = await umgebungErstellen(
      [
        sagt({ suchen: [{ text: "digoxin mortality", websites: [] }], lesen: [], ...nichts }),
        sagt({ suchen: [{ text: "digoxin guideline", websites: ["escardio.org"] }], lesen: [DIG], ...nichts }),
        // Die letzte Adresse stand in keinem Treffer, das Modell hat sie erfunden.
        sagt({ suchen: [], lesen: [], quellen: [quelle(DIG), quelle(LEITLINIE, "ESC"), quelle(GESPERRT, "NEJM"), quelle("https://example.org/erfunden")], bericht: { titel: "Digoxin", text: `Kein Effekt (DIG 1997, ${DIG}).` } }),
      ],
      undefined,
      { tavily: tavily.fetch, webabruf: web },
    );
    cookie = await personAnmelden(u, "mia");

    expect(await stand()).toBe("tavily");
    const antwort = await suchen("Schreib einen Überblick zu Digoxin");

    expect(antwort.status).toBe(200);
    const { quellen, bericht } = evidenzSchema.parse(await antwort.json());
    expect(quellen.map((q) => [q.titel, q.umfang, q.seiten])).toEqual([["DIG Trial", "ganz", null], ["ESC", "ganz", 2], ["NEJM", "auszug", null]]);
    // Der Auszug ist der des Suchdienstes, nicht der des Modells.
    expect(quellen[1]?.auszug).toBe(`Auszug ${LEITLINIE}`);
    expect(bericht).toEqual({ titel: "Digoxin", text: `Kein Effekt (DIG 1997, ${DIG}).` });
    expect(tavily.anfragen.map((a) => [a.query, a.include_domains])).toEqual([["digoxin mortality", undefined], ["digoxin guideline", ["escardio.org"]]]);
    // Die gelesene Seite geht als Daten im Tag an das Modell.
    const letzte = u.api.roh.at(-1) ?? "";
    expect(letzte).toContain("<suchtreffer>");
    expect(letzte).toContain("reduced hospitalisation");
    expect(letzte).not.toContain("Menü");
  });

  test("sucht höchstens achtmal", async () => {
    const tavily = tavilyAttrappe();
    const viele = Array.from({ length: 9 }, (_, i) => ({ text: `suche ${String(i)}`, websites: [] }));
    u = await umgebungErstellen([sagt({ suchen: viele, lesen: [], ...nichts }), sagt({ suchen: [], lesen: [], ...nichts })], undefined, { tavily: tavily.fetch, webabruf: web });
    cookie = await personAnmelden(u, "mia");

    expect(evidenzSchema.parse(await (await suchen("Digoxin")).json())).toEqual(nichts);
    expect(tavily.anfragen).toHaveLength(8);
    expect(u.api.roh.at(-1)).toContain("die Suchen sind verbraucht");
  });
});

test("ohne Zugang, der suchen kann, meldet der Server keinen und sucht nicht", async () => {
  u = await umgebungErstellen([]);
  cookie = await personAnmelden(u, "mia");

  expect(await stand()).toBeNull();
  const antwort = await suchen("Digoxin");
  expect(antwort.status).toBe(503);
  expect(fehlerSchema.parse(await antwort.json()).code).toBe("keine_websuche");
});

describe("über den Modellzugang", () => {
  const ordner = testordnerAnlegen("turned-test-evidenz-");
  const programm = path.join(ordner, "claude.mjs");
  copyFileSync(new URL("claude-code-attrappe.js", import.meta.url), programm);
  chmodSync(programm, 0o755);
  beforeEach(() => {
    writeFileSync(path.join(ordner, "evidenz.json"), JSON.stringify({ quellen: [quelle(DIG), quelle("https://example.org/erfunden")], bericht: null }));
  });
  afterEach(() => {
    rmSync(path.join(ordner, "aufrufe.jsonl"), { force: true });
  });

  test("Claude Code sucht selbst; eine Seite, die es nicht gibt, fällt weg; mit Tavily-Schlüssel geht Tavily vor", async () => {
    u = await umgebungErstellen([], undefined, { claudeCode: () => cliSuchen([programm]), tavily: tavilyAttrappe().fetch, ohneSchluessel: true, webabruf: web });
    cookie = await personAnmelden(u, "mia");
    expect(await stand()).toBeNull();
    await u.anfrage("/api/modellzugang/claude-code", { cookie, methode: "PUT", body: { gut: "opus", guenstig: "haiku" } });

    expect(await stand()).toBe("claudeCode");
    const antwort = await suchen("Digoxin");
    expect(evidenzSchema.parse(await antwort.json())).toEqual({ quellen: [{ ...quelle(DIG), umfang: "ganz", seiten: null }], bericht: null });

    await u.anfrage("/api/dienstschluessel/tavily", { cookie, methode: "PUT", body: { schluessel: "tvly-von-mia-eigen-9876" } });
    expect(await stand()).toBe("tavily");
  });

  test("braucht das Modell mehr als acht Suchen, sagt die Antwort es", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    u = await umgebungErstellen([], undefined, { claudeCode: () => cliSuchen([programm]), webabruf: web });
    cookie = await personAnmelden(u, "mia");
    await u.anfrage("/api/modellzugang/claude-code", { cookie, methode: "PUT", body: { gut: "opus", guenstig: "haiku" } });

    const antwort = await suchen("SUCHE 9x Digoxin");

    expect(antwort.status).toBe(502);
    expect(JSON.stringify(await antwort.json())).toContain("mehr als 8 Suchen");
    vi.restoreAllMocks();
  });

  test("das ChatGPT-Konto sucht mit dem Werkzeug von OpenAI, ein Gespräch bekommt es nicht", async () => {
    const openai = new OpenAiAttrappe();
    u = await umgebungErstellen([], undefined, { chatgpt: { fetch: openai.fetch }, webabruf: web });
    cookie = await personAnmelden(u, "mia");
    const { adresse } = chatgptAdresseSchema.parse(await (await u.anfrage("/api/modellzugang/chatgpt/anmelden", { cookie, body: { neu: false } })).json());
    await u.anfrage(openai.zustimmen(adresse));
    await vi.waitFor(async () => {
      expect(modellzugangSchema.parse(await (await u.anfrage("/api/modellzugang", { cookie })).json()).chatgpt?.test.laeuft).toBe(false);
    }, 10_000);
    expect(openai.anfragen.flatMap((a) => a.tools ?? []).map((t) => t.type)).not.toContain("web_search");

    expect(await stand()).toBe("chatgpt");
    openai.antworten = (a) => (a.tools?.some((t) => t.type === "web_search") ? textAntwort(a.model, JSON.stringify({ quellen: [quelle(DIG)], bericht: null })) : kannAlles(a));
    const antwort = await suchen("Digoxin");

    expect(evidenzSchema.parse(await antwort.json()).quellen.map((q) => q.url)).toEqual([DIG]);
    expect(openai.anfragen.at(-1)?.tools?.map((t) => t.type)).toEqual(["web_search"]);

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    openai.antworten = (a) => websuchen(a.model, 9);
    expect(JSON.stringify(await (await suchen("Digoxin")).json())).toContain("mehr als 8 Suchen");
    vi.restoreAllMocks();
  });
});

describe("Fund hinzufügen", () => {
  const datei = async (id: string) => (await u.anfrage(`/api/dokumente/${id}/datei`, { cookie })).text();
  const hinzufuegen = async (ziel: object, fund: object) => {
    const antwort = await u.anfrage("/api/evidenz/dokumente", { cookie, body: { ziel, fund } });
    return { status: antwort.status, ...evidenzDokumentSchema.parse(await antwort.json()) };
  };
  const fund = (url: string) => ({ art: "quelle", titel: "DIG Trial", url, auszug: "No effect on overall mortality." });
  const dokumente = async (pfad: string) => (await (await u.anfrage(pfad, { cookie })).json()) as { id: string; dateiname: string; art: string; status: string; seitenzahl: number }[];

  beforeEach(async () => {
    u = await umgebungErstellen([], undefined, { webabruf: web });
    cookie = await personAnmelden(u, "mia");
  });

  test("eine Webseite kommt mit ganzem Text ins Thema, ein PDF bleibt ein PDF, eine gesperrte Seite bleibt beim Auszug", async () => {
    const themaId = await themaAnlegen(u, cookie);
    const ziel = { art: "thema", themaId };

    const seite = await hinzufuegen(ziel, fund(DIG));
    const pdf = await hinzufuegen(ziel, fund(LEITLINIE));
    const gesperrt = await hinzufuegen(ziel, fund(GESPERRT));
    const nochmal = await hinzufuegen(ziel, fund(DIG));

    expect([seite, pdf, gesperrt].map((e) => [e.status, e.umfang])).toEqual([[201, "ganz"], [201, "ganz"], [201, "auszug"]]);
    expect(nochmal).toMatchObject({ status: 200, dokumentId: seite.dokumentId });
    expect((await dokumente(`/api/themen/${themaId}/dokumente`)).map((d) => [d.art, d.status, d.seitenzahl > 1])).toEqual([["text", "bereit", false], ["pdf", "bereit", true], ["text", "bereit", false]]);
    const text = await datei(seite.dokumentId);
    expect(text).toContain(DIG);
    expect(text.match(/reduced hospitalisation/g)).toHaveLength(20);
    expect(text).not.toContain("Menü");
    const auszug = await datei(gesperrt.dokumentId);
    expect(auszug).toContain("Nur Auszug");
    expect(auszug).not.toContain("reduced hospitalisation");
  });

  test("ein Bericht liegt mit Vermerk unter \"Nicht zugeordnet\"", async () => {
    const { dokumentId, status } = await hinzufuegen({ art: "nichtZugeordnet" }, { art: "bericht", titel: "Digoxin", text: `Kein Effekt (${DIG}).` });

    expect(status).toBe(201);
    expect((await dokumente("/api/dokumente")).map((d) => d.id)).toEqual([dokumentId]);
    expect(await datei(dokumentId)).toContain("Von Turny geschrieben");
  });

  test("ein Fund für eine Session gehört ihrem Thema; ein fremdes Thema lehnt der Server ab", async () => {
    const themaId = await themaAnlegen(u, cookie);
    const { id } = (await (await hochladen(u, cookie, themaId, { name: "skript.txt", daten: "Digoxin." })).json()) as { id: string };
    const lernziele = (await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: [{ wortlaut: "Digoxin", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] } })).json()) as { id: string }[];
    const session = (await (await u.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds: [id], lernzielIds: lernziele.map((l) => l.id) } })).json()) as { id: string };

    const { dokumentId } = await hinzufuegen({ art: "session", sessionId: session.id }, fund(DIG));
    expect((await dokumente(`/api/themen/${themaId}/dokumente`)).map((d) => d.id)).toContain(dokumentId);

    const andere = await personAnmelden(u, "ben");
    const fremd = await u.anfrage("/api/evidenz/dokumente", { cookie: andere, body: { ziel: { art: "thema", themaId }, fund: fund(DIG) } });
    expect(fremd.status).toBe(404);
  });
});
