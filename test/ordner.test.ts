import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ordnerSchema, themaSchema, themenUebersichtSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ordner gruppieren Themen, siehe 02-datenmodell.md, "Ordnung". Die Person legt sie selbst an.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function uebersicht(cookie: string) {
  return themenUebersichtSchema.parse(await (await u.anfrage("/api/themen", { cookie })).json());
}

describe("Ordner", () => {
  test("ein angelegter Ordner erscheint unter seinem neuen Namen, nachdem die Person ihn umbenannt hat", async () => {
    const cookie = await personAnmelden(u, "mara");

    const angelegt = await u.anfrage("/api/ordner", { cookie, body: { name: "1. Studienjahr" } });
    expect(angelegt.status).toBe(201);
    const { id } = ordnerSchema.parse(await angelegt.json());
    const umbenannt = await u.anfrage(`/api/ordner/${id}`, { cookie, methode: "PATCH", body: { name: "Vorklinik" } });

    expect(umbenannt.status).toBe(200);
    expect((await uebersicht(cookie)).ordner).toEqual([{ id, name: "Vorklinik", oberordnerId: null }]);
  });

  test("neue Ordner kommen ans Ende der Liste, Umbenennen ändert die Reihenfolge nicht", async () => {
    const cookie = await personAnmelden(u, "ines");
    const anlegen = async (name: string) =>
      ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name } })).json());
    const erster = await anlegen("Zuerst");
    await anlegen("Danach");
    await u.anfrage(`/api/ordner/${erster.id}`, { cookie, methode: "PATCH", body: { name: "Allererster" } });
    await anlegen("Zuletzt");

    expect((await uebersicht(cookie)).ordner.map((o) => o.name)).toEqual(["Allererster", "Danach", "Zuletzt"]);
  });

  test("die Person ordnet ihre Ordner neu, und die Seitenleiste zeigt sie in dieser Reihenfolge", async () => {
    const cookie = await personAnmelden(u, "lena");
    const anlegen = async (name: string) =>
      ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name } })).json());
    const a = await anlegen("A");
    const b = await anlegen("B");
    const c = await anlegen("C");

    const geordnet = await u.anfrage("/api/ordner/reihenfolge", { cookie, methode: "PUT", body: { ids: [c.id, a.id, b.id] } });
    await anlegen("D");

    expect(geordnet.status).toBe(204);
    expect((await uebersicht(cookie)).ordner.map((o) => o.name)).toEqual(["C", "A", "B", "D"]);
  });

  test("eine Reihenfolge, die nicht genau alle eigenen Ordner nennt, wird abgelehnt und ändert nichts", async () => {
    const cookie = await personAnmelden(u, "tom");
    const anlegen = async (name: string) =>
      ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name } })).json());
    const a = await anlegen("A");
    const b = await anlegen("B");
    const ordnen = (ids: string[]) => u.anfrage("/api/ordner/reihenfolge", { cookie, methode: "PUT", body: { ids } });

    expect((await ordnen([b.id])).status).toBe(400);
    expect((await ordnen([b.id, a.id, a.id])).status).toBe(400);
    expect((await uebersicht(cookie)).ordner.map((o) => o.name)).toEqual(["A", "B"]);
  });

  test("ein Thema liegt im gewählten Ordner und lässt sich in einen anderen und aus dem Ordner verschieben", async () => {
    const cookie = await personAnmelden(u, "nico");
    const a = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "A" } })).json());
    const b = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "B" } })).json());
    const { id } = themaSchema.parse(
      await (await u.anfrage("/api/themen", { cookie, body: { name: "Anatomie", ordnerId: a.id } })).json(),
    );
    const ordnerVon = async () => (await uebersicht(cookie)).themen.find((t) => t.id === id)?.ordnerId;
    const verschieben = (ordnerId: string | null) =>
      u.anfrage(`/api/themen/${id}`, { cookie, methode: "PATCH", body: { ordnerId } });

    expect(await ordnerVon()).toBe(a.id);
    expect((await verschieben(b.id)).status).toBe(200);
    expect(await ordnerVon()).toBe(b.id);
    expect((await verschieben(null)).status).toBe(200);
    expect(await ordnerVon()).toBeNull();
  });
});

