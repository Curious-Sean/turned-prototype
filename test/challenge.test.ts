import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { challengeSchema, einladungSchema, lernzielListeSchema, themenUebersichtSchema, type Challenge } from "../src/shared/schemas";
import { personAnmelden, personMitPasswort, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 39: XP-Challenge, siehe 04-oberflaeche.md, "Challenge". Nur die erstellende Person lädt ein, nur ihre Freunde.
// Teilnehmende sehen einander mit Benutzername und XP im Zeitraum, auch wenn jemand XP für sich ausgeblendet hat.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Beginn des heutigen Tages in Zürich minus `tage` Tage, plus `minute` Minuten, als SQL-Ausdruck. */
function zeitpunkt(tage: number, minute = 1): string {
  return `(date_trunc('day', now() AT TIME ZONE 'Europe/Zurich') - interval '${String(tage)} days' + interval '${String(minute)} minutes') AT TIME ZONE 'Europe/Zurich'`;
}

/** Ein beantworteter Versuch mit `xp` vor `tage` Tagen, mit Frage und Antwort als Inhalt der Person. */
async function versuchAnlegen(benutzername: string, tage: number, xp: number) {
  const person = `(SELECT id FROM person WHERE username = '${benutzername}')`;
  await u.alsVerwaltung(`
    WITH s AS (
      INSERT INTO session (person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
      VALUES (${person}, 'Geheimer Inhalt', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}') RETURNING id, person_id
    ), sch AS (
      INSERT INTO schritt (person_id, session_id, nr, name) SELECT person_id, id, 1, 'Geheimer Inhalt' FROM s RETURNING id, person_id, session_id
    )
    INSERT INTO versuch (person_id, session_id, schritt_id, art, frage, antwort, gestellt_am, beantwortet_am, xp)
    SELECT person_id, session_id, id, 'einschaetzung', 'Geheimer Inhalt', 'Geheimer Inhalt', ${zeitpunkt(tage)}, ${zeitpunkt(tage, 2)}, ${String(xp)} FROM sch`);
}

async function befreunden(a: string, b: string) {
  const e = einladungSchema.parse(await (await u.anfrage("/api/freunde/einladungen", { cookie: a, methode: "POST" })).json());
  expect((await u.anfrage(`/api/einladung/${e.token}`, { cookie: b, methode: "POST" })).status).toBe(204);
}

/** Ein Tag in `tage` Tagen ab heute in Zürich, als JJJJ-MM-TT. */
function inTagen(tage: number): string {
  const heute = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date());
  const d = new Date(`${heute}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

async function anlegen(cookie: string, zielXp = 500, ende = inTagen(7)): Promise<string> {
  const antwort = await u.anfrage("/api/challenges", { cookie, methode: "POST", body: { zielXp, ende } });
  expect(antwort.status).toBe(201);
  return challengeSchema.pick({ id: true }).parse(await antwort.json()).id;
}

async function einladen(cookie: string, id: string, benutzername: string) {
  return u.anfrage(`/api/challenges/${id}/einladen`, { cookie, methode: "POST", body: { benutzername } });
}

async function aktion(cookie: string, id: string, was: "beitreten" | "austreten") {
  return u.anfrage(`/api/challenges/${id}/${was}`, { cookie, methode: "POST" });
}

async function challenges(cookie: string): Promise<Challenge[]> {
  const antwort = await u.anfrage("/api/challenges", { cookie });
  expect(antwort.status).toBe(200);
  return challengeSchema.array().parse(await antwort.json());
}

/** Benutzername und XP jeder sichtbaren Person der einzigen Challenge. */
async function tafel(cookie: string) {
  const [c] = await challenges(cookie);
  return c?.teilnehmende.map((t) => [t.benutzername, t.xp]);
}

describe("XP-Challenge", () => {
  test("vor dem Beitritt nur die Namen, danach XP im Zeitraum gegen das Ziel, ohne Inhalte", async () => {
    const ada = await personAnmelden(u, "ada");
    const ben = await personAnmelden(u, "ben");
    await befreunden(ada, ben);
    await versuchAnlegen("ada", 1, 999);
    const id = await anlegen(ada, 500, inTagen(7));
    await versuchAnlegen("ada", 0, 320);
    await versuchAnlegen("ben", 0, 40);

    expect((await einladen(ada, id, "ben")).status).toBe(204);
    const [vorher] = await challenges(ben);
    expect(vorher).toMatchObject({ zielXp: 500, beginn: inTagen(0), ende: inTagen(7), eigene: false, beigetreten: false });
    expect(vorher?.teilnehmende).toEqual([
      { benutzername: "ada", du: false, xp: null, erreicht: null },
      { benutzername: "ben", du: true, xp: 40, erreicht: null },
    ]);

    expect((await aktion(ben, id, "beitreten")).status).toBe(204);

    const antwort = await u.anfrage("/api/challenges", { cookie: ada });
    const text = await antwort.text();
    expect(text).not.toContain("Geheimer Inhalt");
    const [nachher] = challengeSchema.array().parse(JSON.parse(text));
    expect(nachher).toMatchObject({ eigene: true, beigetreten: true });
    expect(nachher?.teilnehmende).toEqual([
      { benutzername: "ada", du: true, xp: 320, erreicht: null },
      { benutzername: "ben", du: false, xp: 40, erreicht: null },
    ]);
  });

  test("Teilnehmende sehen die XP im Zeitraum auch, wenn die Person XP für sich ausgeblendet hat", async () => {
    const a = await personAnmelden(u, "cleo");
    const b = await personAnmelden(u, "dora");
    await befreunden(a, b);
    const id = await anlegen(a);
    await einladen(a, id, "dora");
    await aktion(b, id, "beitreten");
    await versuchAnlegen("dora", 0, 25);
    await u.anfrage("/api/ich", { cookie: b, methode: "PATCH", body: { xpAnzeigen: false } });

    expect(await tafel(a)).toEqual([
      ["cleo", 0],
      ["dora", 25],
    ]);
  });

  test("nur die erstellende Person lädt ein, und nur ihre Freunde", async () => {
    const a = await personAnmelden(u, "emil");
    const b = await personAnmelden(u, "finn");
    const c = await personAnmelden(u, "gina");
    await befreunden(a, b);
    await befreunden(b, c);
    const id = await anlegen(a);

    expect((await einladen(a, id, "gina")).status).toBe(409);
    expect((await einladen(a, id, "niemand")).status).toBe(409);
    await einladen(a, id, "finn");
    await aktion(b, id, "beitreten");
    expect((await einladen(b, id, "gina")).status).toBe(404);
    expect(await challenges(c)).toEqual([]);
  });

  test("Eingeladene, die nicht beigetreten sind, sieht niemand", async () => {
    const a = await personAnmelden(u, "hugo");
    const b = await personAnmelden(u, "ida");
    const c = await personAnmelden(u, "jana");
    await befreunden(a, b);
    await befreunden(a, c);
    const id = await anlegen(a);
    await einladen(a, id, "ida");
    await einladen(a, id, "jana");
    await aktion(b, id, "beitreten");

    expect((await tafel(a))?.map(([n]) => n)).toEqual(["hugo", "ida"]);
    expect((await tafel(b))?.map(([n]) => n)).toEqual(["hugo", "ida"]);
  });

  test("ein Ende vor heute geht nicht", async () => {
    const a = await personAnmelden(u, "kim");
    const antwort = await u.anfrage("/api/challenges", { cookie: a, methode: "POST", body: { zielXp: 100, ende: inTagen(-1) } });
    expect(antwort.status).toBe(400);
  });
});

describe("Austreten", () => {
  test("tritt die erstellende Person aus, läuft die Challenge ohne neue Einladungen weiter, die letzte Person löscht sie", async () => {
    const a = await personAnmelden(u, "lars");
    const b = await personAnmelden(u, "mona");
    const c = await personAnmelden(u, "nils");
    await befreunden(a, b);
    await befreunden(a, c);
    const id = await anlegen(a);
    await einladen(a, id, "mona");
    await aktion(b, id, "beitreten");

    expect((await aktion(a, id, "austreten")).status).toBe(204);

    expect(await challenges(a)).toEqual([]);
    expect(await tafel(b)).toEqual([["mona", 0]]);
    expect((await einladen(a, id, "nils")).status).toBe(404);

    expect((await aktion(b, id, "austreten")).status).toBe(204);
    expect(await challenges(b)).toEqual([]);
    // Wirft, wenn die Challenge noch in der Datenbank steht.
    await u.alsVerwaltung(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM challenge WHERE id = '${id}') THEN RAISE EXCEPTION 'noch da'; END IF; END $$`);
  });

  test("eine Einladung lässt sich ablehnen", async () => {
    const a = await personAnmelden(u, "olga");
    const b = await personAnmelden(u, "paul");
    await befreunden(a, b);
    const id = await anlegen(a);
    await einladen(a, id, "paul");

    expect((await aktion(b, id, "austreten")).status).toBe(204);
    expect(await challenges(b)).toEqual([]);
    expect((await tafel(a))?.map(([n]) => n)).toEqual(["olga"]);
  });
});

