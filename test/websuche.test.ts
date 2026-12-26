import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { administratorMachen } from "../src/server/konto";
import {
  dienstschluesselSchema,
  fehlerSchema,
  ichSchema,
  kontextSchema,
  lernzielListeSchema,
  sessionSchema,
  websucheSchema,
  websucheVorschlagSchema,
  type Quellenart,
} from "../src/shared/schemas";
import { QUELLEN_DOMAINS } from "../src/server/websuche";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 291, entschieden am 20.12.2026 vom Gründer: Turny sucht im Web über einen eigenen Suchdienst, zuerst Tavily,
// nicht über die Websuche eines Modellanbieters. Tavily antwortet hier nur als Attrappe, das Modell aus Aufnahmen.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

const STELLEN = ["Digoxin senkt die Sterblichkeit bei Herzinsuffizienz.", "Digoxin senkt die Sterblichkeit nicht, nur die Hospitalisationen."];
/** Ticket 303: was die Person unter "Was suchst du?" schreibt. */
const FRAGE = "Senkt Digoxin die Sterblichkeit bei Herzinsuffizienz?";
/** Die Aufnahme antwortet mit dem Suchtext in Anführungszeichen und einem Zeilenumbruch, der Server nimmt nur den Suchtext. */
const AUFNAHME = "websuche-suchtext.sse";
const SUCHTEXT = "digoxin heart failure mortality guideline";
const TREFFER = [
  { title: "ESC Guidelines Heart Failure", url: "https://example.org/esc", content: "Digoxin may be considered …", score: 0.9 },
  { title: "DIG Trial", url: "https://example.org/dig", content: "No effect on overall mortality …", score: 0.8 },
];

/** Tavily als Attrappe: hält Schlüssel und Anfrage fest, lehnt die Schlüssel in `ablehnen` ab wie mit HTTP 401. */
function tavilyAttrappe(ablehnen: string[] = []) {
  const anfragen: { schluessel: string; body: Record<string, unknown> }[] = [];
  const fetch = (_: string | URL | Request, init?: RequestInit) => {
    const schluessel = (new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, "");
    anfragen.push({ schluessel, body: JSON.parse(init?.body as string) as Record<string, unknown> });
    if (ablehnen.includes(schluessel)) {
      return Promise.resolve(new Response(JSON.stringify({ detail: { error: `Unauthorized: invalid API key ${schluessel}` } }), { status: 401 }));
    }
    return Promise.resolve(Response.json({ query: "q", results: TREFFER, usage: { credits: 1 } }));
  };
  return { anfragen, fetch };
}

const suchen = (cookie: string, quellen: Quellenart[] = []) => u.anfrage("/api/websuche", { cookie, body: { frage: FRAGE, quellen } });