describe("Ordner einer anderen Person", () => {
  test("bleiben unsichtbar, nicht umbenennbar, nicht umsortierbar und nehmen keine fremden Themen auf", async () => {
    const olga = await personAnmelden(u, "olga");
    const paul = await personAnmelden(u, "paul");
    const fremd = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie: olga, body: { name: "Olgas" } })).json());
    const eigenes = themaSchema.parse(await (await u.anfrage("/api/themen", { cookie: paul, body: { name: "Pauls" } })).json());

    const umbenennen = await u.anfrage(`/api/ordner/${fremd.id}`, { cookie: paul, methode: "PATCH", body: { name: "meins" } });
    const anlegen = await u.anfrage("/api/themen", { cookie: paul, body: { name: "Hinein", ordnerId: fremd.id } });
    const verschieben = await u.anfrage(`/api/themen/${eigenes.id}`, {
      cookie: paul,
      methode: "PATCH",
      body: { ordnerId: fremd.id },
    });

    const ordnen = await u.anfrage("/api/ordner/reihenfolge", { cookie: paul, methode: "PUT", body: { ids: [fremd.id] } });

    expect([umbenennen.status, anlegen.status, verschieben.status, ordnen.status]).toEqual([404, 404, 404, 404]);
    expect((await uebersicht(paul)).ordner).toEqual([]);
    expect((await uebersicht(olga)).ordner).toEqual([{ id: fremd.id, name: "Olgas", oberordnerId: null }]);
    expect((await uebersicht(olga)).themen).toEqual([]);
  });
});

describe("Ordner in Ordnern (Ticket 98)", () => {
  async function anlegen(cookie: string, name: string, oberordnerId?: string) {
    const antwort = await u.anfrage("/api/ordner", { cookie, body: { name, ...(oberordnerId ? { oberordnerId } : {}) } });
    expect(antwort.status).toBe(201);
    return ordnerSchema.parse(await antwort.json());
  }
  const verschieben = (cookie: string, id: string, oberordnerId: string | null) =>
    u.anfrage(`/api/ordner/${id}`, { cookie, methode: "PATCH", body: { oberordnerId } });

  test("Unterordner liegen beliebig tief in ihrem Oberordner und lassen sich verschieben", async () => {
    const cookie = await personAnmelden(u, "uwe");
    const jahr = await anlegen(cookie, "1. Jahr");
    const semester = await anlegen(cookie, "Semester 1", jahr.id);
    const fach = await anlegen(cookie, "Anatomie", semester.id);
    const lose = await anlegen(cookie, "Lose");

    expect((await verschieben(cookie, lose.id, fach.id)).status).toBe(200);
    expect((await verschieben(cookie, semester.id, null)).status).toBe(200);

    const oberordner = Object.fromEntries((await uebersicht(cookie)).ordner.map((o) => [o.name, o.oberordnerId]));
    expect(oberordner).toEqual({ "1. Jahr": null, "Semester 1": null, Anatomie: semester.id, Lose: fach.id });
  });

  test("ein Ordner kommt nie in sich selbst oder in einen seiner Unterordner", async () => {
    const cookie = await personAnmelden(u, "vera");
    const a = await anlegen(cookie, "A");
    const b = await anlegen(cookie, "B", a.id);
    const c = await anlegen(cookie, "C", b.id);

    expect((await verschieben(cookie, a.id, a.id)).status).toBe(409);
    expect((await verschieben(cookie, a.id, c.id)).status).toBe(409);
    expect((await uebersicht(cookie)).ordner.map((o) => [o.name, o.oberordnerId])).toEqual([
      ["A", null],
      ["B", a.id],
      ["C", b.id],
    ]);
  });

  test("ein fremder Ordner nimmt keinen Unterordner auf", async () => {
    const olga = await personAnmelden(u, "olga2");
    const paul = await personAnmelden(u, "paul2");
    const fremd = await anlegen(olga, "Olgas");
    const eigener = await anlegen(paul, "Pauls");

    const neu = await u.anfrage("/api/ordner", { cookie: paul, body: { name: "Hinein", oberordnerId: fremd.id } });
    expect(neu.status).toBe(404);
    expect((await verschieben(paul, eigener.id, fremd.id)).status).toBe(404);
    expect((await uebersicht(paul)).ordner).toEqual([{ id: eigener.id, name: "Pauls", oberordnerId: null }]);
  });
});
