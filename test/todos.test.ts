import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { inhaltEintragSchema, ordnerSchema, papierkorbEintragSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Todos (Ticket 108, 02-datenmodell.md Tabelle `todo`, 04-oberflaeche.md "Todos", GLOSSARY "Todo"): eigene Todos mit
// Zustand, Todo-Priorität, fällig mit optionaler Uhrzeit und Ort wie eine eigene Notiz.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function todos(cookie: string) {
  const antwort = await u.anfrage("/api/inhalte/todos", { cookie });
  expect(antwort.status).toBe(200);
  return inhaltEintragSchema.array().parse(await antwort.json());
}

async function todoAnlegen(cookie: string, body: Record<string, unknown>): Promise<string> {
  const antwort = await u.anfrage("/api/todos", { cookie, body });
  expect(antwort.status).toBe(201);
  return inhaltEintragSchema.parse(await antwort.json()).id;
}

describe("Ticket 461: eingeplante Zeit und Fälligkeit", () => {
  const eingeplant = { anfang: "2027-01-05", anfangUhrzeit: "15:00", ende: "2027-01-05", endeUhrzeit: "16:00" };

  test("ein Todo lässt sich ohne Fälligkeit einplanen; ohne Anfang fällt die ganze eingeplante Zeit weg", async () => {
    const cookie = await personAnmelden(u, "nora");

    const id = await todoAnlegen(cookie, { titel: "Hausarbeit", ...eingeplant });
    const vorher = (await todos(cookie))[0]?.todo;
    await u.anfrage(`/api/todos/${id}`, { cookie, methode: "PATCH", body: { faellig: "2027-01-08", anfang: null } });

    expect(vorher).toMatchObject({ ...eingeplant, faellig: null });
    expect((await todos(cookie))[0]?.todo).toMatchObject({ anfang: null, anfangUhrzeit: null, ende: null, endeUhrzeit: null, faellig: "2027-01-08" });
  });

  test("nicht speichern lässt sich eine eingeplante Zeit nach der Fälligkeit oder mit dem Ende vor dem Anfang", async () => {
    const cookie = await personAnmelden(u, "nils");
    const status = async (body: object) => (await u.anfrage("/api/todos", { cookie, body: { titel: "Verkehrt", ...body } })).status;

    expect(await status({ anfang: "2027-01-09", faellig: "2027-01-08" })).toBe(400);
    expect(await status({ ...eingeplant, faellig: "2027-01-05", uhrzeit: "15:30" })).toBe(400);
    expect(await status({ ...eingeplant, endeUhrzeit: "14:00" })).toBe(400);
    expect(await status({ anfang: "2027-01-05", faellig: "2027-01-05", uhrzeit: "12:00" })).toBe(201);
  });

  test("beim Ändern zählt das ganze Todo, auch wenn die Anfrage nur ein Feld nennt", async () => {
    const cookie = await personAnmelden(u, "nele");
    const id = await todoAnlegen(cookie, { titel: "Lerngruppe", ...eingeplant, faellig: "2027-01-05" });

    const zuFrueh = await u.anfrage(`/api/todos/${id}`, { cookie, methode: "PATCH", body: { uhrzeit: "15:30" } });
    const passt = await u.anfrage(`/api/todos/${id}`, { cookie, methode: "PATCH", body: { uhrzeit: "16:00" } });

    expect(zuFrueh.status).toBe(400);
    expect(passt.status).toBe(200);
  });
});