async function personId(cookie: string): Promise<string> {
  return (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
}

describe("Websuche über den Schlüssel von turned", () => {
  test("das Modell schreibt den Suchtext, Tavily sucht, die Antwort nennt die Quellen, der Verbrauch zählt die Suche", async () => {
    const tavily = tavilyAttrappe();
    u = await umgebungErstellen([AUFNAHME], undefined, { tavily: tavily.fetch });
    const cookie = await personAnmelden(u, "mia");

    const antwort = await suchen(cookie);

    expect(antwort.status).toBe(200);
    expect(websucheSchema.parse(await antwort.json())).toEqual({
      dienst: "tavily",
      anfrage: SUCHTEXT,
      quellen: [
        { titel: "ESC Guidelines Heart Failure", url: "https://example.org/esc", auszug: "Digoxin may be considered …" },
        { titel: "DIG Trial", url: "https://example.org/dig", auszug: "No effect on overall mortality …" },
      ],
    });
    // An Tavily geht nur der Suchtext des Modells, nichts über die Person.
    expect(tavily.anfragen).toHaveLength(1);
    expect(tavily.anfragen[0]?.schluessel).toBe("tvly-turned");
    expect(tavily.anfragen[0]?.body).toEqual({ query: SUCHTEXT, search_depth: "basic", max_results: 5, include_usage: true });
    const zeilen = await verbrauchLesen(u.db, await personId(cookie));
    const suche = zeilen.find((z) => z.anbieter === "tavily");
    expect(suche).toMatchObject({ zweck: "websuche", modus: "turned", eingabeTokens: null });
    // Eine einfache Suche kostet 1 Credit zu 0.008 Dollar, laut tavily.com/pricing.
    expect(suche?.kostenDollar).toBeCloseTo(0.008, 10);
    expect(zeilen.filter((z) => z.zweck === "websuche")).toHaveLength(2);
  });

  test("Treffer mit einer Adresse, die kein Weblink ist, lässt der Server weg", async () => {
    const fetch = () =>
      Promise.resolve(Response.json({ results: [{ title: "Falle", url: "javascript:alert(1)", content: "x" }, TREFFER[1]] }));
    u = await umgebungErstellen([AUFNAHME], undefined, { tavily: fetch });

    const antwort = await suchen(await personAnmelden(u, "mia"));

    expect(websucheSchema.parse(await antwort.json()).quellen.map((q) => q.url)).toEqual(["https://example.org/dig"]);
  });
});

describe("ohne Schlüssel", () => {
  test("gibt es keine Suche: kein Aufruf an Tavily und keiner ans Modell", async () => {
    const tavily = tavilyAttrappe();
    u = await umgebungErstellen([AUFNAHME], undefined, { tavily: tavily.fetch, dienstUmgebung: {} });

    const antwort = await suchen(await personAnmelden(u, "mia"));

    expect(antwort.status).toBe(503);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("keine_websuche");
    expect(tavily.anfragen).toEqual([]);
    expect(u.api.anfragen).toEqual([]);
  });
});

describe("Schlüssel eintragen", () => {
  test("als Administrator: geprüft, gilt ohne Neustart, die Person erfährt nur, dass es eine Vorgabe gibt", async () => {
    const tavily = tavilyAttrappe();
    u = await umgebungErstellen([AUFNAHME], undefined, { tavily: tavily.fetch, dienstUmgebung: {} });
    const ada = await personAnmelden(u, "ada");
    await administratorMachen(u.auth, "ada");
    const mia = await personAnmelden(u, "mia");

    const speichern = await u.anfrage("/api/admin/dienste/tavily", { cookie: ada, methode: "PUT", body: { schluessel: "tvly-vom-administrator-1234" } });

    expect(speichern.status).toBe(200);
    const stand = await (await u.anfrage("/api/dienstschluessel", { cookie: mia })).text();
    expect(dienstschluesselSchema.parse(JSON.parse(stand))).toMatchObject({ vorgabe: { tavily: true }, tavily: null });
    expect(stand).not.toContain("1234");
    expect((await suchen(mia)).status).toBe(200);
    expect(tavily.anfragen.map((a) => a.schluessel)).toEqual(["tvly-vom-administrator-1234", "tvly-vom-administrator-1234"]);
  });

  test("als Person: der eigene Schlüssel geht vor und zählt nicht zum Kostenlimit; ein abgelehnter bleibt ungespeichert", async () => {
    const tavily = tavilyAttrappe(["tvly-falsch-geheim-0000"]);
    u = await umgebungErstellen([AUFNAHME], undefined, { tavily: tavily.fetch });
    const mia = await personAnmelden(u, "mia");

    const falsch = await u.anfrage("/api/dienstschluessel/tavily", { cookie: mia, methode: "PUT", body: { schluessel: "tvly-falsch-geheim-0000" } });
    const richtig = await u.anfrage("/api/dienstschluessel/tavily", { cookie: mia, methode: "PUT", body: { schluessel: "tvly-von-mia-eigen-9876" } });
    await suchen(mia);

    expect(falsch.status).toBe(400);
    expect(await falsch.text()).not.toContain("geheim");
    expect(dienstschluesselSchema.parse(await richtig.json()).tavily).toEqual({ endung: "9876" });
    expect(tavily.anfragen.at(-1)?.schluessel).toBe("tvly-von-mia-eigen-9876");
    const zeilen = await verbrauchLesen(u.db, await personId(mia));
    expect(zeilen.find((z) => z.anbieter === "tavily")).toMatchObject({ modus: "eigenerSchluessel" });
  });
});

describe("Fenster \"Externe Evidenz suchen\" (Ticket 303)", () => {
  test("Quellenarten mit Website schränken die Suche ein, die übrigen ergänzen den Suchtext in einer zweiten Suche", async () => {
    const tavily = tavilyAttrappe();
    u = await umgebungErstellen([AUFNAHME], undefined, { tavily: tavily.fetch });
    const cookie = await personAnmelden(u, "mia");

    const antwort = await suchen(cookie, ["pubmed", "fachbuecher"]);

    expect(antwort.status).toBe(200);
    expect(tavily.anfragen.map((a) => [a.body.query, a.body.include_domains])).toEqual([
      [SUCHTEXT, QUELLEN_DOMAINS.pubmed],
      [`${SUCHTEXT} textbook`, undefined],
    ]);
    // Dieselbe Adresse aus beiden Suchen steht nur einmal da, jede Suche zählt im Verbrauch.
    expect(websucheSchema.parse(await antwort.json()).quellen).toHaveLength(2);
    const zeilen = await verbrauchLesen(u.db, await personId(cookie));
    expect(zeilen.filter((z) => z.anbieter === "tavily")).toHaveLength(2);
  });

  // Ticket 305, entschieden am 21.12.2026 vom Gründer: Die Websites für "Leitlinien & Behörden" trägt die Person in den
  // Einstellungen ein. Ohne Eintrag filtert die Art nicht und ergänzt den Suchtext wie "Fachbücher".
  test("Leitlinien & Behörden sucht auf den Websites der Person, ohne Eintrag als Begriff im Suchtext", async () => {
    const tavily = tavilyAttrappe();
    u = await umgebungErstellen([AUFNAHME, AUFNAHME], undefined, { tavily: tavily.fetch });
    const cookie = await personAnmelden(u, "mia");

    expect((await suchen(cookie, ["leitlinien"])).status).toBe(200);
    const eintragen = await u.anfrage("/api/ich", {
      cookie,
      methode: "PATCH",
      body: { leitlinienWebsites: ["https://www.AWMF.org/leitlinien", "bag.admin.ch", "awmf.org"] },
    });
    expect(ichSchema.parse(await eintragen.json()).leitlinienWebsites).toEqual(["awmf.org", "bag.admin.ch"]);
    expect((await suchen(cookie, ["leitlinien"])).status).toBe(200);

    expect(tavily.anfragen.map((a) => [a.body.query, a.body.include_domains])).toEqual([
      [`${SUCHTEXT} clinical practice guideline`, undefined],
      [SUCHTEXT, ["awmf.org", "bag.admin.ch"]],
    ]);
  });

  test("eine Website ohne Punkt, mit Leerzeichen oder als IP-Adresse lehnt der Server ab", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "mia");
    for (const falsch of ["localhost", "awmf org", "192.168.1.1"]) {
      const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { leitlinienWebsites: [falsch] } });
      expect(antwort.status).toBe(400);
    }
  });

  test("an einem Widerspruch schreibt das günstige Modell die Frage und wählt nur bekannte Quellenarten vor", async () => {
    const vorschlag = JSON.stringify({ frage: FRAGE, quellen: ["leitlinien", "erfunden", "pubmed", "cochrane"] });
    const aufnahme = { datei: AUFNAHME, ersetzen: { von: JSON.stringify(`"${SUCHTEXT}"\n`).slice(1, -1), durch: JSON.stringify(vorschlag).slice(1, -1) } };
    u = await umgebungErstellen([aufnahme], undefined, { tavily: tavilyAttrappe().fetch });
    const cookie = await personAnmelden(u, "mia");

    const antwort = await u.anfrage("/api/websuche/vorschlag", { cookie, body: { stellen: STELLEN, vorschlag: "Die Leitlinie prüfen." } });

    expect(antwort.status).toBe(200);
    expect(websucheVorschlagSchema.parse(await antwort.json())).toEqual({ frage: FRAGE, quellen: ["leitlinien", "pubmed"] });
  });

  test("\"Als Quelle hinzufügen\": Der Fund wird ein Dokument mit Adresse, das die Session als Material liest", async () => {
    u = await umgebungErstellen([], undefined, { tavily: tavilyAttrappe().fetch });
    const cookie = await personAnmelden(u, "mia");
    const sessionId = await sessionOhnePlan(u, cookie);
    const fund = { titel: "DIG Trial", url: "https://example.org/dig", auszug: "No effect on overall mortality.", anfrage: SUCHTEXT, dienst: "tavily" };

    const erst = await u.anfrage(`/api/sessions/${sessionId}/webfunde`, { cookie, body: fund });
    const nochmal = await u.anfrage(`/api/sessions/${sessionId}/webfunde`, { cookie, body: fund });
    const { dokumentId } = (await erst.json()) as { dokumentId: string };
    const hinzu = await u.anfrage(`/api/sessions/${sessionId}/kontext`, { cookie, methode: "PUT", body: { art: "dokument", id: dokumentId, zustand: "an" } });

    expect(erst.status).toBe(201);
    expect(((await nochmal.json()) as { dokumentId: string }).dokumentId).toBe(dokumentId);
    expect(hinzu.status).toBe(200);
    const eintrag = kontextSchema.parse(await hinzu.json()).dokumente.find((d) => d.id === dokumentId);
    expect(eintrag).toMatchObject({ dateiname: "DIG Trial", art: "text", webadresse: "https://example.org/dig", an: true, hinzugefuegt: true });
    const inhalt = (await (await u.anfrage(`/api/dokumente/${dokumentId}/datei`, { cookie })).text());
    expect(inhalt).toContain("https://example.org/dig");
    expect(inhalt).toContain("No effect on overall mortality.");
  });

  test("ein Fund mit einer Adresse, die kein Weblink ist, wird nicht angelegt", async () => {
    u = await umgebungErstellen([], undefined, { tavily: tavilyAttrappe().fetch });
    const cookie = await personAnmelden(u, "mia");
    const sessionId = await sessionOhnePlan(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${sessionId}/webfunde`, {
      cookie,
      body: { titel: "Falle", url: "javascript:alert(1)", auszug: "", anfrage: SUCHTEXT, dienst: "tavily" },
    });

    expect(antwort.status).toBe(400);
  });
});

/** Eine Session im Thema mit einem Skript, ohne Plan. */
async function sessionOhnePlan(umgebung: Umgebung, cookie: string): Promise<string> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const hochgeladen = await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "Digoxin senkt die Sterblichkeit." });
  const dokumentId = ((await hochgeladen.json()) as { id: string }).id;
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: { lernziele: [{ wortlaut: "Digoxin einordnen", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id) },
  });
  return sessionSchema.parse(await gestartet.json()).id;
}
