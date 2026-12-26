import { afterAll, beforeAll, expect, test } from "vitest";
import { lernzielListeSchema, papierkorbEintragSchema } from "../src/shared/schemas";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 304: "Ganz löschen" legt ein Lernziel in den Papierkorb wie ein Thema oder eine Session. Es verschwindet aus
// Thema und Sessions, "Wiederherstellen" holt es zurück, nach 30 Tagen löscht das Aufräumen es endgültig.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const TAG = 24 * 60 * 60 * 1000;

async function lernziele(cookie: string, themaId: string) {
  return lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
}

async function anlegen(cookie: string, themaId: string, wortlaut: string) {
  const body = { lernziele: [{ wortlaut, denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] };
  return lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body })).json());
}

test("ein gelöschtes Lernziel liegt im Papierkorb, behält seine Kurznummer und kommt zurück", async () => {
  const cookie = await personAnmelden(u, "lea");
  const themaId = await themaAnlegen(u, cookie, "Niere");
  const [weg] = await anlegen(cookie, themaId, "die Filtration erklären");
  if (!weg) throw new Error("kein Lernziel");

  expect((await u.anfrage(`/api/lernziele/${weg.id}`, { cookie, methode: "DELETE" })).status).toBe(204);
  expect(await lernziele(cookie, themaId)).toEqual([]);
  const eintraege = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
  expect(eintraege.map((e) => [e.art, e.id, e.titel])).toEqual([["lernziel", weg.id, "die Filtration erklären"]]);

  // Ein neues Lernziel bekommt nicht die Nummer des gelöschten, sonst scheiterte das Wiederherstellen.
  const neu = (await anlegen(cookie, themaId, "die Rückresorption erklären")).find((l) => l.id !== weg.id);
  expect(neu?.kurznummer).not.toBe(weg.kurznummer);

  expect((await u.anfrage(`/api/papierkorb/lernziel/${weg.id}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
  expect((await lernziele(cookie, themaId)).map((l) => l.id).sort()).toEqual([weg.id, neu?.id].sort());
});

test("das Aufräumen löscht ein Lernziel nach 30 Tagen endgültig", async () => {
  const cookie = await personAnmelden(u, "noa");
  const themaId = await themaAnlegen(u, cookie, "Leber");
  const [weg] = await anlegen(cookie, themaId, "die Gallebildung erklären");
  if (!weg) throw new Error("kein Lernziel");
  await u.anfrage(`/api/lernziele/${weg.id}`, { cookie, methode: "DELETE" });

  await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });

  expect((await u.anfrage("/api/papierkorb", { cookie }).then((r) => r.json())) as unknown[]).toEqual([]);
  expect((await u.anfrage(`/api/papierkorb/lernziel/${weg.id}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
});
