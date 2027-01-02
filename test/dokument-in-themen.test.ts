import { afterAll, beforeAll, expect, test } from "vitest";
import { dokumentMitOrtSchema, dokumentSchema, lernzielListeSchema, papierkorbEintragSchema, sessionSchema, themaUmfangSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 759, ADR 0018: Ein Dokument gehört zu mehreren Themen. Löschen in einem lässt es in den anderen stehen, erst im
// letzten kommt es in den Papierkorb.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function dokumente(cookie: string, themaId: string) {
  return dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie })).json());
}
const namen = async (cookie: string, ...themen: string[]) =>
  Promise.all(themen.map(async (id) => (await dokumente(cookie, id)).map((d) => d.dateiname)));
const papierkorb = async (cookie: string) =>
  papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json()).map((e) => e.titel);
async function ok(antwort: Promise<Response>) {
  expect((await antwort).ok).toBe(true);
}
const geben = (cookie: string, id: string, themaId: string) => u.anfrage(`/api/dokumente/${id}`, { cookie, methode: "PATCH", body: { themaId } });
const loeschen = (cookie: string, id: string, themaId: string) => u.anfrage(`/api/dokumente/${id}?themaId=${themaId}`, { cookie, methode: "DELETE" });
const themaLoeschen = (cookie: string, id: string, mit: boolean) =>
  u.anfrage(`/api/themen/${id}`, { cookie, methode: "DELETE", body: { sessions: true, dokumente: mit, notizen: false } });
const zurueck = (cookie: string, art: string, id: string) => u.anfrage(`/api/papierkorb/${art}/${id}/wiederherstellen`, { cookie, body: {} });

/** Zwei Themen mit einem gemeinsamen Dokument, im ersten dazu eines, das nur dort steht. */
async function geteilt(name: string) {
  const cookie = await personAnmelden(u, name);
  const [a, b] = [await themaAnlegen(u, cookie, "Herz"), await themaAnlegen(u, cookie, "Niere")];
  const pdf = async (datei: string) =>
    dokumentSchema.parse(await (await hochladen(u, cookie, a, { name: datei, daten: pdfBauen([{ zeilen: [datei] }]) })).json()).id;
  const [beide, nurA] = [await pdf("beide.pdf"), await pdf("nur.pdf")];
  await ok(geben(cookie, beide, b));
  return { cookie, a, b, beide, nurA };
}

test("ein Dokument steht in zwei Themen und verlässt beim Löschen nur das eine", async () => {
  const { cookie, a, b, beide } = await geteilt("mara");
  await ok(geben(cookie, beide, b)); // ein zweites Mal ändert nichts
  expect(await namen(cookie, a, b)).toEqual([["beide.pdf", "nur.pdf"], ["beide.pdf"]]);
  expect((await dokumente(cookie, b))[0]).toMatchObject({ themaId: b, auchIn: ["Herz"] });

  await ok(loeschen(cookie, beide, a));
  expect(await namen(cookie, a, b)).toEqual([["nur.pdf"], ["beide.pdf"]]);
  expect(await papierkorb(cookie)).toEqual([]);
  await ok(loeschen(cookie, beide, b));
  expect(await namen(cookie, a, b)).toEqual([["nur.pdf"], []]);
  expect(await papierkorb(cookie)).toEqual(["beide.pdf"]);
  await ok(zurueck(cookie, "dokument", beide));
  expect(await namen(cookie, a, b)).toEqual([["nur.pdf"], ["beide.pdf"]]);
});

test("ein fremdes Thema bekommt das Dokument nicht", async () => {
  const { beide } = await geteilt("lea");
  const fremd = await personAnmelden(u, "tom");
  expect((await geben(fremd, beide, await themaAnlegen(u, fremd, "Lunge"))).status).toBe(404);
});

