import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { anstehendesLernziel, denkstufeNachReglern, lernzieleImSchritt, steuern, type GestellteFrage, type Steuerlage } from "../src/server/steuerung";
import { versucheLesen } from "../src/server/versuch";
import { gespraechSchema, lernzielListeSchema, sessionSchema, startregler, type Regler, type SchrittEingabe } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Steuerung der Fragen, Ticket 18. Siehe 03-lernablauf.md, "Steuerung der Fragen", und 01-architektur.md, "Was der Code
// dem Modell mitgibt", Zeile 4 "Zustand der Session". Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Die Lernzielfrage aus schritt-frage.sse, mit anderen Eigenschaften. Die Datei trägt Big Picture. */
function frageMit(eigenschaften: string[]): Aufnahme {
  return {
    datei: "schritt-frage.sse",
    ersetzen: { von: '\\"eigenschaften\\":[\\"big_picture\\"]', durch: `\\"eigenschaften\\":${JSON.stringify(eigenschaften).replaceAll('"', '\\"')}` },
  };
}

/** Der Plan aus plan-ohne-grundlage.sse: ein einziger Schritt, hier mit L1. */
const PLAN_EIN_SCHRITT: Aufnahme = { datei: "plan-ohne-grundlage.sse", ersetzen: { von: '[\\"L2\\"]', durch: '[\\"L1\\"]' } };

/** Wie `frageMit`, die Frage gilt aber dem Lernziel `lernziel` (Ticket 92: Das Lernziel bestimmt der Code). */
function frageZu(lernziel: string, eigenschaften: string[]): Aufnahme {
  return {
    datei: "schritt-frage.sse",
    ersetzen: {
      von: '\\"lernziel\\":\\"L1\\",\\"eigenschaften\\":[\\"big_picture\\"]',
      durch: `\\"lernziel\\":\\"${lernziel}\\",\\"eigenschaften\\":${JSON.stringify(eigenschaften).replaceAll('"', '\\"')}`,
    },
  };
}

/** Der Plan aus plan-ohne-grundlage.sse: ein einziger Schritt mit L1 und L2. */
const PLAN_EIN_SCHRITT_ZWEI_ZIELE: Aufnahme = {
  datei: "plan-ohne-grundlage.sse",
  ersetzen: { von: '[\\"L2\\"]', durch: '[\\"L1\\",\\"L2\\"]' },
};

/** Der Plan aus plan.sse mit L1 und L2 im ersten Schritt. Die Grundlage G1 bleibt im zweiten, der dritte Schritt fällt weg.
 * Ticket 299: G1 ohne Pfeil zu L2, sonst stünde sie im Pfad des Themas vor L2. */
const PLAN_ZWEI_ZIELE_ZUERST: Aufnahme = {
  datei: "plan.sse",
  ersetzen: {
    von: '\\"fuer\\":[\\"L2\\"]}],\\"schritte\\":[{\\"name\\":\\"Der Kreislauf\\",\\"lernziele\\":[\\"L1\\"],\\"voraussetzungen\\":[]},{\\"name\\":\\"Vorlast und Nachlast\\",\\"lernziele\\":[\\"G1\\"],\\"voraussetzungen\\":[1]},{\\"name\\":\\"Wie ACE-Hemmer wirken\\",\\"lernziele\\":[\\"L2\\"],\\"voraussetzungen\\":[1,2]}',
    durch: '\\"fuer\\":[]}],\\"schritte\\":[{\\"name\\":\\"Der Kreislauf\\",\\"lernziele\\":[\\"L1\\",\\"L2\\"],\\"voraussetzungen\\":[]},{\\"name\\":\\"Vorlast und Nachlast\\",\\"lernziele\\":[\\"G1\\"],\\"voraussetzungen\\":[1]}',
  },
};

