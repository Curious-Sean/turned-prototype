import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import type { Einordnung } from "../src/server/entscheider";
import { gespraechSchema, lernzielListeSchema, sessionSchema, themenplanSchema, type Session } from "../src/shared/schemas";
import { ANTWORT_MIT_BEGRUENDUNG, alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Planmodus, Ticket 83. Siehe 03-lernablauf.md, "Ablauf einer Session": Turny darf den Plan nur im Planmodus
// und auf einen erkannten Wunsch hin ändern (Ticket 554), das setzt der Code durch. Die Messages-API ist durch Aufnahmen ersetzt.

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

// Ticket 554, 03-lernablauf.md, Tabelle "Weiterleitung": Ein Wunsch zum Plan im Hauptchat ändert den Plan ohne
// Rückfrage. Der Planmodus bleibt aus, die offene Frage wird nicht bewertet und bleibt.
describe("Wunsch zum Plan im Hauptchat", () => {
  const WUNSCH = "Lass die ACE-Hemmer heute weg.";
  const GEAENDERT = [
    { nr: 1, name: "Den Kreislauf verstehen", status: "laeuft" },
    { nr: 2, name: "Wie ACE-Hemmer wirken", status: "ausgelassen" },
  ];
  const einordnung = (text: string): Einordnung =>
    text === WUNSCH
      ? { weiterleitung: "plan", eigenerVersuch: false, diagrammArt: null, lernhandlung: "kein_lernanliegen", art: "organisatorisches", konfidenz: null }
      : ANTWORT_MIT_BEGRUENDUNG;
  const mitWunsch = async (...danach: (string | Aufnahme)[]) => {
    const umgebung = await umgebungErstellen(["plan-zwei-schritte.sse", ...danach], undefined, {
      entscheider: () => ({ einordnen: (e) => Promise.resolve(einordnung(e.text)) }),
    });
    u = umgebung;
    const cookie = await personAnmelden(umgebung, "lena");
    return { umgebung, cookie, id: await sessionMitPlan(umgebung, cookie) };
  };
  const eingeben = async (umgebung: Umgebung, cookie: string, id: string, text: string) =>
    alleEreignisse(await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text, sicherheit: null } }));
  const gespraech = async (umgebung: Umgebung, cookie: string, id: string) =>
    gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());

  test("ändert den Plan sofort, ohne Planmodus, und Rückgängig stellt den vorherigen Plan her", async () => {
    const { umgebung, cookie, id } = await mitWunsch("planmodus-aendern.sse");
    const s = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const themenplan = async () => (await (await umgebung.anfrage(`/api/themen/${s.themaId ?? ""}/lernzielplan`, { cookie })).json()) as unknown;
    const themenplanVorher = await themenplan();

    const ereignisse = await eingeben(umgebung, cookie, id, WUNSCH);

    expect(ereignisse[0]).toEqual({ art: "planwunsch" });
    expect(ereignisse.at(-1)?.art).toBe("fertig");
    expect(JSON.stringify(umgebung.api.anfragen[1])).toContain("Vorgabe: Planwunsch.");
    expect(await planLesen(umgebung, cookie, id)).toEqual(GEAENDERT);
    const g = await gespraech(umgebung, cookie, id);
    expect(g.nachrichten.slice(-2).map((n) => [n.rolle, n.neben, n.planGeaendert])).toEqual([
      ["person", "plan", undefined],
      ["turny", "plan", "rueckgaengig_moeglich"],
    ]);
    expect(g.offen?.art).toBe("einschaetzung");
    expect(g.bewertungen).toEqual([]);

    const nachrichtId = g.nachrichten.at(-1)?.id ?? "";
    const zurueck = await umgebung.anfrage(`/api/sessions/${id}/planaenderungen/${nachrichtId}/rueckgaengig`, { cookie, methode: "POST" });
    expect(zurueck.status).toBe(200);
    expect(sessionSchema.parse(await zurueck.json()).planmodus).toBe(false);
    expect(await planLesen(umgebung, cookie, id)).toEqual(PLAN_VORHER);
    expect(await themenplan()).toEqual(themenplanVorher);
    expect((await gespraech(umgebung, cookie, id)).nachrichten.at(-1)?.planGeaendert).toBe("zurueckgenommen");
  });

  test("Rückgängig nimmt eine neue Lernzielgruppe mit neuer Grundlage zurück, aber nicht über eine spätere Änderung hinweg", async () => {
    const mitGrundlage: Aufnahme = {
      datei: "planmodus-aendern.sse",
      ersetzen: {
        von: String.raw`{\"neueGrundlagen\":[],\"schritte\":[{\"schritt\":1,\"name\":\"Den Kreislauf verstehen\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}]}`,
        durch: String.raw`{\"neueGrundlagen\":[{\"kurz\":\"G1\",\"wortlaut\":\"das Herz beschreiben\",\"denkstufe\":\"remember\",\"erkennbarAn\":\"nennt die Kammern\",\"fuer\":[\"L1\"]}],\"schritte\":[{\"name\":\"Das Herz\",\"lernziele\":[\"G1\"],\"voraussetzungen\":[]},{\"schritt\":1,\"name\":\"Der Kreislauf\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[1]},{\"schritt\":2,\"name\":\"Wie ACE-Hemmer wirken\",\"lernziele\":[\"L2\"],\"voraussetzungen\":[]}]}`,
      },
    };
    const zweite: Aufnahme = {
      datei: "planmodus-aendern.sse",
      ersetzen: {
        von: String.raw`{\"schritt\":1,\"name\":\"Den Kreislauf verstehen\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}`,
        durch: String.raw`{\"schritt\":2,\"name\":\"Der Kreislauf\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}`,
      },
    };
    const { umgebung, cookie, id } = await mitWunsch(mitGrundlage, zweite);
    await eingeben(umgebung, cookie, id, WUNSCH);
    expect((await planLesen(umgebung, cookie, id)).map((p) => p.name)).toEqual(["Das Herz", "Der Kreislauf", "Wie ACE-Hemmer wirken"]);
    // Ticket 738: Jeder Schritt trägt die Lernzielgruppe seiner Lernziele, auch der neue.
    const nachher = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const themenplan = themenplanSchema.parse(await (await umgebung.anfrage(`/api/themen/${nachher.themaId ?? ""}/lernzielplan`, { cookie })).json());
    expect(nachher.plan?.map((p) => p.gruppe)).toEqual(
      nachher.plan?.map((p) => themenplan.gruppen.find((g) => g.lernziele.includes(p.lernziele[0]?.id ?? ""))?.id),
    );
    expect(nachher.plan?.[0]?.gruppe).toEqual(expect.any(String));
    await eingeben(umgebung, cookie, id, WUNSCH);

    const [erste, letzte] = (await gespraech(umgebung, cookie, id)).nachrichten.filter((n) => n.planGeaendert);
    expect([erste?.planGeaendert, letzte?.planGeaendert]).toEqual(["fest", "rueckgaengig_moeglich"]);
    const zuruecknehmen = async (nachrichtId: string) =>
      (await umgebung.anfrage(`/api/sessions/${id}/planaenderungen/${nachrichtId}/rueckgaengig`, { cookie, methode: "POST" })).status;
    expect(await zuruecknehmen(erste?.id ?? "")).toBe(409);
    expect(await zuruecknehmen(letzte?.id ?? "")).toBe(200);
    expect(await zuruecknehmen(erste?.id ?? "")).toBe(200);

    expect(await planLesen(umgebung, cookie, id)).toEqual(PLAN_VORHER);
    const s = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const ziele = lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${s.themaId ?? ""}/lernziele`, { cookie })).json());
    expect(ziele.map((l) => l.wortlaut)).toEqual(["den Kreislauf beschreiben", "erklären, wie ACE-Hemmer wirken"]);
  });

  test("beim Lernen liest Turny weder den Wunsch noch seine Antwort darauf, beim nächsten Wunsch schon", async () => {
    const { umgebung, cookie, id } = await mitWunsch("planmodus-aendern.sse", "schritt-vermutung.sse", "planmodus-aendern.sse");
    await eingeben(umgebung, cookie, id, WUNSCH);
    await eingeben(umgebung, cookie, id, "Weiss nicht");
    await eingeben(umgebung, cookie, id, WUNSCH);

    const antwort = "bleiben beim Kreislauf";
    const [, , lernen, wunsch] = umgebung.api.anfragen.map((a) => JSON.stringify(a));
    expect(lernen).toContain("Weiss nicht");
    expect(lernen).not.toContain(WUNSCH);
    expect(lernen).not.toContain(antwort);
    expect(wunsch).toContain(antwort);
  });

  // Ticket 557: Jedes Ja des Entscheiders gilt, zuerst die Antwort, dann der Plan, dann die Motivation.
  test("eine Antwort mit Wunsch dahinter bleibt Antwort im Lerngespräch, danach ändert Turny den Plan und die Grobfrage folgt", async () => {
    const BEIDES = "Grob. Lass die ACE-Hemmer weg, ich hab keine Lust mehr.";
    const umgebung = await umgebungErstellen(["plan-zwei-schritte.sse", "schritt-vermutung.sse", "planmodus-aendern.sse"], undefined, {
      entscheider: () => ({ einordnen: () => Promise.resolve({ ...ANTWORT_MIT_BEGRUENDUNG, dazu: ["plan", "abweichung"] }) }),
    });
    u = umgebung;
    const cookie = await personAnmelden(umgebung, "lena");
    const id = await sessionMitPlan(umgebung, cookie);

    const arten = (await eingeben(umgebung, cookie, id, BEIDES)).map((e) => e.art).filter((a) => a !== "stueck" && a !== "arbeitsschritt");

    expect(arten).toEqual(["fertig", "planwunsch_danach", "fertig", "grobfrage"]);
    expect(await planLesen(umgebung, cookie, id)).toEqual(GEAENDERT);
    const g = await gespraech(umgebung, cookie, id);
    expect(g.nachrichten.map((n) => [n.rolle, n.neben]).slice(-5)).toEqual([
      ["person", undefined],
      ["turny", undefined],
      ["person", "plan"],
      ["turny", "plan"],
      ["person", "abweichung"],
    ]);
    expect(g.offen?.art).toBe("vermutung");
    const nachrichtId = g.nachrichten.at(-1)?.id ?? "";
    expect(g.grobfragen).toMatchObject([{ nachrichtId, gewaehlt: null }]);

    // Das Kreuz verwirft nur die Grobfrage, die Antwort ist schon bewertet.
    const anfragen = umgebung.api.anfragen.length;
    await alleEreignisse(await umgebung.anfrage(`/api/sessions/${id}/grobfragen/${nachrichtId}/verwerfen`, { cookie, methode: "POST" }));
    expect(umgebung.api.anfragen).toHaveLength(anfragen);
    expect(await gespraech(umgebung, cookie, id)).toMatchObject({ grobfragen: [], offen: { art: "vermutung" } });
  });
});