test.each([true, false])("ein Thema löschen lässt das geteilte Dokument im anderen, Dokumente mitgelöscht: %s", async (mit) => {
  const { cookie, a, b } = await geteilt(mit ? "nora" : "nils");
  const umfang = themaUmfangSchema.parse(await (await u.anfrage(`/api/themen/${a}/umfang`, { cookie })).json());
  expect(umfang).toMatchObject({ dokumente: 1, geteilteDokumente: 1 });
  await ok(themaLoeschen(cookie, a, mit));
  expect(await namen(cookie, b)).toEqual([["beide.pdf"]]);
  await ok(zurueck(cookie, "thema", a));
  expect(await namen(cookie, a, b)).toEqual([mit ? ["beide.pdf", "nur.pdf"] : ["beide.pdf"], ["beide.pdf"]]);
});

test("sind beide Themen gelöscht, kommt das Dokument mit dem ersten, das zurückkommt", async () => {
  const { cookie, a, b } = await geteilt("ida");
  await ok(themaLoeschen(cookie, a, true));
  await ok(themaLoeschen(cookie, b, true));
  await ok(zurueck(cookie, "thema", a));
  expect(await namen(cookie, a)).toEqual([["beide.pdf", "nur.pdf"]]);
  await ok(u.anfrage("/api/papierkorb", { cookie, methode: "DELETE" }));
  expect(await namen(cookie, a)).toEqual([["beide.pdf", "nur.pdf"]]);
});

test("zieht eine Session um, bleibt das geteilte Dokument in seinen Themen und im Material", async () => {
  const { cookie, a, b, beide, nurA } = await geteilt("finn");
  const c = await themaAnlegen(u, cookie, "Lunge");
  const ziel = { wortlaut: "Vorlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] };
  const [l] = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${a}/lernziele`, { cookie, body: { lernziele: [ziel] } })).json());
  const s = sessionSchema.parse(
    await (await u.anfrage("/api/sessions", { cookie, body: { themaId: a, lernzielIds: [l?.id], dokumentIds: [beide, nurA], schwerpunkt: "Vorlast" } })).json(),
  );
  await ok(u.anfrage(`/api/sessions/${s.id}`, { cookie, methode: "PATCH", body: { themaId: c, bestaetigt: true } }));
  expect(await namen(cookie, a, b, c)).toEqual([["beide.pdf"], ["beide.pdf"], ["nur.pdf"]]);
  const danach = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${s.id}`, { cookie })).json());
  expect(danach.dokumentIds.toSorted()).toEqual([beide, nurA].toSorted());
});

// Ticket 760: "Bereits in Turned" in "Neue Session".
test("eine neue Session liest Dokumente aus anderen Themen, sie bleiben dort; eines ohne Thema geht ins Thema der Session", async () => {
  const { cookie, a, b, beide, nurA } = await geteilt("olga");
  const c = await themaAnlegen(u, cookie, "Lunge");
  const lose = dokumentSchema.parse(await (await hochladen(u, cookie, null, { name: "lose.pdf", daten: pdfBauen([{ zeilen: ["lose"] }]) })).json()).id;
  const liste = dokumentMitOrtSchema.array().parse(await (await u.anfrage("/api/dokumente/eingelesen", { cookie })).json());
  expect(liste.map((d) => [d.dateiname, d.ort])).toEqual([["lose.pdf", ""], ["nur.pdf", "Herz"], ["beide.pdf", "Herz, Niere"]]);

  const ziel = { wortlaut: "Vorlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] };
  const [l] = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${c}/lernziele`, { cookie, body: { lernziele: [ziel] } })).json());
  const s = sessionSchema.parse(
    await (await u.anfrage("/api/sessions", { cookie, body: { themaId: c, lernzielIds: [l?.id], dokumentIds: [nurA, lose], schwerpunkt: "Vorlast" } })).json(),
  );
  expect(s.dokumentIds.toSorted()).toEqual([nurA, lose].toSorted());
  expect(await namen(cookie, a, b, c)).toEqual([["beide.pdf", "nur.pdf"], ["beide.pdf"], ["lose.pdf"]]);
  const ohne = await u.anfrage("/api/sessions", { cookie, body: { themaId: null, lernzielIds: [], dokumentIds: [beide], schwerpunkt: "Vorlast", neueLernziele: [ziel] } });
  expect(ohne.status).toBe(201);
  expect(await namen(cookie, a, b)).toEqual([["beide.pdf", "nur.pdf"], ["beide.pdf"]]);
});
