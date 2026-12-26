import { afterAll, beforeAll, expect, test } from "vitest";
import { leisteReihenfolgeSchema, notizSchema } from "../src/shared/schemas";
import { einfuegen, nachPlatz } from "../src/shared/leiste";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 251: Im Reiter "Ordner" ordnet die Person ihre Einträge mit der Maus. Die Reihenfolge bleibt auf dem Server.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const lesen = async (cookie: string) => leisteReihenfolgeSchema.parse(await (await u.anfrage("/api/leiste/reihenfolge", { cookie })).json());
const ordnen = (cookie: string, ids: string[]) => u.anfrage("/api/leiste/reihenfolge", { cookie, methode: "PUT", body: { ids } });

test("die Reihenfolge der Person bleibt gespeichert, eine andere Person sieht sie nicht", async () => {
  const mara = await personAnmelden(u, "mara");
  const tom = await personAnmelden(u, "tom");
  const notiz = async () => notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie: mara, body: {} })).json()).id;
  const [a, b, c] = [await notiz(), await notiz(), await notiz()];

  expect((await ordnen(mara, [a, b, c])).status).toBe(204);
  expect((await ordnen(mara, [c, a, b])).status).toBe(204);

  expect(await lesen(mara)).toEqual({ [c]: 1, [a]: 2, [b]: 3 });
  expect(await lesen(tom)).toEqual({});
  expect((await ordnen(mara, [a, a])).status).toBe(400);
});

test("ein Eintrag rückt vor oder hinter einen anderen", () => {
  expect(einfuegen(["a", "b", "c"], "c", { id: "a", stelle: "vor" })).toEqual(["c", "a", "b"]);
  expect(einfuegen(["a", "b", "c"], "a", { id: "b", stelle: "nach" })).toEqual(["b", "a", "c"]);
  expect(einfuegen(["a", "b"], "neu", null)).toEqual(["a", "b", "neu"]);
});

test("ein Eintrag ohne Platz steht am Ende, bei Sessions am Anfang wie die neueste", () => {
  const liste = [{ id: "neu" }, { id: "x" }, { id: "y" }];
  const plaetze = { x: 2, y: 1 };
  expect(nachPlatz(liste, plaetze, "ende").map((e) => e.id)).toEqual(["y", "x", "neu"]);
  expect(nachPlatz(liste, plaetze, "anfang").map((e) => e.id)).toEqual(["neu", "y", "x"]);
});
