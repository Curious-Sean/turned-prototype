import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
import { administratorMachen } from "../src/server/konto";
import { cohereErstellen } from "../src/server/bedeutung";
import { verbrauchLesen } from "../src/server/gateway";
import { dienstschluesselSchema, fehlerSchema, lernsucheSchema, modellseiteSchema, suchergebnisSchema, umschriftSchema } from "../src/shared/schemas";
import { cohereAttrappe } from "./cohere-attrappe";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 261: Der Administrator trägt die Schlüssel von turned für Cohere, Jev und Deepgram auf der Seite "Modelle" ein,
// wie die Schlüssel der Modellanbieter (Ticket 70). Ein kleiner Aufruf ohne Daten über Personen prüft jeden vor dem
// Speichern. Er gilt ohne Neustart, ein Schlüssel aus der Umgebung geht vor, der eigene Schlüssel einer Person auch.
// Alle Dienste antworten hier nur als Attrappe.

const COHERE = "co-vom-administrator-1234";
const DEEPGRAM = "dg-vom-administrator-5678";
const JEV = "ts-vom-administrator-9abc";

let u: Umgebung;
afterEach(async () => {
  vi.restoreAllMocks();
  await u.schliessen();
});

/** Deepgram als Attrappe: hält den Schlüssel jeder Anfrage fest, lehnt die in `ablehnen` ab wie mit HTTP 401. */
function deepgramAttrappe(ablehnen: string[] = []) {
  const schluessel: string[] = [];
  const fetch = (_: string | URL | Request, init?: RequestInit) => {
    const s = (new Headers(init?.headers).get("authorization") ?? "").replace(/^Token /, "");
    schluessel.push(s);
    if (ablehnen.includes(s)) {
      // Wie manche Dienste wiederholt die Attrappe den Schlüssel in der Fehlermeldung.
      return Promise.resolve(new Response(JSON.stringify({ err_code: "INVALID_AUTH", err_msg: `Invalid credentials: ${s}` }), { status: 401 }));
    }
    return Promise.resolve(
      Response.json({ metadata: { duration: 6 }, results: { channels: [{ alternatives: [{ transcript: "Systole" }] }] } }),
    );
  };
  return { schluessel, fetch };
}

/** Jev als Attrappe: wählt immer die erste Option sicher, bejaht Ja-Nein-Fragen und hält den Schlüssel jeder Anfrage fest. */
function jevAttrappe() {
  const schluessel: string[] = [];
  const fetch = (_: string | URL | Request, init?: RequestInit) => {
    schluessel.push((new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, ""));
    const fragen = JSON.parse(init?.body as string) as { questions: Record<string, { criteria?: Record<string, string> }> };
    const answers = Object.fromEntries(
      Object.entries(fragen.questions).map(([id, f]): [string, unknown] => {
        if (!f.criteria) return [id, { noul: 0.9 }];
        const wahl = Object.keys(f.criteria)[0] ?? "";
        return [id, { choice: wahl, probabilities: { [wahl]: 0.99 }, confidence: 0.99 }];
      }),
    );
    return Promise.resolve(Response.json({ model: "jev-test", usage: { input_tokens: 10, output_tokens: 2 }, answers }));
  };
  return { schluessel, fetch };
}

async function administrator(name = "ada"): Promise<string> {
  const cookie = await personAnmelden(u, name);
  await administratorMachen(u.auth, name);
  return cookie;
}

async function speichern(cookie: string, dienst: string, schluessel: string): Promise<Response> {
  return u.anfrage(`/api/admin/dienste/${dienst}`, { cookie, methode: "PUT", body: { schluessel } });
}

async function dienste(cookie: string) {
  const antwort = await u.anfrage("/api/admin/modelle", { cookie });
  expect(antwort.status).toBe(200);
  return modellseiteSchema.parse(await antwort.json()).dienste;
}