/**
 * Lena startet eine Session mit zwei Dokumenten. `lernziele`: die Lernziele des Themas, alle gewählt, ohne Grundlagen.
 * Turny plant mit der ersten Aufnahme.
 */
async function session(umgebung: Umgebung, cookie: string, lernziele: { wortlaut: string; denkstufe: string }[]) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) {
    const antwort = await hochladen(umgebung, cookie, themaId, datei);
    dokumentIds.push(((await antwort.json()) as { id: string }).id);
  }
  const angelegt = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: { lernziele: lernziele.map((l) => ({ ...l, erkennbarAn: "", grundlagen: [] })) },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds, lernzielIds: angelegt.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return id;
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Weiss nicht, Vermutung, Wiedergabe: danach stellt Turny eine Lernzielfrage. */
async function bisZurFrage(umgebung: Umgebung, cookie: string, id: string) {
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
}

/** Nach der ersten Lernzielfrage: richtige Antwort, Vermutung, Wiedergabe, danach die zweite Lernzielfrage. */
async function bisZurZweitenFrage(umgebung: Umgebung, cookie: string, id: string) {
  await antworten(umgebung, cookie, id, { text: "Die Nachlast sinkt, das Herz pumpt mit weniger Kraft.", sicherheit: 90 });
  await antworten(umgebung, cookie, id, { text: "Sie fördern die Ausscheidung?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
}

/** Die Anfrage an die API als Text, um darin zu suchen. */
function anfrage(umgebung: Umgebung, nr: number): string {
  return JSON.stringify(umgebung.api.anfragen[nr]);
}

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

describe("Untergrenzen pro Session", () => {
  test("S1 Nr. 5: die erste Lernzielfrage der Session muss nach dem Zusammenhang fragen, sonst fordert der Code neu an", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      frageMit([]),
      frageMit(["big_picture"]),
    ]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [
      { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" },
      { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand" },
    ]);

    await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 3)).toContain("Untergrenze: Diese Lernzielfrage ist die erste Inhaltsfrage der Session.");
    expect(anfrage(u, 4)).toContain("Die Vorgabe verlangte eine Frage mit der Eigenschaft big_picture.");
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ eigenschaften: ["big_picture"], anlaeufe: 2, maengel: [] });
  });

  test("die offene Lernzielfrage zeigt ihre Eigenschaften, wie im Mockup über der Frage", async () => {
    u = await umgebungErstellen([PLAN_EIN_SCHRITT, "schritt-vermutung.sse", "schritt-erklaerung.sse", frageMit(["big_picture", "transfer"])]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" }]);

    await bisZurFrage(u, cookie, id);

    const antwort = await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie });
    expect(gespraechSchema.parse(await antwort.json()).offen).toEqual({
      art: "lernzielfrage",
      text: "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?",
      eigenschaften: ["big_picture", "transfer"],
    });
  });

  test("der Code zählt die Lernzielfragen nach Denkstufe und Eigenschaft und nennt, was offen ist", async () => {
    u = await umgebungErstellen([
      PLAN_ZWEI_ZIELE_ZUERST,
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "schritt-erklaerung.sse",
      frageZu("L2", ["integrativ"]),
    ]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [
      { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" },
      { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand" },
    ]);

    await bisZurFrage(u, cookie, id);
    await bisZurZweitenFrage(u, cookie, id);

    // Vor der ersten Frage: nichts gezählt, die Lernziele des Schritts und beide Untergrenzen offen.
    expect(anfrage(u, 3)).toContain("Bisher 0 Lernzielfragen.");
    expect(anfrage(u, 3)).toContain("Offen: L1 (remember), L2 (understand), eine integrative Frage, eine Transferfrage.");
    expect(anfrage(u, 3)).toContain("Stelle die Frage auf der Denkstufe remember des Lernziels.");
    // Vor der zweiten: Die erste Frage zählt auf der Denkstufe ihres Lernziels, L1 ist abgeschlossen, L2 steht an.
    expect(anfrage(u, 7)).toContain("Bisher 1 Lernzielfrage: 1 remember. Eigenschaften: 1 big_picture, 0 integrativ, 0 transfer.");
    expect(anfrage(u, 7)).toContain("Offen: L2 (understand), eine integrative Frage, eine Transferfrage.");
    expect(anfrage(u, 7)).toContain("Vorgabe: Stelle eine Lernzielfrage zu L2: erklären, wie ACE-Hemmer wirken.");
    expect(anfrage(u, 7)).toContain("Stelle die Frage auf der Denkstufe understand des Lernziels.");
    // Der Plan hat noch Schritte nach diesem, den Zeitpunkt wählt Turny.
    expect(anfrage(u, 7)).not.toContain("Untergrenze:");
    const [, erste, , zweite] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(erste).toMatchObject({ lernziel: "L1", denkstufe: "remember" });
    expect(zweite).toMatchObject({ lernziel: "L2", denkstufe: "understand", eigenschaften: ["integrativ"], anlaeufe: 1 });
  });
  test("im letzten Schritt des Plans verlangt der Code eine integrative oder Transferfrage, solange beide fehlen", async () => {
    u = await umgebungErstellen([
      PLAN_EIN_SCHRITT_ZWEI_ZIELE,
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "schritt-erklaerung.sse",
      frageZu("L2", ["big_picture"]),
      frageZu("L2", ["integrativ", "transfer"]),
    ]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [
      { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" },
      { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand" },
    ]);

    await bisZurFrage(u, cookie, id);
    await bisZurZweitenFrage(u, cookie, id);

    expect(anfrage(u, 3)).toContain("Sie fragt, wie die Teile der Lernzielgruppe zusammenhängen oder sich unterscheiden");
    expect(anfrage(u, 7)).toContain(
      "Untergrenze: Diese Lernzielfrage trägt die Eigenschaft integrativ oder transfer, denn die Lernzielgruppe ist die letzte des Plans.",
    );
    expect(anfrage(u, 8)).toContain("Die Vorgabe verlangte eine Frage mit der Eigenschaft integrativ oder transfer.");
    const [, , , zweite] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(zweite).toMatchObject({ eigenschaften: ["integrativ", "transfer"], anlaeufe: 2, maengel: [] });
  });
});


describe("Steuerung aus dem Zählstand", () => {
  const START = startregler("verstehen");
  const lage = (fragen: GestellteFrage[], regler: Regler = START): Steuerlage => ({
    fragen,
    schrittLernziele: [{ kurznummer: "L1", denkstufe: "remember" }],
    anstehend: { kurznummer: "L1", denkstufe: "remember" },
    schritte: 1,
    letzterSchritt: true,
    regler,
  });
  const ERSTE: GestellteFrage = { lernziel: "L1", denkstufe: "remember", eigenschaften: ["big_picture"] };

  test("eine Frage mit mehreren Eigenschaften zählt für jede", () => {
    const s = steuern(lage([ERSTE, { lernziel: "L1", denkstufe: "understand", eigenschaften: ["integrativ", "transfer"] }]));

    expect(s.zeilen).toContain("Offen: keine Untergrenze.");
    expect(s.verlangt).toEqual([]);
  });

  test("steht der Regler Transfer auf aus, gilt die Untergrenze trotzdem", () => {
    const s = steuern(lage([ERSTE, { lernziel: "L1", denkstufe: "remember", eigenschaften: ["integrativ"] }], { ...START, transfer: "aus" }));

    expect(s.verlangt).toEqual(["transfer"]);
    expect(s.zeilen).toContain("Offen: eine Transferfrage.");
  });

  test("die Regler wählen die Denkstufe, wenn jedes Lernziel des Schritts seine Frage hatte, eine Stufe auf aus nie", () => {
    const regler: Regler = { ...START, remember: "aus", understand: "aus", apply: "wenig", analyse: "maximal", evaluate: "aus", create: "aus" };
    const zwei = [ERSTE, { lernziel: "L1", denkstufe: "analyse" as const, eigenschaften: [] }];

    // Anteile: apply 1/5, analyse 4/5. Bei 2 Fragen liegt analyse vorn, bei 3 schon 1 analyse gestellt.
    expect(denkstufeNachReglern(regler, [ERSTE])).toBe("analyse");
    expect(denkstufeNachReglern(regler, zwei)).toBe("analyse");
    expect(denkstufeNachReglern(regler, [...zwei, { lernziel: "L1", denkstufe: "analyse", eigenschaften: [] }, { lernziel: "L1", denkstufe: "analyse", eigenschaften: [] }])).toBe("apply");
    expect(denkstufeNachReglern({ ...regler, apply: "aus", analyse: "aus" }, [ERSTE])).toBeNull();
  });

  test("Ticket 92: hatte das anstehende Lernziel schon eine Frage auf seiner Denkstufe, wählen die Regler die Denkstufe", () => {
    expect(steuern(lage([])).zeilen).toContain("Stelle die Frage auf der Denkstufe remember des Lernziels.");
    expect(steuern(lage([ERSTE])).zeilen).toContain(
      "L1 hatte schon eine Frage auf seiner Denkstufe. Stelle die Frage auf der Denkstufe understand, sie liegt nach den Reglern am weitesten unter ihrem Anteil.",
    );
  });

  test("der Zustand nennt die Regler mit ihrer Stufe", () => {
    expect(steuern(lage([ERSTE])).zeilen).toContain(
      "Regler: remember maximal, understand maximal, apply Standard, analyse Standard, evaluate Standard, create Standard, integrativ Standard, transfer Standard.",
    );
  });
});

// Ticket 23: Der Regler "Freie Antwort" gewichtet Free Recall gegen Multiple Choice (03-lernablauf.md, "Regler").
describe("Format nach dem Regler Freie Antwort", () => {
  const mit = (freieAntwort: Regler["freieAntwort"]): Steuerlage => ({
    fragen: [],
    schrittLernziele: [{ kurznummer: "L1", denkstufe: "remember" }],
    anstehend: { kurznummer: "L1", denkstufe: "remember" },
    schritte: 1,
    letzterSchritt: false,
    regler: { ...startregler("verstehen"), freieAntwort },
  });

  test("der Zustand nennt die Stufe von Freie Antwort in einer eigenen Zeile", () => {
    expect(steuern(mit("maximal")).zeilen).toContain("Freie Antwort: maximal.");
    expect(steuern(mit("aus")).zeilen).toContain("Freie Antwort: aus.");
  });
});

describe("Anpassen während der Session", () => {
  const NEU = { fokus: "anwenden", tiefe: "detail", abfrageAbstand: "denkschritt", regler: { ...startregler("anwenden"), transfer: "maximal" } };

  test("Fokus, Tiefe, Abfrage-Abstand und Regler gelten ab dem nächsten Turn", async () => {
    u = await umgebungErstellen([PLAN_EIN_SCHRITT, "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" }]);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });

    const antwort = await u.anfrage(`/api/sessions/${id}/einstellungen`, { cookie, methode: "PATCH", body: NEU });

    expect(antwort.status).toBe(200);
    expect(sessionSchema.parse(await antwort.json())).toMatchObject(NEU);
    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json())).toMatchObject(NEU);
    expect(anfrage(u, 2)).toContain("Fokus: Verstehen. Tiefe: Standard.");
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
    expect(anfrage(u, 3)).toContain("Fokus: Anwenden. Tiefe: Detail.");
    expect(anfrage(u, 3)).toContain("apply maximal, analyse maximal, evaluate maximal, create maximal, integrativ Standard, transfer maximal.");
  });

  test("die Materialtreue gilt ab dem nächsten Turn", async () => {
    u = await umgebungErstellen([PLAN_EIN_SCHRITT, "schritt-vermutung.sse", "schritt-erklaerung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" }]);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    expect(anfrage(u, 1)).toContain("- Materialtreue: strikt");

    const antwort = await u.anfrage(`/api/sessions/${id}/einstellungen`, { cookie, methode: "PATCH", body: { ...NEU, materialtreue: "normal" } });

    expect(antwort.status).toBe(200);
    expect(sessionSchema.parse(await antwort.json()).materialtreue).toBe("normal");
    await antworten(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
    expect(anfrage(u, 2)).toContain("- Materialtreue: normal");
  });

  test("ohne Material bleibt die Materialtreue flexibel", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const gestartet = await u.anfrage("/api/sessions", {
      cookie,
      body: { themaId: null, dokumentIds: [], lernzielIds: [], schwerpunkt: "Herzinsuffizienz" },
    });
    const { id } = sessionSchema.parse(await gestartet.json());

    const strikt = await u.anfrage(`/api/sessions/${id}/einstellungen`, { cookie, methode: "PATCH", body: { ...NEU, materialtreue: "strikt" } });
    const flexibel = await u.anfrage(`/api/sessions/${id}/einstellungen`, { cookie, methode: "PATCH", body: { ...NEU, materialtreue: "flexibel" } });

    expect(strikt.status).toBe(400);
    expect(flexibel.status).toBe(200);
    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json()).materialtreue).toBe("flexibel");
  });

  test("ungültige Werte und die Session einer anderen Person ändern nichts", async () => {
    u = await umgebungErstellen([PLAN_EIN_SCHRITT]);
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const id = await session(u, lena, [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" }]);

    const falsch = await u.anfrage(`/api/sessions/${id}/einstellungen`, { cookie: lena, methode: "PATCH", body: { ...NEU, tiefe: "sehr tief" } });
    const fremd = await u.anfrage(`/api/sessions/${id}/einstellungen`, { cookie: max, methode: "PATCH", body: NEU });

    expect(falsch.status).toBe(400);
    expect(fremd.status).toBe(404);
    const gelesen = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie: lena })).json());
    expect(gelesen).toMatchObject({ fokus: "verstehen", tiefe: "standard", abfrageAbstand: "schritt", regler: startregler("verstehen") });
  });
});

