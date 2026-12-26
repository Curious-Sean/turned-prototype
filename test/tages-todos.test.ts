import { afterAll, beforeAll, describe, expect, test } from "vitest";
import pg from "pg";
import { inhaltEintragSchema, papierkorbEintragSchema, tagesTodosSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Tages-Todos (Ticket 359, 04-oberflaeche.md "Tages-Todos", GLOSSARY "Tages-Todo"): gelten bis zum Tagesende, das die
// Person einstellt. Danach stehen nicht erledigte grau, bis die Person sie zurückholt. Nach einem Öffnen von mindestens
// einer Minute gehen nicht zurückgeholte bei Tagesende in den Papierkorb. Die Uhr der Umgebung stellt der Test.

let u: Umgebung;
let uhr = new Date("2027-01-11T10:00:00+01:00");
beforeAll(async () => {
  u = await umgebungErstellen([], undefined, { jetzt: () => uhr });
});
afterAll(async () => {
  await u.schliessen();
});

/** Ortszeit Zürich, im Januar UTC+1. */
function stelle(ortszeit: string) {
  uhr = new Date(`${ortszeit}+01:00`);
}

async function tagesTodos(cookie: string) {
  const antwort = await u.anfrage("/api/tages-todos", { cookie });
  expect(antwort.status).toBe(200);
  const { heute, grau } = tagesTodosSchema.parse(await antwort.json());
  return { heute: heute.map((x) => x.titel), grau: grau.map((x) => x.titel) };
}

async function tagesTodoAnlegen(cookie: string, titel: string): Promise<string> {
  const antwort = await u.anfrage("/api/todos", { cookie, body: { titel, nurHeute: true } });
  expect(antwort.status).toBe(201);
  return inhaltEintragSchema.parse(await antwort.json()).id;
}

async function tagEndetUm(cookie: string, uhrzeit: string) {
  expect((await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { tagEndetUm: uhrzeit } })).status).toBe(200);
}

async function zurueckholen(cookie: string, ids: string[]) {
  const antwort = await u.anfrage("/api/tages-todos/zurueckholen", { cookie, body: { ids } });
  expect(antwort.status).toBe(200);
  return tagesTodosSchema.parse(await antwort.json());
}

async function geoeffnet(cookie: string) {
  expect((await u.anfrage("/api/tages-todos/geoeffnet", { cookie, body: {} })).status).toBe(204);
}

async function imPapierkorb(cookie: string) {
  const antwort = await u.anfrage("/api/papierkorb", { cookie });
  return papierkorbEintragSchema.array().parse(await antwort.json()).map((e) => e.titel);
}

