import { chmodSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";
import type { Aufnahme } from "../scripts/aufnahme";
import { cliSuchen } from "../src/server/gateway/claude-code-cli";
import { KalenderAbrufFehler } from "../src/server/kalender-abruf";
import type { Webabruf } from "../src/server/webseite";
import { chatgptAdresseSchema, evidenzDokumentSchema, evidenzSchema, evidenzStandSchema, suchplanSchema, fehlerSchema, modellzugangSchema } from "../src/shared/schemas";
import { kannAlles, OpenAiAttrappe, websuchen, werkzeugAntwort } from "./openai-attrappe";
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
const nichts = { teilfragen: [], quellen: [], bericht: false };
const leer = { teilfragen: [], quellen: [], bericht: null };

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
        sagt({ suchen: [], lesen: [], quellen: [quelle(DIG), quelle(LEITLINIE, "ESC"), quelle(GESPERRT, "NEJM"), quelle("https://example.org/erfunden")], bericht: true }),
        sagt({ titel: "Digoxin", text: `Kein Effekt (DIG 1997, ${DIG}).`, belege: [] }),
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
    const letzte = u.api.roh.at(-2) ?? "";
    expect(letzte).toContain("<suchtreffer>");
    expect(letzte).toContain("reduced hospitalisation");
    expect(letzte).not.toContain("Menü");
  });

  test("sucht höchstens achtmal", async () => {
    const tavily = tavilyAttrappe();
    const viele = Array.from({ length: 9 }, (_, i) => ({ text: `suche ${String(i)}`, websites: [] }));
    u = await umgebungErstellen([sagt({ suchen: viele, lesen: [], ...nichts }), sagt({ suchen: [], lesen: [], ...nichts })], undefined, { tavily: tavily.fetch, webabruf: web });
    cookie = await personAnmelden(u, "mia");

    expect(evidenzSchema.parse(await (await suchen("Digoxin")).json())).toEqual(leer);
    expect(tavily.anfragen).toHaveLength(8);
    expect(u.api.roh.at(-1)).toContain("die Suchen sind verbraucht");
  });
});

// Ticket 770
test("offene Teilfragen schickt der Code einmal zurück, eine erfundene Quelle belegt keine", async () => {
  const fragen = (zweite: string[]) => [{ frage: "Sterblichkeit?", quellen: [DIG] }, { frage: "Dosis?", quellen: zweite }];
  u = await umgebungErstellen(
    [
      sagt({ suchen: [{ text: "digoxin", websites: [] }], lesen: [], ...nichts }),
      sagt({ suchen: [], lesen: [], teilfragen: fragen([]), quellen: [quelle(DIG)], bericht: false }),
      sagt({ suchen: [], lesen: [], teilfragen: fragen(["https://example.org/erfunden"]), quellen: [quelle(DIG)], bericht: false }),
    ],
    undefined,
    { tavily: tavilyAttrappe().fetch, webabruf: web },
  );
  cookie = await personAnmelden(u, "mia");

  const { teilfragen } = evidenzSchema.parse(await (await suchen("Digoxin")).json());

  expect(teilfragen).toEqual([{ frage: "Sterblichkeit?", begriffe: [], belegt: true }, { frage: "Dosis?", begriffe: [], belegt: false }]);
  expect(u.api.roh.at(-1)).toContain("Ohne Quelle sind noch:\\n- Dosis?");
});

