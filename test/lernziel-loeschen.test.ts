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

test("ein gelöschtes Lernziel gibt seine Kurznummer frei und kommt mit einer freien zurück", async () => {
  const cookie = await personAnmelden(u, "lea");
  const themaId = await themaAnlegen(u, cookie, "Niere");
  await anlegen(cookie, themaId, "eins");
  await anlegen(cookie, themaId, "zwei");
  const [eins, zwei, drei] = await anlegen(cookie, themaId, "drei");
  if (!eins || !zwei || !drei) throw new Error("kein Lernziel");

  for (const l of [eins, zwei]) expect((await u.anfrage(`/api/lernziele/${l.id}`, { cookie, methode: "DELETE" })).status).toBe(204);
  const eintraege = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
  expect(eintraege.map((e) => e.titel).sort()).toEqual(["eins", "zwei"]);

  // Ticket 757: L3 bleibt, die neuen füllen zuerst die Lücken. Eine Grundlage zeigt trotz der Lücke auf das richtige Lernziel.
  const neue = ["a", "b", "c"].map((wortlaut, i) => ({ wortlaut, denkstufe: "remember", erkennbarAn: "", grundlagen: i === 2 ? [0] : [] }));
  await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: neue } });
  const nummern = async () => Object.fromEntries((await lernziele(cookie, themaId)).map((l) => [l.wortlaut, l.kurznummer]));
  expect(await nummern()).toEqual({ a: "L1", b: "L2", drei: "L3", c: "L4" });
  const da = await lernziele(cookie, themaId);
  expect(da.find((l) => l.wortlaut === "c")?.grundlagen).toEqual([da.find((l) => l.wortlaut === "a")?.id]);

  expect((await u.anfrage(`/api/papierkorb/lernziel/${eins.id}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
  expect(await nummern()).toEqual({ a: "L1", b: "L2", drei: "L3", c: "L4", eins: "L5" });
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