describe("Blockieren in einer gemeinsamen Challenge", () => {
  async function blockieren(cookie: string, benutzername: string) {
    return u.anfrage("/api/blockieren", { cookie, methode: "POST", body: { benutzername } });
  }

  test("zwei Teilnehmende ohne Freundschaft sehen einander danach nicht mehr, die anderen sehen beide", async () => {
    const a = await personAnmelden(u, "quirin");
    const b = await personAnmelden(u, "rosa");
    const c = await personAnmelden(u, "sven");
    await befreunden(a, b);
    await befreunden(a, c);
    const id = await anlegen(a);
    for (const [cookie, name] of [[b, "rosa"], [c, "sven"]] as const) {
      await einladen(a, id, name);
      await aktion(cookie, id, "beitreten");
    }
    await versuchAnlegen("rosa", 0, 10);
    await versuchAnlegen("sven", 0, 20);

    expect((await blockieren(b, "sven")).status).toBe(204);

    expect(await tafel(b)).toEqual([
      ["quirin", 0],
      ["rosa", 10],
    ]);
    expect(await tafel(c)).toEqual([
      ["quirin", 0],
      ["sven", 20],
    ]);
    expect((await tafel(a))?.map(([n]) => n)).toEqual(["quirin", "rosa", "sven"]);
    // Die Challenge macht die beiden nicht zu Freunden.
    expect(await (await u.anfrage("/api/freunde", { cookie: b })).json()).toEqual([{ benutzername: "quirin", streak: 0, xpWoche: 0, xpTage: expect.any(Array) as unknown, zielErreicht: false }]);
  });

  test("blockiert ein Freund die erstellende Person, sehen beide einander nicht, und sie kann ihn nicht neu einladen", async () => {
    const a = await personAnmelden(u, "tara");
    const b = await personAnmelden(u, "udo");
    await befreunden(a, b);
    const id = await anlegen(a);
    await einladen(a, id, "udo");
    await aktion(b, id, "beitreten");

    expect((await blockieren(b, "tara")).status).toBe(204);

    expect(await tafel(a)).toEqual([["tara", 0]]);
    expect(await tafel(b)).toEqual([["udo", 0]]);
    await aktion(b, id, "austreten");
    expect((await einladen(a, id, "udo")).status).toBe(409);
  });

  test("eine offene Einladung in eine Challenge der blockierenden Person fällt weg", async () => {
    const a = await personAnmelden(u, "vera");
    const b = await personAnmelden(u, "willi");
    await befreunden(a, b);
    const id = await anlegen(a);
    await einladen(a, id, "willi");

    expect((await blockieren(a, "willi")).status).toBe(204);

    expect(await challenges(b)).toEqual([]);
    expect((await aktion(b, id, "beitreten")).status).toBe(404);
  });
});