describe("Todo anlegen", () => {
  test("ein neues Todo ist offen, hat Todo-Priorität normal und steht unter Inhalte, Todos", async () => {
    const cookie = await personAnmelden(u, "mara");

    const id = await todoAnlegen(cookie, { titel: "Skript Kardiologie drucken" });

    expect(await todos(cookie)).toEqual([
      {
        id,
        titel: "Skript Kardiologie drucken",
        text: "",
        ort: "",
        themaId: null,
        sessionId: null,
        todo: { zustand: "offen", todoPrioritaet: "normal", faellig: null, uhrzeit: null, anfang: null, anfangUhrzeit: null, ende: null, endeUhrzeit: null, ordnerId: null },
      },
    ]);
  });

  test("Todo-Priorität, fällig mit Uhrzeit und Thema als Ort", async () => {
    const cookie = await personAnmelden(u, "ida");
    const themaId = await themaAnlegen(u, cookie, "Neurologie");

    await todoAnlegen(cookie, { titel: "Hirnnerven", todoPrioritaet: "hoch", faellig: "2027-02-10", uhrzeit: "14:30", themaId });

    const [todo] = await todos(cookie);
    expect(todo).toMatchObject({
      ort: "Neurologie",
      themaId,
      todo: { zustand: "offen", todoPrioritaet: "hoch", faellig: "2027-02-10", uhrzeit: "14:30", ordnerId: null },
    });
  });

  test("ein Ordner als Ort", async () => {
    const cookie = await personAnmelden(u, "jonas");
    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "1. Studienjahr" } })).json());

    await todoAnlegen(cookie, { titel: "Anmeldung Prüfung", ordnerId: ordner.id });

    expect((await todos(cookie))[0]).toMatchObject({ ort: "1. Studienjahr", themaId: null, todo: { ordnerId: ordner.id } });
  });

  test("eine Uhrzeit ohne Datum ist ungültig", async () => {
    const cookie = await personAnmelden(u, "lena");

    const antwort = await u.anfrage("/api/todos", { cookie, body: { titel: "Lernen", uhrzeit: "09:00" } });

    expect(antwort.status).toBe(400);
  });

  test("Thema oder Ordner einer anderen Person: nicht gefunden", async () => {
    const tom = await personAnmelden(u, "tom");
    const fremd = await themaAnlegen(u, await personAnmelden(u, "nina"), "Fremd");

    const antwort = await u.anfrage("/api/todos", { cookie: tom, body: { titel: "Lernen", themaId: fremd } });

    expect(antwort.status).toBe(404);
    expect(await todos(tom)).toEqual([]);
  });
});

describe("Todo ändern", () => {
  test("Zustand, Todo-Priorität und Titel ändern sich, das Übrige bleibt", async () => {
    const cookie = await personAnmelden(u, "paul");
    const id = await todoAnlegen(cookie, { titel: "Atlas", faellig: "2027-03-01", uhrzeit: "08:00" });

    const antwort = await u.anfrage(`/api/todos/${id}`, {
      cookie,
      methode: "PATCH",
      body: { zustand: "in_bearbeitung", todoPrioritaet: "niedrig", titel: "Atlas lesen" },
    });

    expect(antwort.status).toBe(200);
    expect((await todos(cookie))[0]).toMatchObject({
      titel: "Atlas lesen",
      todo: { zustand: "in_bearbeitung", todoPrioritaet: "niedrig", faellig: "2027-03-01", uhrzeit: "08:00" },
    });
  });

  test("ohne Datum fällt auch die Uhrzeit weg", async () => {
    const cookie = await personAnmelden(u, "rosa");
    const id = await todoAnlegen(cookie, { titel: "Atlas", faellig: "2027-03-01", uhrzeit: "08:00" });

    await u.anfrage(`/api/todos/${id}`, { cookie, methode: "PATCH", body: { faellig: null } });

    expect((await todos(cookie))[0]?.todo).toMatchObject({ faellig: null, uhrzeit: null });
  });

  test("eine andere Person ändert das Todo nicht", async () => {
    const id = await todoAnlegen(await personAnmelden(u, "uwe"), { titel: "Atlas" });

    const antwort = await u.anfrage(`/api/todos/${id}`, {
      cookie: await personAnmelden(u, "vera"),
      methode: "PATCH",
      body: { zustand: "erledigt" },
    });

    expect(antwort.status).toBe(404);
  });
});

describe("Todo löschen", () => {
  test("ein gelöschtes Todo verschwindet aus den Todos, liegt im Papierkorb und kommt wieder zurück", async () => {
    const cookie = await personAnmelden(u, "wanda");
    const id = await todoAnlegen(cookie, { titel: "Atlas" });

    expect((await u.anfrage(`/api/todos/${id}`, { cookie, methode: "DELETE" })).status).toBe(204);
    expect(await todos(cookie)).toEqual([]);
    const papierkorb = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
    expect(papierkorb).toMatchObject([{ art: "todo", id, titel: "Atlas" }]);

    await u.anfrage(`/api/papierkorb/todo/${id}/wiederherstellen`, { cookie, body: {} });
    expect((await todos(cookie)).map((t) => t.id)).toEqual([id]);
  });
});