function umschreiben(cookie: string): Promise<Response> {
  const formular = new FormData();
  formular.set("ton", new File([new Uint8Array([1, 2, 3])], "aufnahme.wav", { type: "audio/wav" }));
  return u.anfrage("/api/umschrift", { cookie, body: formular });
}

describe("Cohere", () => {
  test("ohne Schlüssel sucht turned nach Wortlaut, nach dem Eintragen nach Bedeutung, ohne Neustart; Löschen schaltet zurück", async () => {
    const cohere = cohereAttrappe();
    u = await umgebungErstellen([], undefined, { cohere, dienstUmgebung: {} });
    const ada = await administrator();
    const suche = async () => suchergebnisSchema.parse(await (await u.anfrage("/api/suche?q=Herz", { cookie: ada })).json()).bedeutung;
    expect(await suche()).toBe("aus");

    const antwort = await speichern(ada, "cohere", COHERE);

    expect(antwort.status).toBe(200);
    expect(modellseiteSchema.parse(await antwort.json()).dienste[0]).toEqual({
      dienst: "cohere",
      gilt: "gespeichert",
      umgebung: null,
      gespeichert: { endung: "1234", lesbar: true },
    });
    // Der Prüfaufruf bettet einen festen Satz ein, keine Daten über Personen, und steht nicht im Verbrauch.
    expect(cohere.anfragen).toHaveLength(1);
    expect(cohere.anfragen[0]?.schluessel).toBe(COHERE);
    expect(cohere.anfragen[0]?.koerper.texts).toEqual(["Prüfaufruf von turned."]);
    expect(await suche()).toBe("bereit");
    expect(cohere.anfragen.at(-1)?.schluessel).toBe(COHERE);

    // Ersetzen: Der neue gilt sofort. In der Datenbank steht keiner der beiden im Klartext.
    expect((await speichern(ada, "cohere", "co-der-zweite-schluessel-5555")).status).toBe(200);
    await suche();
    expect(cohere.anfragen.at(-1)?.schluessel).toBe("co-der-zweite-schluessel-5555");
    const { rows } = await u.db.pool.query<{ schluessel: string }>("SELECT schluessel FROM anbieterschluessel WHERE anbieter = 'cohere'");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.schluessel).toMatch(/^v1\./);
    expect(rows[0]?.schluessel).not.toContain("co-der-zweite");

    const geloescht = await u.anfrage("/api/admin/dienste/cohere", { cookie: ada, methode: "DELETE" });

    expect(geloescht.status).toBe(200);
    expect(modellseiteSchema.parse(await geloescht.json()).dienste[0]?.gilt).toBeNull();
    expect(await suche()).toBe("aus");
  });
});