describe("Lernziele je Vorgabe, Ticket 93", () => {
  /** Die Zeilen unter "Lernziele:" in <sitzung> der Anfrage `nr`. */
  function lernzieleInSitzung(umgebung: Umgebung, nr: number): string[] {
    const sitzung = /<sitzung>\\n([^]*?)\\n<\/sitzung>/.exec(anfrage(umgebung, nr))?.[1]?.split("\\n") ?? [];
    const start = sitzung.indexOf("Lernziele:");
    if (start < 0) return [];
    const ende = sitzung.findIndex((z, i) => i > start && !/^L\d+ /.test(z));
    return sitzung.slice(start + 1, ende < 0 ? undefined : ende);
  }

  test("im Schritt sieht Turny das anstehende und die abgeschlossenen Lernziele, das nächste erst nach dem Abschluss", async () => {
    u = await umgebungErstellen([
      PLAN_ZWEI_ZIELE_ZUERST,
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "schritt-erklaerung.sse",
      frageZu("L2", ["integrativ"]),
    ]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [
      { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" },
      { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand" },
    ]);

    await bisZurFrage(u, cookie, id);
    await bisZurZweitenFrage(u, cookie, id);

    const l1 = "L1 (remember, Priorität normal): den Kreislauf beschreiben";
    const l2 = "L2 (understand, Priorität normal): erklären, wie ACE-Hemmer wirken";
    // Vermutung, Erklärung und erste Lernzielfrage: nur L1, es steht an.
    expect([1, 2, 3].map((nr) => lernzieleInSitzung(u as Umgebung, nr))).toEqual([[l1], [l1], [l1]]);
    expect(anfrage(u, 3)).not.toContain("erklären, wie ACE-Hemmer wirken");
    // Nach der richtigen Antwort ist L1 abgeschlossen, L2 steht an, schon in der Vermutung danach.
    expect(lernzieleInSitzung(u, 5)).toEqual([l1, l2]);
    expect(lernzieleInSitzung(u, 7)).toEqual([l1, l2]);
  });

  test("abgeschlossene Lernziele früherer Schritte bleiben sichtbar, offene früherer und spätere fehlen", () => {
    const plan = ["L1", "L2", "L3", "L4", "L5"].map((kurznummer) => ({ kurznummer }));
    const schritt = [{ kurznummer: "L3" }, { kurznummer: "L4" }];
    const versuche = [
      { art: "lernzielfrage", lernziel: "L1", abgeschlossen: true },
      { art: "lernzielfrage", lernziel: "L2", abgeschlossen: false },
      { art: "vermutung", lernziel: "L3", abgeschlossen: true },
      { art: "lernzielfrage", lernziel: "L5", abgeschlossen: false },
    ];

    expect(lernzieleImSchritt(plan, schritt, versuche).map((l) => l.kurznummer)).toEqual(["L1", "L3"]);
  });

  test("sind alle Lernziele des Schritts abgeschlossen, stehen nur die abgeschlossenen da", () => {
    const plan = ["L1", "L2", "L3"].map((kurznummer) => ({ kurznummer }));
    const versuche = ["L1", "L2"].map((lernziel) => ({ art: "lernzielfrage", lernziel, abgeschlossen: true }));

    expect(lernzieleImSchritt(plan, [{ kurznummer: "L2" }], versuche).map((l) => l.kurznummer)).toEqual(["L1", "L2"]);
  });

  // Ticket 32, 03-lernablauf.md "Ablauf einer Session" Schritt 1: Erreicht ein Lernziel in der Session "ohne Hilfe
  // später", ist es für diese Session erledigt, auch ohne Lernzielfrage, etwa nach "Kann ich schon".
  test("ein Lernziel, das in der Session ohne Hilfe später erreicht, ist erledigt, das nächste steht an", () => {
    const schritt = ["L1", "L2"].map((kurznummer) => ({ kurznummer }));
    const versuche = [
      { art: "probe", lernziel: "L1", abgeschlossen: false, stand: "unaided" as const },
      { art: "probe", lernziel: "L2", abgeschlossen: false, stand: "hinted" as const },
    ];

    expect(anstehendesLernziel(schritt, versuche)?.kurznummer).toBe("L2");
    expect(lernzieleImSchritt(schritt, schritt, versuche).map((l) => l.kurznummer)).toEqual(["L1", "L2"]);
  });
});

// Ticket 130: Schreibt Turny unter "fundstelle" eine Marke mit Zitat, gilt sie wie die Marke ohne Zitat.
describe("Bewertungspunkt mit Zitat in der Fundstelle", () => {
  test("die Frageprüfung nimmt die Marke mit Zitat an, die Frage erreicht die Person ohne neuen Anlauf", async () => {
    const mitZitat: Aufnahme = {
      datei: "schritt-frage.sse",
      ersetzen: { von: "[D1 S. 1]", durch: String.raw`[D1 S. 1 \\\"senken die Nachlast\\\"]` },
    };
    u = await umgebungErstellen([PLAN_EIN_SCHRITT, "schritt-vermutung.sse", "schritt-erklaerung.sse", mitZitat]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" }]);

    await bisZurFrage(u, cookie, id);

    expect(u.api.anfragen).toHaveLength(4);
    const gespraech = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(gespraech.offen?.art).toBe("lernzielfrage");
    expect(gespraech.offen?.text).toContain("Was ändert sich für sein Herz");
  });
});