// Ticket 772
test("der Plan sieht Thema und Lernziele und stellt höchstens drei Rückfragen; nach den Antworten fragt er nicht mehr, die Suche sieht die Lernziele nicht", async () => {
  const frage = (n: number) => ({ frage: `Frage ${String(n)}?`, antworten: ["akut", "chronisch"] });
  const plan = { teilfragen: ["Dosis akut?"], rueckfragen: [1, 2, 3, 4].map(frage) };
  u = await umgebungErstellen([sagt(plan), sagt(plan), sagt({ suchen: [], lesen: [], ...nichts })], undefined, { tavily: tavilyAttrappe().fetch, webabruf: web });
  cookie = await personAnmelden(u, "mia");
  const themaId = await themaAnlegen(u, cookie);
  await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: [{ wortlaut: "Digoxin sicher dosieren", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] } });
  const planen = async (mehr: object) => suchplanSchema.parse(await (await u.anfrage("/api/evidenz/plan", { cookie, body: { auftrag: "Digoxin", themaId, ...mehr } })).json());

  expect((await planen({})).rueckfragen).toEqual([1, 2, 3].map(frage));
  expect(u.api.roh.at(-1)).toContain("Digoxin sicher dosieren");
  const antworten = [{ frage: "Frage 1?", antwort: "akut" }];
  expect(await planen({ antworten })).toEqual({ teilfragen: ["Dosis akut?"], rueckfragen: [] });
  await u.anfrage("/api/evidenz/suche", { cookie, body: { auftrag: "Digoxin", teilfragen: ["Dosis akut?"], antworten } });

  const suche = u.api.roh.at(-1) ?? "";
  expect(suche).toContain("Frage 1? akut");
  expect(suche).toContain("Dosis akut?");
  expect(suche).not.toContain("Digoxin sicher dosieren");
});

test("der Bericht trägt eine Marke, wo das Zitat nicht auf der Seite steht oder die Seite nicht lesbar ist", async () => {
  const belege = [
    { nr: 1, url: DIG, zitat: "Digoxin did not reduce\noverall mor-\ntality" },
    { nr: 2, url: DIG, zitat: "Digoxin reduced overall mortality" },
    { nr: 3, url: GESPERRT, zitat: "Digoxin did not reduce overall mortality" },
    { nr: 4, url: DIG, zitat: "Digoxin did not reduce […] it reduced hospitalisation" },
  ];
  u = await umgebungErstellen([sagt({ titel: "Digoxin", text: "Eins (a) [B1]. Zwei (b) [B2]. Drei (c) [B3]. Vier (d) [B4]. Fünf (e) [B9].", belege }), sagt({ korrekturen: [] })], undefined, { webabruf: web });
  cookie = await personAnmelden(u, "mia");

  const antwort = await u.anfrage("/api/evidenz/bericht", { cookie, body: { auftrag: "Digoxin", quellen: [{ titel: "DIG", url: DIG, auszug: "" }, { titel: "NEJM", url: GESPERRT, auszug: "Auszug" }] } });

  expect(await antwort.json()).toEqual({
    titel: "Digoxin",
    text: "Eins (a). Zwei (b) **[Beleg nicht gefunden]**. Drei (c) **[nicht prüfbar]**. Vier (d). Fünf (e) **[Beleg nicht gefunden]**.",
  });
});

// Ticket 773
test("eine Aussage, die die Quelle nicht stützt, wird einmal korrigiert, sonst markiert", async () => {
  const belege = [1, 2].map((nr) => ({ nr, url: DIG, zitat: "Digoxin did not reduce overall mortality" }));
  const korrekturen = [{ nr: 1, alt: "senkt die Sterblichkeit", neu: "senkt die Sterblichkeit nicht" }, { nr: 2, alt: "Es heilt", neu: "" }];
  u = await umgebungErstellen([sagt({ titel: "Digoxin", text: "Digoxin senkt die Sterblichkeit (a) [B1]. Es heilt (b) [B2].", belege }), sagt({ korrekturen })], undefined, { webabruf: web });
  cookie = await personAnmelden(u, "mia");

  const antwort = await u.anfrage("/api/evidenz/bericht", { cookie, body: { auftrag: "Digoxin", quellen: [{ titel: "DIG", url: DIG, auszug: "" }] } });

  expect(await antwort.json()).toMatchObject({ text: "Digoxin senkt die Sterblichkeit nicht (a). Es heilt (b) **[Quelle stützt das nicht]**." });
  expect(u.api.roh.at(-1)).toContain("it reduced hospitalisation");
});