describe("Deepgram", () => {
  test("ein abgelehnter Schlüssel bleibt ungespeichert, die Meldung nennt den Grund, aber nie den Schlüssel", async () => {
    const deepgram = deepgramAttrappe(["dg-falsch-geheim-0000"]);
    u = await umgebungErstellen([], undefined, { deepgram: deepgram.fetch, dienstUmgebung: {} });
    const ada = await administrator();
    const log = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(console, "info")];

    const antwort = await speichern(ada, "deepgram", "dg-falsch-geheim-0000");

    expect(antwort.status).toBe(400);
    const text = await antwort.text();
    expect(text).not.toContain("dg-falsch-geheim");
    const fehler = fehlerSchema.parse(JSON.parse(text));
    expect(fehler.code).toBe("schluessel_abgelehnt");
    expect(fehler.meldung).toMatch(/^Deepgram lehnt den Schlüssel ab: .*HTTP 401.*Invalid credentials/);
    expect((await dienste(ada)).find((d) => d.dienst === "deepgram")).toMatchObject({ gilt: null, gespeichert: null });
    expect(JSON.stringify(log.flatMap((l) => l.mock.calls))).not.toContain("dg-falsch-geheim");
  });

  test("ein eingetragener Schlüssel gilt sofort fürs Mikrofon; der eigene Schlüssel der Person geht vor", async () => {
    const deepgram = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: deepgram.fetch, dienstUmgebung: {} });
    const ada = await administrator();
    const mia = await personAnmelden(u, "mia");
    expect((await umschreiben(mia)).status).toBe(503);

    expect((await speichern(ada, "deepgram", DEEPGRAM)).status).toBe(200);
    const antwort = await umschreiben(mia);

    expect(antwort.status).toBe(200);
    expect(umschriftSchema.parse(await antwort.json()).text).toBe("Systole");
    expect(deepgram.schluessel.at(-1)).toBe(DEEPGRAM);
    expect(
      (await u.anfrage("/api/dienstschluessel/deepgram", { cookie: mia, methode: "PUT", body: { schluessel: "dg-von-mia-geheim-4321" } })).status,
    ).toBe(200);
    await umschreiben(mia);
    expect(deepgram.schluessel.at(-1)).toBe("dg-von-mia-geheim-4321");
  });

  test("ein Schlüssel aus der Umgebung geht dem eingetragenen vor, die Seite sagt, welcher gilt", async () => {
    const deepgram = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: deepgram.fetch, dienstUmgebung: { DEEPGRAM_API_KEY: "dg-aus-der-umgebung-eeee" } });
    const ada = await administrator();

    const antwort = await speichern(ada, "deepgram", DEEPGRAM);

    expect(modellseiteSchema.parse(await antwort.json()).dienste.find((d) => d.dienst === "deepgram")).toEqual({
      dienst: "deepgram",
      gilt: "umgebung",
      umgebung: { endung: "eeee" },
      gespeichert: { endung: "5678", lesbar: true },
    });
    await umschreiben(await personAnmelden(u, "mia"));
    expect(deepgram.schluessel.at(-1)).toBe("dg-aus-der-umgebung-eeee");
  });
});

describe("Jev", () => {
  test("nach dem Eintragen wählt Jev mit dem Schlüssel, und Personen dürfen einen eigenen Jev-Schlüssel speichern", async () => {
    const jev = jevAttrappe();
    u = await umgebungErstellen([], undefined, { jev: jev.fetch, dienstUmgebung: {} });
    const ada = await administrator();
    const mia = await personAnmelden(u, "mia");
    const angeboten = async () =>
      dienstschluesselSchema.parse(await (await u.anfrage("/api/dienstschluessel", { cookie: mia })).json()).verfuegbar.typesafe;
    expect(await angeboten()).toBe(false);

    const antwort = await speichern(ada, "typesafe", JEV);

    expect(antwort.status).toBe(200);
    expect(jev.schluessel).toEqual([JEV]);
    expect(await angeboten()).toBe(true);
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie: mia }) }))?.user.id ?? "";
    await u.jev.waehlen("Lage", { f: { anweisung: "Wähle.", optionen: { a: "A", b: "B" } } }, { personId, sessionId: randomUUID() });
    expect(jev.schluessel.at(-1)).toBe(JEV);
    // Nur der Aufruf für die Person steht im Verbrauch, der Prüfaufruf nicht.
    expect(await verbrauchLesen(u.db, personId)).toHaveLength(1);
  });

  test("die Lernsuche der Übersicht fragt Jev erst, wenn ein Schlüssel eingetragen ist, und nach dem Löschen nicht mehr", async () => {
    const jev = jevAttrappe();
    u = await umgebungErstellen([], undefined, { jev: jev.fetch, dienstUmgebung: {} });
    const ada = await administrator();
    const mia = await personAnmelden(u, "mia");
    await u.anfrage("/api/sessions", { cookie: mia, body: { themaId: null, schwerpunkt: "Niere", dokumentIds: [], lernzielIds: [] } });
    const geordnetVon = async () =>
      lernsucheSchema.parse(await (await u.anfrage("/api/lernsuche?q=Niere", { cookie: mia })).json()).geordnetVon;

    expect(await geordnetVon()).toBe("stichwort");
    expect(jev.schluessel).toEqual([]);

    await speichern(ada, "typesafe", JEV);
    expect(await geordnetVon()).toBe("jev");
    expect(jev.schluessel.at(-1)).toBe(JEV);

    await u.anfrage("/api/admin/dienste/typesafe", { cookie: ada, methode: "DELETE" });
    expect(await geordnetVon()).toBe("stichwort");
  });
});

