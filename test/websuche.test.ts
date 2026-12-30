import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { dienstschluesselSchema, ichSchema, websucheVorschlagSchema } from "../src/shared/schemas";
import { idAus, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Tickets 291 und 303: der Schlüssel für den Suchdienst, die Websites für "Leitlinien & Behörden" und die Frage zu einem
// Widerspruch. Die Suche selbst prüft evidenz.test.ts. Tavily antwortet hier nur als Attrappe, das Modell aus Aufnahmen.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

const STELLEN = ["Digoxin senkt die Sterblichkeit bei Herzinsuffizienz.", "Digoxin senkt die Sterblichkeit nicht, nur die Hospitalisationen."];
const FRAGE = "Senkt Digoxin die Sterblichkeit bei Herzinsuffizienz?";
/** Die Aufnahme antwortet mit diesem Suchtext in Anführungszeichen, `sagt` ersetzt ihn. */
const AUFNAHME = "websuche-suchtext.sse";
const SUCHTEXT = "digoxin heart failure mortality guideline";
const sagt = (antwort: unknown) => ({
  datei: AUFNAHME,
  ersetzen: { von: JSON.stringify(`"${SUCHTEXT}"\n`).slice(1, -1), durch: JSON.stringify(JSON.stringify(antwort)).slice(1, -1) },
});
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

describe("Schlüssel eintragen", () => {
  test("als Person: die Suche läuft über den eigenen Schlüssel; ein abgelehnter bleibt ungespeichert", async () => {
    const tavily = tavilyAttrappe(["tvly-falsch-geheim-0000"]);
    u = await umgebungErstellen(
      [sagt({ suchen: [{ text: SUCHTEXT, websites: [] }], lesen: [], quellen: [], bericht: null }), sagt({ suchen: [], lesen: [], quellen: [], bericht: null })],
      undefined,
      { tavily: tavily.fetch },
    );
    const mia = await personAnmelden(u, "mia");

    const falsch = await u.anfrage("/api/dienstschluessel/tavily", { cookie: mia, methode: "PUT", body: { schluessel: "tvly-falsch-geheim-0000" } });
    const richtig = await u.anfrage("/api/dienstschluessel/tavily", { cookie: mia, methode: "PUT", body: { schluessel: "tvly-von-mia-eigen-9876" } });
    const gesucht = await u.anfrage("/api/evidenz/suche", { cookie: mia, body: { auftrag: FRAGE } });

    expect(gesucht.status).toBe(200);
    expect(falsch.status).toBe(400);
    expect(await falsch.text()).not.toContain("geheim");
    expect(dienstschluesselSchema.parse(await richtig.json()).tavily).toEqual({ endung: "9876" });
    expect(tavily.anfragen.at(-1)?.schluessel).toBe("tvly-von-mia-eigen-9876");
    const zeilen = await verbrauchLesen(u.db, idAus(mia));
    expect(zeilen.find((z) => z.anbieter === "tavily")).toMatchObject({ modus: "eigenerSchluessel" });
  });
});

describe("Leitlinien und Widerspruch (Tickets 303 und 305)", () => {
  test("Websites für Leitlinien stehen ohne www, Pfad und Doppel in den Einstellungen", async () => {
    u = await umgebungErstellen();
    const eintragen = await u.anfrage("/api/ich", {
      cookie: await personAnmelden(u, "mia"),
      methode: "PATCH",
      body: { leitlinienWebsites: ["https://www.AWMF.org/leitlinien", "bag.admin.ch", "awmf.org"] },
    });
    expect(ichSchema.parse(await eintragen.json()).leitlinienWebsites).toEqual(["awmf.org", "bag.admin.ch"]);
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
    u = await umgebungErstellen([sagt({ frage: FRAGE, quellen: ["leitlinien", "erfunden", "pubmed", "cochrane"] })], undefined, { tavily: tavilyAttrappe().fetch });
    const cookie = await personAnmelden(u, "mia");

    const antwort = await u.anfrage("/api/websuche/vorschlag", { cookie, body: { stellen: STELLEN, vorschlag: "Die Leitlinie prüfen." } });

    expect(antwort.status).toBe(200);
    expect(websucheVorschlagSchema.parse(await antwort.json())).toEqual({ frage: FRAGE, quellen: ["leitlinien", "pubmed"] });
  });
});