test("von einer langen Seite liest der Bericht die Abschnitte zu den Teilfragen, auch weit hinten", async () => {
  const lang = `<main><h1>Lang</h1>${"<p>Allgemeines ohne Bezug zur Frage steht hier.</p>".repeat(3000)}<p>Die Zieldosis Zyxomab beträgt 5 mg.</p></main>`;
  u = await umgebungErstellen([sagt({ titel: "T", text: "Offen.", belege: [] })], undefined, { webabruf: () => Promise.resolve({ daten: Buffer.from(lang), typ: "text/html" }) });
  cookie = await personAnmelden(u, "mia");

  await u.anfrage("/api/evidenz/bericht", { cookie, body: { auftrag: "Dosis", teilfragen: [{ frage: "Dosis?", begriffe: ["Zyxomab"] }], quellen: [{ titel: "Lang", url: DIG, auszug: "" }] } });

  expect(u.api.roh.at(-1)).toContain("Die Zieldosis Zyxomab beträgt 5 mg.");
  expect((u.api.roh.at(-1) ?? "").length).toBeLessThan(60_000);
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
    writeFileSync(path.join(ordner, "evidenz.json"), JSON.stringify({ quellen: [quelle(DIG), quelle("https://example.org/erfunden")], bericht: false }));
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
    expect(evidenzSchema.parse(await antwort.json())).toEqual({ teilfragen: [], quellen: [{ ...quelle(DIG), umfang: "ganz", seiten: null }], bericht: null });

    await u.anfrage("/api/dienstschluessel/tavily", { cookie, methode: "PUT", body: { schluessel: "tvly-von-mia-eigen-9876" } });
    expect(await stand()).toBe("tavily");
  });

  test("kann Turned eine Seite nicht lesen und fehlt der Wortlaut, gilt die Wiedergabe des Modells, gekennzeichnet (Ticket 725)", async () => {
    const wiedergabe = "Laut der Seite senkt Digoxin die Sterblichkeit nicht.";
    writeFileSync(path.join(ordner, "evidenz.json"), JSON.stringify({ quellen: [{ ...quelle(GESPERRT), auszug: "", wiedergabe }, { ...quelle(DIG), wiedergabe: "anders" }], bericht: false }));
    u = await umgebungErstellen([], undefined, { claudeCode: () => cliSuchen([programm]), webabruf: web });
    cookie = await personAnmelden(u, "mia");
    await u.anfrage("/api/modellzugang/claude-code", { cookie, methode: "PUT", body: { gut: "opus", guenstig: "haiku" } });

    const { quellen } = evidenzSchema.parse(await (await suchen("Digoxin")).json());

    expect(quellen.map((q) => [q.umfang, q.auszug])).toEqual([["ki", wiedergabe], ["ganz", quelle(DIG).auszug]]);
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
    openai.antworten = (a) => (a.tools?.some((t) => t.type === "web_search") ? werkzeugAntwort(a.model, "antwort_abgeben", { quellen: [quelle(DIG)], bericht: false }) : kannAlles(a));
    const antwort = await suchen("Digoxin");

    expect(evidenzSchema.parse(await antwort.json()).quellen.map((q) => q.url)).toEqual([DIG]);
    // Ticket 747: "wiedergabe" ist freiwillig, darum kommt die Form über das Werkzeug im Namensraum "turned".
    expect(openai.anfragen.at(-1)?.tools?.map((t) => t.type)).toEqual(["web_search", "namespace"]);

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

  test("eine Seite, die Turned nicht lesen kann, liest Jina Reader mit dem Schlüssel der Person (Ticket 724)", async () => {
    const gelesen: string[] = [];
    const jina = (_: string | URL | Request, init?: RequestInit) => {
      gelesen.push((init?.body as URLSearchParams).get("url") ?? "");
      return Promise.resolve(new Response(`<main><p>${VOLLTEXT}</p></main>`));
    };
    await u.schliessen();
    u = await umgebungErstellen([], undefined, { jina });
    cookie = await personAnmelden(u, "mia");
    const themaId = await themaAnlegen(u, cookie);

    const seite = await hinzufuegen({ art: "thema", themaId }, fund("https://example.org/nur-im-browser"));

    expect(seite.umfang).toBe("ganz");
    expect(gelesen).toEqual(["https://example.org/nur-im-browser"]);
    expect(await datei(seite.dokumentId)).toContain("reduced hospitalisation");
  });

  test("eine Seite ohne lesbaren Text und ohne Auszug wird kein Dokument (Ticket 722)", async () => {
    const themaId = await themaAnlegen(u, cookie);

    const leer = await u.anfrage("/api/evidenz/dokumente", { cookie, body: { ziel: { art: "thema", themaId }, fund: { ...fund(GESPERRT), auszug: " " } } });

    expect(leer.status).toBe(400);
    expect(await dokumente(`/api/themen/${themaId}/dokumente`)).toEqual([]);
  });

  test("ohne Text der Seite wird die Wiedergabe der KI das Dokument, gekennzeichnet als KI-erzeugtes Dokument (Tickets 725 und 734)", async () => {
    const themaId = await themaAnlegen(u, cookie);

    const ki = await hinzufuegen({ art: "thema", themaId }, { ...fund(GESPERRT), auszug: "Laut der Seite kein Effekt.", ki: true });

    expect([ki.status, ki.umfang]).toEqual([201, "ki"]);
    const text = await datei(ki.dokumentId);
    expect(text).toContain("Laut der Seite kein Effekt.");
    expect(text).toContain("KI-erzeugtes Dokument");
    expect(text).toContain("nicht der Wortlaut der Seite");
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

// Ticket 726: Ohne Bericht steht unter den Quellen der Knopf "Zusammenfassung von Turny schreiben".
test("der Bericht zu gefundenen Quellen liest ihren ganzen Text und nimmt den Auszug, wo die Seite gesperrt ist", async () => {
  const bericht = { titel: "Digoxin", text: `Kein Effekt auf die Sterblichkeit (DIG 1997, ${DIG}).` };
  u = await umgebungErstellen([sagt(bericht)], undefined, { webabruf: web });
  cookie = await personAnmelden(u, "mia");

  const antwort = await u.anfrage("/api/evidenz/bericht", {
    cookie,
    body: { auftrag: "Digoxin", quellen: [{ titel: "DIG Trial", url: DIG, auszug: "" }, { titel: "NEJM", url: GESPERRT, auszug: "Auszug der Bezahlseite" }] },
  });

  expect(antwort.status).toBe(200);
  expect(await antwort.json()).toEqual(bericht);
  const anModell = u.api.roh.at(-1) ?? "";
  expect(anModell).toContain("reduced hospitalisation");
  expect(anModell).toContain("Auszug der Bezahlseite");
  expect(anModell).not.toContain("Menü");
});

// Ticket 734: Der Bericht darf ein KI-erzeugtes Dokument nutzen und kennzeichnet jede Aussage, die nur darauf beruht.
test("ein KI-erzeugtes Dokument geht als solches gekennzeichnet an das Modell, ein Wortlaut ohne Kennzeichen", async () => {
  u = await umgebungErstellen([sagt({ titel: "Digoxin", text: "Kein Effekt." })], undefined, { webabruf: web });
  cookie = await personAnmelden(u, "mia");

  const antwort = await u.anfrage("/api/evidenz/bericht", {
    cookie,
    body: { auftrag: "Digoxin", quellen: [{ titel: "Blog", url: GESPERRT, auszug: "Laut dem Blog kein Effekt.", ki: true }, { titel: "Abstract", url: "https://example.org/abstract", auszug: "No effect." }] },
  });

  expect(antwort.status).toBe(200);
  const anModell = JSON.parse(u.api.roh.at(-1) ?? "{}") as unknown;
  const text = JSON.stringify(anModell);
  const quellen = [...text.matchAll(/<quelle>(.*?)<\/quelle>/g)].map((m) => m[1] ?? "");
  expect(quellen).toHaveLength(2);
  expect(quellen[0]).toContain("KI-erzeugtes Dokument");
  expect(quellen[1]).not.toContain("KI-erzeugtes Dokument");
});