describe("Konto löschen", () => {
  test("löscht Freundschaften und Teilnahmen, die Challenge der Person läuft für die anderen weiter", async () => {
    const a = await personMitPasswort(u, "xaver");
    const b = await personMitPasswort(u, "yara");
    await befreunden(a.cookie, b.cookie);
    const id = await anlegen(a.cookie);
    await einladen(a.cookie, id, "yara");
    await aktion(b.cookie, id, "beitreten");

    expect((await u.anfrage("/api/konto", { cookie: a.cookie, methode: "DELETE", body: { passwort: a.passwort } })).status).toBe(204);

    expect(await (await u.anfrage("/api/freunde", { cookie: b.cookie })).json()).toEqual([]);
    expect(await tafel(b.cookie)).toEqual([["yara", 0]]);

    expect((await u.anfrage("/api/konto", { cookie: b.cookie, methode: "DELETE", body: { passwort: b.passwort } })).status).toBe(204);
    // Wirft, wenn noch eine Zeile der Challenge oder einer Freundschaft in der Datenbank steht.
    await u.alsVerwaltung(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM challenge WHERE id = '${id}') OR EXISTS (SELECT 1 FROM challenge_teilnahme WHERE challenge_id = '${id}') THEN
        RAISE EXCEPTION 'Challenge noch da';
      END IF;
    END $$`);
  });
});


// Ticket 169: Lernziel-Challenge mit eigener Liste, siehe 04-oberflaeche.md, "Challenge". Beim Beitritt bekommt jede
// teilnehmende Person ein neues Thema mit einer Kopie der Liste. Fortschritt als "erreicht/gesamt", nur mit Stand
// "ohne Hilfe später".

/** Ein Thema mit den Lernzielen `wortlaute`, gibt ihre IDs in derselben Reihenfolge zurück. */
async function eigeneLernziele(cookie: string, themaName: string, wortlaute: string[]): Promise<string[]> {
  const themaId = await themaAnlegen(u, cookie, themaName);
  const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: { lernziele: wortlaute.map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "" })) },
  });
  expect(antwort.status).toBe(201);
  return lernzielListeSchema.parse(await antwort.json()).map((l) => l.id);
}

async function lernzielChallengeAnlegen(cookie: string, name: string, lernziele: string[], ende = inTagen(7)): Promise<string> {
  const antwort = await u.anfrage("/api/challenges", { cookie, methode: "POST", body: { name, ende, lernziele } });
  expect(antwort.status).toBe(201);
  return challengeSchema.pick({ id: true }).parse(await antwort.json()).id;
}

/** Die Lernziele des Themas `name` der Person, nach Kurznummer. */
async function lernzieleImThema(cookie: string, name: string) {
  const { themen } = themenUebersichtSchema.parse(await (await u.anfrage("/api/themen", { cookie })).json());
  const gefunden = themen.filter((t) => t.name === name);
  expect(gefunden).toHaveLength(1);
  return lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${gefunden[0]?.id ?? ""}/lernziele`, { cookie })).json());
}