// Manche Dienste wiederholen den Schlüssel in ihrer Fehlermeldung, auch an einer Stelle, an der turned den Text kürzt.
describe("Ein Dienst wiederholt den Schlüssel in seiner Fehlermeldung", () => {
  const GEHEIM = "geheim-vom-administrator-abcdefgh";
  /** Der Schlüssel beginnt vor Zeichen 300 und endet danach. */
  const wiederholt = () => Promise.resolve(new Response(`${"x".repeat(285)}${GEHEIM}`, { status: 401 }));

  test.each(["cohere", "typesafe", "deepgram"])("%s: auch ein angeschnittener Schlüssel fehlt in der Antwort beim Speichern", async (dienst) => {
    const cohere = { ...cohereAttrappe(), fetch: wiederholt };
    u = await umgebungErstellen([], undefined, { cohere, jev: wiederholt, deepgram: wiederholt, dienstUmgebung: {} });

    const antwort = await speichern(await administrator(), dienst, GEHEIM);

    expect(antwort.status).toBe(400);
    expect(await antwort.text()).not.toContain("geheim");
  });

  test("Mikrofon: Person und Protokoll sehen den Schlüssel von turned auch später nicht", async () => {
    u = await umgebungErstellen([], undefined, { deepgram: wiederholt, dienstUmgebung: { DEEPGRAM_API_KEY: GEHEIM } });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const antwort = await umschreiben(await personAnmelden(u, "mia"));

    expect(antwort.status).toBe(502);
    expect(await antwort.text()).not.toContain("geheim");
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("geheim");
  });

  test("Jev und Cohere: der Fehler eines Aufrufs nennt den Schlüssel nicht", async () => {
    const cohere = { ...cohereAttrappe(), fetch: wiederholt };
    u = await umgebungErstellen([], undefined, { cohere, jev: wiederholt, dienstUmgebung: { COHERE_API_KEY: GEHEIM, TYPESAFE_API_KEY: GEHEIM } });
    const cookie = await personAnmelden(u, "mia");
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    const grund = async (arbeit: Promise<unknown>) => String(await arbeit.then(() => "kein Fehler", (f: unknown) => f));

    const jev = await grund(u.jev.waehlen("Lage", { f: { anweisung: "Wähle.", optionen: { a: "A" } } }, { personId, sessionId: randomUUID() }));
    const embed = await grund(
      cohereErstellen({ schluessel: GEHEIM, fetch: wiederholt }).einbetten(["Herz"], "anfrage", { personId, sessionId: null }),
    );

    for (const text of [jev, embed]) {
      expect(text).toContain("401");
      expect(text).not.toContain("geheim");
    }
  });
});

describe("Nur der Administrator", () => {
  test("andere Personen bekommen 403 beim Speichern und Löschen, nichts ändert sich", async () => {
    const deepgram = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: deepgram.fetch, dienstUmgebung: {} });
    const ada = await administrator();
    const mia = await personAnmelden(u, "mia");
    expect((await speichern(ada, "deepgram", DEEPGRAM)).status).toBe(200);

    const ersetzen = await speichern(mia, "deepgram", "dg-von-mia-geheim-4321");
    const loeschen = await u.anfrage("/api/admin/dienste/deepgram", { cookie: mia, methode: "DELETE" });

    expect(ersetzen.status).toBe(403);
    expect(loeschen.status).toBe(403);
    expect(fehlerSchema.parse(await ersetzen.json()).code).toBe("kein_administrator");
    expect(deepgram.schluessel).toEqual([DEEPGRAM]);
    expect((await dienste(ada)).find((d) => d.dienst === "deepgram")?.gespeichert?.endung).toBe("5678");
  });

  test("die Seite nennt nie einen ganzen Schlüssel", async () => {
    u = await umgebungErstellen([], undefined, { deepgram: deepgramAttrappe().fetch, dienstUmgebung: { COHERE_API_KEY: "co-aus-der-umgebung-ffff" } });
    const ada = await administrator();
    await speichern(ada, "deepgram", DEEPGRAM);

    const text = await (await u.anfrage("/api/admin/modelle", { cookie: ada })).text();

    expect(text).not.toContain(DEEPGRAM);
    expect(text).not.toContain("co-aus-der-umgebung");
  });
});