describe("Tagesende", () => {
  test("ohne Einstellung endet der Tag um Mitternacht", async () => {
    const cookie = await personAnmelden(u, "mara");
    stelle("2027-01-11T23:50:00");
    await tagesTodoAnlegen(cookie, "Skript drucken");

    stelle("2027-01-11T23:59:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: ["Skript drucken"], grau: [] });
    stelle("2027-01-12T00:00:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: [], grau: ["Skript drucken"] });
  });

  test("ein Tag, der um 03:00 endet, reicht über Mitternacht", async () => {
    const cookie = await personAnmelden(u, "ida");
    await tagEndetUm(cookie, "03:00");
    stelle("2027-01-11T22:00:00");
    await tagesTodoAnlegen(cookie, "Anki");

    stelle("2027-01-12T02:59:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: ["Anki"], grau: [] });
    stelle("2027-01-12T03:00:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: [], grau: ["Anki"] });
  });

  test("ein Tag, der um 22:00 endet, endet vor Mitternacht", async () => {
    const cookie = await personAnmelden(u, "jonas");
    await tagEndetUm(cookie, "22:00");
    stelle("2027-01-11T21:00:00");
    await tagesTodoAnlegen(cookie, "Wäsche");

    stelle("2027-01-11T22:00:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: [], grau: ["Wäsche"] });
    // Was nach 22:00 entsteht, gilt bis morgen um 22:00.
    await tagesTodoAnlegen(cookie, "Lesen");
    stelle("2027-01-12T21:59:00");
    expect((await tagesTodos(cookie)).heute).toEqual(["Lesen"]);
  });

  test("ein erledigtes Tages-Todo steht nach Tagesende in keiner Liste mehr und zählt weiter als erledigt", async () => {
    const cookie = await personAnmelden(u, "lena");
    stelle("2027-01-11T10:00:00");
    const id = await tagesTodoAnlegen(cookie, "Bibliothek");
    expect((await u.anfrage(`/api/todos/${id}`, { cookie, methode: "PATCH", body: { zustand: "erledigt" } })).status).toBe(200);

    // Auch nach dem Öffnen und einem weiteren Tag taucht es nirgends auf.
    for (const zeit of ["2027-01-12T10:00:00", "2027-01-14T10:00:00"]) {
      stelle(zeit);
      await geoeffnet(cookie);
      expect(await tagesTodos(cookie)).toEqual({ heute: [], grau: [] });
      const liste = inhaltEintragSchema.array().parse(await (await u.anfrage("/api/inhalte/todos", { cookie })).json());
      expect(liste).toEqual([]);
      expect(await imPapierkorb(cookie)).toEqual([]);
    }
    const c = new pg.Client({ connectionString: u.verwaltungUrl });
    await c.connect();
    const zeilen = (await c.query("select zustand from todo where id = $1 and geloescht_am is null", [id])).rows;
    await c.end();
    expect(zeilen).toEqual([{ zustand: "erledigt" }]);
  });
});

describe("Zurückholen", () => {
  test("zurückgeholt gilt es wieder für heute, der Zähler steigt bei jedem Zurückholen", async () => {
    const cookie = await personAnmelden(u, "tom");
    stelle("2027-01-11T10:00:00");
    const id = await tagesTodoAnlegen(cookie, "Physiologie");

    stelle("2027-01-12T10:00:00");
    const erstes = await zurueckholen(cookie, [id]);
    expect(erstes.grau).toEqual([]);
    expect(erstes.heute.map((x) => [x.titel, x.todo?.tagesTodo?.zurueckholungen])).toEqual([["Physiologie", 1]]);

    stelle("2027-01-15T10:00:00");
    const zweites = await zurueckholen(cookie, [id]);
    expect(zweites.heute.map((x) => x.todo?.tagesTodo?.zurueckholungen)).toEqual([2]);
  });

  test("ein Tages-Todo von heute lässt sich nicht zurückholen", async () => {
    const cookie = await personAnmelden(u, "nina");
    stelle("2027-01-11T10:00:00");
    const id = await tagesTodoAnlegen(cookie, "Heute schon");

    const danach = await zurueckholen(cookie, [id]);

    expect(danach.heute.map((x) => x.todo?.tagesTodo?.zurueckholungen)).toEqual([0]);
  });
});

describe("Aufteilen", () => {
  /** Legt ein Tages-Todo am 01.02. an und holt es an den folgenden Tagen `mal` Mal zurück. */
  async function oftZurueckgeholt(cookie: string, titel: string, mal: number): Promise<string> {
    stelle("2027-02-01T10:00:00");
    const id = await tagesTodoAnlegen(cookie, titel);
    for (let tag = 2; tag <= mal + 1; tag++) {
      stelle(`2027-02-${String(tag).padStart(2, "0")}T10:00:00`);
      await zurueckholen(cookie, [id]);
    }
    stelle(`2027-02-${String(mal + 2).padStart(2, "0")}T10:00:00`);
    return id;
  }

  test("das sechste Zurückholen geht nur über das Aufteilen", async () => {
    const cookie = await personAnmelden(u, "kim");
    const id = await oftZurueckgeholt(cookie, "Ganzes Kapitel", 5);

    const danach = await zurueckholen(cookie, [id]);

    expect(danach.heute).toEqual([]);
    expect(danach.grau.map((x) => [x.titel, x.todo?.tagesTodo?.zurueckholungen])).toEqual([["Ganzes Kapitel", 5]]);
  });

  test("beim Aufteilen beginnen die Schritte bei null, das ursprüngliche verschwindet", async () => {
    const cookie = await personAnmelden(u, "ben");
    const id = await oftZurueckgeholt(cookie, "Ganzes Skript", 5);

    const antwort = await u.anfrage(`/api/tages-todos/${id}/aufteilen`, {
      cookie,
      body: { schritte: ["Kapitel 1 lesen", "Kapitel 2 lesen"] },
    });

    expect(antwort.status).toBe(200);
    const stand = tagesTodosSchema.parse(await antwort.json());
    expect(stand.heute.map((x) => [x.titel, x.todo?.tagesTodo?.zurueckholungen])).toEqual([
      ["Kapitel 1 lesen", 0],
      ["Kapitel 2 lesen", 0],
    ]);
    expect(stand.grau).toEqual([]);
    expect(await imPapierkorb(cookie)).toEqual(["Ganzes Skript"]);
  });
});

describe("Papierkorb", () => {
  test("nach einem Öffnen kommen nicht zurückgeholte bei Tagesende in den Papierkorb", async () => {
    const cookie = await personAnmelden(u, "sara");
    stelle("2027-01-11T10:00:00");
    const geholt = await tagesTodoAnlegen(cookie, "Geholt");
    await tagesTodoAnlegen(cookie, "Liegen gelassen");

    // Drei Tage später, ein Öffnen von mindestens einer Minute.
    stelle("2027-01-14T09:00:00");
    await geoeffnet(cookie);
    await zurueckholen(cookie, [geholt]);
    stelle("2027-01-14T23:59:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: ["Geholt"], grau: ["Liegen gelassen"] });

    stelle("2027-01-15T00:00:00");
    expect(await tagesTodos(cookie)).toEqual({ heute: [], grau: ["Geholt"] });
    expect(await imPapierkorb(cookie)).toEqual(["Liegen gelassen"]);
  });

  test("ohne Öffnen von einer Minute bleiben graue Tages-Todos stehen", async () => {
    const cookie = await personAnmelden(u, "paul");
    stelle("2027-01-11T10:00:00");
    await tagesTodoAnlegen(cookie, "Kurz gesehen");

    stelle("2027-01-12T10:00:00");
    expect((await tagesTodos(cookie)).grau).toEqual(["Kurz gesehen"]);
    stelle("2027-01-20T10:00:00");

    expect((await tagesTodos(cookie)).grau).toEqual(["Kurz gesehen"]);
    expect(await imPapierkorb(cookie)).toEqual([]);
  });

  test("ein wiederhergestelltes Tages-Todo steht wieder grau, bis zum nächsten Öffnen", async () => {
    const cookie = await personAnmelden(u, "eva");
    stelle("2027-01-11T10:00:00");
    const id = await tagesTodoAnlegen(cookie, "Zurück aus dem Papierkorb");
    stelle("2027-01-12T10:00:00");
    await geoeffnet(cookie);
    stelle("2027-01-13T10:00:00");
    await tagesTodos(cookie);
    expect(await imPapierkorb(cookie)).toEqual(["Zurück aus dem Papierkorb"]);

    expect((await u.anfrage(`/api/papierkorb/todo/${id}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    stelle("2027-01-14T10:00:00");
    expect((await tagesTodos(cookie)).grau).toEqual(["Zurück aus dem Papierkorb"]);
  });
});