/** Benutzername und "erreicht" jeder sichtbaren Person der einzigen Challenge. */
async function fortschritt(cookie: string) {
  const [c] = await challenges(cookie);
  return c?.teilnehmende.map((t) => [t.benutzername, t.erreicht]);
}

describe("Lernziel-Challenge", () => {
  test("Teilnehmende sehen die Liste und den Fortschritt als erreicht/gesamt, jede Person lernt in einem eigenen Thema mit Kopie", async () => {
    const ada = await personAnmelden(u, "lz_ada");
    const ben = await personAnmelden(u, "lz_ben");
    await befreunden(ada, ben);
    const [l1, l2] = await eigeneLernziele(ada, "Drachen", ["Feuer erklären", "Flug erklären", "Geheimes Lernziel"]);
    const id = await lernzielChallengeAnlegen(ada, "Drachenkunde", [l1 ?? "", l2 ?? ""]);
    await einladen(ada, id, "lz_ben");

    const [vorher] = await challenges(ben);
    expect(vorher).toMatchObject({ art: "lernziele", name: "Drachenkunde", zielXp: null, beigetreten: false });
    expect(vorher?.lernziele.map((l) => l.wortlaut)).toEqual(["Feuer erklären", "Flug erklären"]);
    expect(vorher?.teilnehmende).toEqual([
      { benutzername: "lz_ada", du: false, xp: null, erreicht: null },
      { benutzername: "lz_ben", du: true, xp: 0, erreicht: 0 },
    ]);

    expect((await aktion(ben, id, "beitreten")).status).toBe(204);

    const kopie = await lernzieleImThema(ben, "Drachenkunde");
    expect(kopie.map((l) => [l.wortlaut, l.stand])).toEqual([
      ["Feuer erklären", "open"],
      ["Flug erklären", "open"],
    ]);
    // Auch die erstellende Person lernt aus einem eigenen, neuen Thema, getrennt von ihren eigenen Lernzielen.
    expect((await lernzieleImThema(ada, "Drachenkunde")).map((l) => l.wortlaut)).toEqual(["Feuer erklären", "Flug erklären"]);

    const text = await (await u.anfrage("/api/challenges", { cookie: ada })).text();
    expect(text).not.toContain("Geheimes Lernziel");
    expect(text).not.toContain("Drachen\"");
    const [nachher] = challengeSchema.array().parse(JSON.parse(text));
    expect(nachher?.teilnehmende).toEqual([
      { benutzername: "lz_ada", du: true, xp: 0, erreicht: 0 },
      { benutzername: "lz_ben", du: false, xp: null, erreicht: 0 },
    ]);
  });

  test("ein Lernziel zählt erst mit Stand \"ohne Hilfe später\", nicht selbst abgehakt", async () => {
    const a = await personAnmelden(u, "lz_cleo");
    const b = await personAnmelden(u, "lz_dora");
    await befreunden(a, b);
    const ids = await eigeneLernziele(a, "Eigenes", ["Eins", "Zwei", "Drei"]);
    const id = await lernzielChallengeAnlegen(a, "Gemeinsam", ids);
    await einladen(a, id, "lz_dora");
    await aktion(b, id, "beitreten");
    const [eins, zwei, drei] = await lernzieleImThema(b, "Gemeinsam");

    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided' WHERE id = '${eins?.id ?? ""}'`);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided_now' WHERE id = '${zwei?.id ?? ""}'`);
    expect((await u.anfrage(`/api/lernziele/${drei?.id ?? ""}`, { cookie: b, methode: "PATCH", body: { selbst: true } })).status).toBe(200);

    expect(await fortschritt(a)).toEqual([
      ["lz_cleo", 0],
      ["lz_dora", 1],
    ]);
  });

  test("die erstellende Person ändert die Liste, die Kopien aller Teilnehmenden ändern sich mit, ihr Stand bleibt", async () => {
    const a = await personAnmelden(u, "lz_emil");
    const b = await personAnmelden(u, "lz_finn");
    await befreunden(a, b);
    const [eins] = await eigeneLernziele(a, "Eigenes", ["Eins"]);
    const id = await lernzielChallengeAnlegen(a, "Liste", [eins ?? ""]);
    await einladen(a, id, "lz_finn");
    await aktion(b, id, "beitreten");
    const [kopie] = await lernzieleImThema(b, "Liste");
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided' WHERE id = '${kopie?.id ?? ""}'`);
    const [listenziel] = (await challenges(a))[0]?.lernziele ?? [];
    const pfad = `/api/challenges/${id}/lernziele/${listenziel?.id ?? ""}`;

    expect((await u.anfrage(pfad, { cookie: b, methode: "PATCH", body: { wortlaut: "Fremd" } })).status).toBe(404);
    expect((await u.anfrage(pfad, { cookie: a, methode: "PATCH", body: { wortlaut: "Eins, genauer" } })).status).toBe(204);

    expect((await challenges(b))[0]?.lernziele.map((l) => l.wortlaut)).toEqual(["Eins, genauer"]);
    expect((await lernzieleImThema(b, "Liste")).map((l) => [l.wortlaut, l.stand])).toEqual([["Eins, genauer", "unaided"]]);
    expect((await lernzieleImThema(a, "Liste")).map((l) => l.wortlaut)).toEqual(["Eins, genauer"]);
    // Das eigene Lernziel, aus dem die Liste stammt, bleibt.
    expect((await lernzieleImThema(a, "Eigenes")).map((l) => l.wortlaut)).toEqual(["Eins"]);
    expect(await fortschritt(a)).toEqual([
      ["lz_emil", 0],
      ["lz_finn", 1],
    ]);
  });

  test("die erstellende Person fügt der Liste Lernziele hinzu und entfernt welche, die Kopien bleiben bei den Teilnehmenden", async () => {
    const a = await personAnmelden(u, "lz_gina");
    const b = await personAnmelden(u, "lz_hugo");
    await befreunden(a, b);
    const [eins, zwei] = await eigeneLernziele(a, "Eigenes", ["Eins", "Zwei"]);
    const id = await lernzielChallengeAnlegen(a, "Wachsend", [eins ?? ""]);
    await einladen(a, id, "lz_hugo");
    await aktion(b, id, "beitreten");

    const hinzu = (cookie: string) => u.anfrage(`/api/challenges/${id}/lernziele`, { cookie, methode: "POST", body: { lernziele: [zwei ?? ""] } });
    expect((await hinzu(b)).status).toBe(404);
    expect((await hinzu(a)).status).toBe(204);
    expect((await challenges(b))[0]?.lernziele.map((l) => l.wortlaut)).toEqual(["Eins", "Zwei"]);
    expect((await lernzieleImThema(b, "Wachsend")).map((l) => [l.kurznummer, l.wortlaut])).toEqual([
      ["L1", "Eins"],
      ["L2", "Zwei"],
    ]);

    const [erstes] = (await challenges(a))[0]?.lernziele ?? [];
    const [kopie] = await lernzieleImThema(b, "Wachsend");
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided' WHERE id = '${kopie?.id ?? ""}'`);
    const entfernen = (cookie: string) => u.anfrage(`/api/challenges/${id}/lernziele/${erstes?.id ?? ""}`, { cookie, methode: "DELETE" });
    expect((await entfernen(b)).status).toBe(404);
    expect((await entfernen(a)).status).toBe(204);

    expect((await challenges(a))[0]?.lernziele.map((l) => l.wortlaut)).toEqual(["Zwei"]);
    expect(await fortschritt(a)).toEqual([
      ["lz_gina", 0],
      ["lz_hugo", 0],
    ]);
    // Die Kopie gehört der Person und bleibt in ihrem Thema.
    expect((await lernzieleImThema(b, "Wachsend")).map((l) => l.wortlaut)).toEqual(["Eins", "Zwei"]);
    // Das letzte Lernziel der Liste bleibt.
    const [letztes] = (await challenges(a))[0]?.lernziele ?? [];
    expect((await u.anfrage(`/api/challenges/${id}/lernziele/${letztes?.id ?? ""}`, { cookie: a, methode: "DELETE" })).status).toBe(409);
  });
});