// Ticket 284, entschieden am 20.12.2026 vom Gründer: Die Schlüssel des Administrators sind die Vorgabe für jede Person.
// Je Dienst kann sie auf einen eigenen Schlüssel umsteigen und wieder zurück.
describe("Vorgabe des Administrators", () => {
  async function stand(cookie: string) {
    return dienstschluesselSchema.parse(await (await u.anfrage("/api/dienstschluessel", { cookie })).json());
  }

  test("ohne eigenen Schlüssel gilt die Vorgabe, mit eigenem der eigene, Löschen schaltet zurück", async () => {
    const deepgram = deepgramAttrappe();
    u = await umgebungErstellen([], undefined, { deepgram: deepgram.fetch, dienstUmgebung: {} });
    const ada = await administrator();
    const mia = await personAnmelden(u, "mia");
    expect((await stand(mia)).vorgabe.deepgram).toBe(false);
    await speichern(ada, "deepgram", DEEPGRAM);
    expect(await stand(mia)).toMatchObject({ vorgabe: { deepgram: true }, deepgram: null });
    await umschreiben(mia);

    const eigener = "dg-von-mia-eigener-4321";
    await u.anfrage("/api/dienstschluessel/deepgram", { cookie: mia, methode: "PUT", body: { schluessel: eigener } });
    expect((await stand(mia)).deepgram).toEqual({ endung: "4321" });
    await umschreiben(mia);
    await u.anfrage("/api/dienstschluessel/deepgram", { cookie: mia, methode: "DELETE" });
    expect((await stand(mia)).deepgram).toBeNull();
    await umschreiben(mia);

    // Vorgabe, Prüfaufruf des Administrators eingerechnet; dann Prüfaufruf und Umschrift mit dem eigenen; dann wieder die Vorgabe.
    expect(deepgram.schluessel).toEqual([DEEPGRAM, DEEPGRAM, eigener, eigener, DEEPGRAM]);
  });

  test("kein Aufruf gibt einer Person den Schlüssel des Administrators aus, auch nicht die Endung", async () => {
    const MODELL = "sk-or-vom-administrator-wxyz";
    u = await umgebungErstellen([], undefined, { deepgram: deepgramAttrappe().fetch, jev: jevAttrappe().fetch, dienstUmgebung: {} });
    const ada = await administrator();
    expect((await speichern(ada, "deepgram", DEEPGRAM)).status).toBe(200);
    expect((await speichern(ada, "typesafe", JEV)).status).toBe(200);
    expect((await u.anfrage("/api/admin/schluessel/openrouter", { cookie: ada, methode: "PUT", body: { schluessel: MODELL } })).status).toBe(200);
    const mia = await personAnmelden(u, "mia");

    const antworten: string[] = [];
    for (const pfad of ["/api/dienstschluessel", "/api/modellzugang", "/api/profil", "/api/einstellungen", "/api/admin/modelle"]) {
      antworten.push(await (await u.anfrage(pfad, { cookie: mia })).text());
    }
    const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie: mia })).arrayBuffer()));
    antworten.push([...dateien.values()].map((d) => new TextDecoder().decode(d)).join("\n"));

    expect((await u.anfrage("/api/admin/modelle", { cookie: mia })).status).toBe(403);
    for (const text of antworten) {
      for (const geheim of [DEEPGRAM, JEV, MODELL, "5678", "9abc", "wxyz"]) expect(text).not.toContain(geheim);
    }
  });
});
