import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { gespraechSchema, lernzielListeSchema, sessionSchema, type Session } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Planmodus, Ticket 83. Siehe 03-lernablauf.md, "Ablauf einer Session": Nur im Planmodus darf Turny den Plan ändern,
// das setzt der Code durch. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Lena startet eine Session zu L1 und L2, Turny plant zwei Schritte: "Der Kreislauf" mit L1, "Wie ACE-Hemmer wirken" mit L2. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string): Promise<string> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokument = await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." });
  const { id: dokumentId } = (await dokument.json()) as { id: string };
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
          ],
        },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return id;
}

async function planmodus(umgebung: Umgebung, cookie: string, id: string, an: boolean): Promise<Session> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/planmodus`, { cookie, body: { an } });
  expect(antwort.status).toBe(200);
  return sessionSchema.parse(await antwort.json());
}

async function planLesen(umgebung: Umgebung, cookie: string, id: string) {
  const s = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
  return (s.plan ?? []).map(({ nr, name, status }) => ({ nr, name, status }));
}

const PLAN_VORHER = [
  { nr: 1, name: "Der Kreislauf", status: "laeuft" },
  { nr: 2, name: "Wie ACE-Hemmer wirken", status: "offen" },
];

describe("Planmodus", () => {
  test("Turny ändert den Plan im Planmodus: ein entfernter Schritt mit offenem Lernziel gilt als ausgelassen, danach geht es an derselben Stelle weiter", async () => {
    u = await umgebungErstellen(["plan-zwei-schritte.sse", "planmodus-aendern.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    expect(await planLesen(u, cookie, id)).toEqual(PLAN_VORHER);

    expect((await planmodus(u, cookie, id, true)).planmodus).toBe(true);
    const antwort = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Lass die ACE-Hemmer heute weg.", sicherheit: null } });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    expect(await planLesen(u, cookie, id)).toEqual([
      { nr: 1, name: "Den Kreislauf verstehen", status: "laeuft" },
      { nr: 2, name: "Wie ACE-Hemmer wirken", status: "ausgelassen" },
    ]);
    const imModus = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(imModus.nachrichten.at(-1)?.text).toBe("Gut, wir lassen die ACE-Hemmer heute weg und bleiben beim Kreislauf.");

    expect((await planmodus(u, cookie, id, false)).planmodus).toBe(false);
    const danach = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(danach.offen?.art).toBe("einschaetzung");
  });

  test("ausserhalb des Planmodus weist der Code eine Planänderung ab", async () => {
    let weiter = () => {};
    const gehalten: Aufnahme = { datei: "planmodus-aendern.sse", halt: { nachEreignissen: 0, weiter: new Promise<void>((r) => (weiter = r)) } };
    u = await umgebungErstellen(["plan-zwei-schritte.sse", gehalten]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await planmodus(u, cookie, id, true);

    // Turny schreibt die Planänderung noch, da kehrt die Person mit "Weiter lernen" zurück.
    const turn = u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Lass die ACE-Hemmer heute weg.", sicherheit: null } });
    await expect.poll(() => u?.api.anfragen.length).toBe(2);
    await planmodus(u, cookie, id, false);
    weiter();
    await alleEreignisse(await turn);

    expect(await planLesen(u, cookie, id)).toEqual(PLAN_VORHER);
  });

  // Ticket 218: Der Plan der Themenseite ist ein gemeinsamer Plan. Ändert Turny im Planmodus die Reihenfolge, sieht die
  // Person sie dort.
  test("stellt Turny im Planmodus die Reihenfolge um, steht sie so im Plan der Themenseite", async () => {
    const umgestellt = {
      datei: "planmodus-aendern.sse",
      ersetzen: {
        von: String.raw`{\"schritt\":1,\"name\":\"Den Kreislauf verstehen\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}`,
        durch: String.raw`{\"schritt\":2,\"name\":\"Wie ACE-Hemmer wirken\",\"lernziele\":[\"L2\"],\"voraussetzungen\":[]},{\"schritt\":1,\"name\":\"Den Kreislauf verstehen\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}`,
      },
    };
    u = await umgebungErstellen(["plan-zwei-schritte.sse", umgestellt]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const s = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const [l1, l2] = (s.plan ?? []).flatMap((p) => p.lernziele.map((l) => l.id));

    await planmodus(u, cookie, id, true);
    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Zuerst die ACE-Hemmer.", sicherheit: null } }));

    expect(JSON.stringify(u.api.anfragen[1])).toContain("Reihenfolge im Plan des Themas: L1, L2");
    const themaId = s.themaId ?? "";
    const plan = (await (await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie })).json()) as unknown;
    expect(plan).toMatchObject({ schritte: { [l1 ?? ""]: 2, [l2 ?? ""]: 1 }, wieVorschlag: true });
  });
});

// Ticket 121, 03-lernablauf.md, Tabelle "Weiterleitung": Ein Wunsch zum Plan im Hauptchat öffnet den Planmodus mit dem
// Wunsch. Turny antwortet im Planmodus, die offene Frage wird nicht bewertet und bleibt.
describe("Wunsch zum Plan im Hauptchat", () => {
  test("schaltet den Planmodus an, und Turny bespricht den Wunsch darin", async () => {
    const wunsch = "Lass die ACE-Hemmer heute weg.";
    u = await umgebungErstellen(["plan-zwei-schritte.sse", "planmodus-aendern.sse"], undefined, {
      entscheider: { weiterleitung: "plan", eigenerVersuch: false, diagrammArt: null, lernhandlung: "kein_lernanliegen", art: "organisatorisches", konfidenz: null },
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: wunsch, sicherheit: null } });
    const ereignisse = await alleEreignisse(antwort);

    expect(ereignisse[0]).toEqual({ art: "planmodus" });
    expect(ereignisse.at(-1)?.art).toBe("fertig");
    const s = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    expect(s.planmodus).toBe(true);
    expect(JSON.stringify(u.api.anfragen[1])).toContain("Vorgabe: Planmodus.");
    expect(await planLesen(u, cookie, id)).toEqual([
      { nr: 1, name: "Den Kreislauf verstehen", status: "laeuft" },
      { nr: 2, name: "Wie ACE-Hemmer wirken", status: "ausgelassen" },
    ]);
    const g = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(g.nachrichten.filter((n) => n.rolle === "person").map((n) => n.text)).toEqual([wunsch]);
    // Ticket 222: Wunsch und Turnys Antwort gehören ins Nebenfenster.
    expect(g.nachrichten.slice(-2).map((n) => [n.rolle, n.neben])).toEqual([["person", "plan"], ["turny", "plan"]]);
    expect(g.bewertungen).toEqual([]);

    expect((await planmodus(u, cookie, id, false)).planmodus).toBe(false);
    const danach = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(danach.offen?.art).toBe("einschaetzung");
  });
});