// Ticket 273, entschieden am 20.12.2026 vom Gründer: Wer eine Challenge angelegt hat, korrigiert Name, XP-Ziel und letzten
// Tag, solange keine andere Person beigetreten ist.
describe("Challenge ändern", () => {
  const aendern = (cookie: string, id: string, body: unknown) => u.anfrage(`/api/challenges/${id}`, { cookie, methode: "PATCH", body });

  test("XP-Ziel und letzter Tag lassen sich ändern, bis jemand beitritt, und nur von der anlegenden Person", async () => {
    const a = await personAnmelden(u, "ae_ada");
    const b = await personAnmelden(u, "ae_ben");
    const fremd = await personAnmelden(u, "ae_cleo");
    await befreunden(a, b);
    const id = await anlegen(a, 500, inTagen(7));
    await einladen(a, id, "ae_ben");

    // Eine Einladung allein sperrt noch nicht.
    expect((await aendern(a, id, { zielXp: 50, ende: inTagen(14) })).status).toBe(204);
    expect((await challenges(a))[0]).toMatchObject({ zielXp: 50, ende: inTagen(14), aenderbar: true });

    expect((await aendern(b, id, { zielXp: 1, ende: inTagen(1) })).status).toBe(404);
    expect((await aendern(fremd, id, { zielXp: 1, ende: inTagen(1) })).status).toBe(404);
    expect((await aendern(a, id, { zielXp: 50, ende: inTagen(-1) })).status).toBe(400);
    expect((await aendern(a, id, { name: "Falsche Art", ende: inTagen(7) })).status).toBe(400);

    await aktion(b, id, "beitreten");
    const abgelehnt = await aendern(a, id, { zielXp: 900, ende: inTagen(3) });
    expect(abgelehnt.status).toBe(409);
    expect(await abgelehnt.json()).toMatchObject({ code: "schon_beigetreten" });
    expect((await aendern(b, id, { zielXp: 900, ende: inTagen(3) })).status).toBe(404);
    expect((await challenges(a))[0]).toMatchObject({ zielXp: 50, ende: inTagen(14), aenderbar: false });
    expect((await challenges(b))[0]).toMatchObject({ zielXp: 50, aenderbar: false });
  });

  test("der neue Name einer Lernziel-Challenge gilt auch für das eigene Thema, ausser die Person hat es umbenannt", async () => {
    const a = await personAnmelden(u, "ae_dora");
    const ids = await eigeneLernziele(a, "Eigenes", ["Eins"]);
    const id = await lernzielChallengeAnlegen(a, "Drachenkudne", ids);

    expect((await aendern(a, id, { name: "Drachenkunde", ende: inTagen(9) })).status).toBe(204);
    expect((await challenges(a))[0]).toMatchObject({ name: "Drachenkunde", ende: inTagen(9) });
    expect(await lernzieleImThema(a, "Drachenkunde")).toHaveLength(1);

    const { themen } = themenUebersichtSchema.parse(await (await u.anfrage("/api/themen", { cookie: a })).json());
    const thema = themen.find((t) => t.name === "Drachenkunde");
    expect((await u.anfrage(`/api/themen/${thema?.id ?? ""}`, { cookie: a, methode: "PATCH", body: { name: "Mein Name" } })).status).toBe(200);
    expect((await aendern(a, id, { name: "Drachen", ende: inTagen(9) })).status).toBe(204);
    expect(await lernzieleImThema(a, "Mein Name")).toHaveLength(1);
  });
});
