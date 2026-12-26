import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentSchema, inhaltEintragSchema, notizKurzSchema, notizSchema, ordnerSchema, sessionSchema } from "../src/shared/schemas";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Was in Ordnern liegt, Ticket 98. Siehe 02-datenmodell.md, "Ordnung": Ein Ordner enthält Unterordner, Themen, eigene
// Notizen und Dokumente. Eigene Notizen liegen in einem Ordner, einem Thema oder unter "Nicht zugeordnet".

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const TEXT = { name: "notizen.txt", daten: "Das EKG misst die elektrische Aktivität des Herzens." };

async function ordnerAnlegen(cookie: string, name: string) {
  return ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name } })).json());
}
async function notizAnlegen(cookie: string) {
  return notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
}
async function notizenLesen(cookie: string) {
  return notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie })).json());
}
const notizVerschieben = (cookie: string, id: string, ort: { ordnerId?: string | null; themaId?: string | null }) =>
  u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: ort });

describe("Eigene Notizen verschieben", () => {
  test("eine Notiz wandert in einen Ordner und zurück unter \"Nicht zugeordnet\"", async () => {
    const cookie = await personAnmelden(u, "nora");
    const ordner = await ordnerAnlegen(cookie, "Vorklinik");
    const notiz = await notizAnlegen(cookie);

    expect((await notizVerschieben(cookie, notiz.id, { ordnerId: ordner.id })).status).toBe(200);
    expect((await notizenLesen(cookie)).map((n) => [n.ordnerId, n.themaId])).toEqual([[ordner.id, null]]);

    expect((await notizVerschieben(cookie, notiz.id, { ordnerId: null })).status).toBe(200);
    expect((await notizenLesen(cookie)).map((n) => [n.ordnerId, n.themaId])).toEqual([[null, null]]);
  });

  test("eine Notiz aus einem Ordner liegt danach im Thema und nicht mehr im Ordner", async () => {
    const cookie = await personAnmelden(u, "tara");
    const ordner = await ordnerAnlegen(cookie, "Vorklinik");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const notiz = await notizAnlegen(cookie);
    await notizVerschieben(cookie, notiz.id, { ordnerId: ordner.id });

    expect((await notizVerschieben(cookie, notiz.id, { themaId })).status).toBe(200);

    expect((await notizenLesen(cookie)).map((n) => [n.ordnerId, n.themaId])).toEqual([[null, themaId]]);
    const gelesen = notizSchema.parse(await (await u.anfrage(`/api/notizen/${notiz.id}`, { cookie })).json());
    expect(gelesen.thema).toEqual({ id: themaId, name: "Herz" });
  });

  test("eine Notiz liegt nie zugleich in Ordner und Thema und nie im Thema einer anderen Person", async () => {
    const olga = await personAnmelden(u, "olga4");
    const paul = await personAnmelden(u, "paul4");
    const fremdesThema = await themaAnlegen(u, olga, "Olgas");
    const ordner = await ordnerAnlegen(paul, "Pauls");
    const eigenesThema = await themaAnlegen(u, paul, "Pauls");
    const notiz = await notizAnlegen(paul);

    expect((await notizVerschieben(paul, notiz.id, { ordnerId: ordner.id, themaId: eigenesThema })).status).toBe(400);
    expect((await notizVerschieben(paul, notiz.id, { themaId: fremdesThema })).status).toBe(404);
    expect((await notizenLesen(paul)).map((n) => [n.ordnerId, n.themaId])).toEqual([[null, null]]);
  });

  test("in einen fremden Ordner geht keine Notiz", async () => {
    const olga = await personAnmelden(u, "olga");
    const paul = await personAnmelden(u, "paul");
    const fremd = await ordnerAnlegen(olga, "Olgas");
    const notiz = await notizAnlegen(paul);

    expect((await notizVerschieben(paul, notiz.id, { ordnerId: fremd.id })).status).toBe(404);
    expect((await notizenLesen(paul)).map((n) => n.ordnerId)).toEqual([null]);
  });
});

async function dokumentHochladen(cookie: string, themaId: string | null = null) {
  const antwort = await hochladen(u, cookie, themaId, TEXT);
  expect(antwort.status).toBe(201);
  return dokumentSchema.parse(await antwort.json());
}
const dokumentVerschieben = (cookie: string, id: string, ordnerId: string | null) =>
  u.anfrage(`/api/dokumente/${id}`, { cookie, methode: "PATCH", body: { ordnerId } });
async function dokumenteInOrdnern(cookie: string) {
  return dokumentSchema.array().parse(await (await u.anfrage("/api/ordner/dokumente", { cookie })).json());
}
async function nichtZugeordnet(cookie: string) {
  return dokumentSchema.array().parse(await (await u.anfrage("/api/dokumente", { cookie })).json());
}

describe("Dokumente verschieben", () => {
  test("ein Dokument unter \"Nicht zugeordnet\" wandert in einen Ordner und zurück", async () => {
    const cookie = await personAnmelden(u, "doro");
    const ordner = await ordnerAnlegen(cookie, "Skripte");
    const dokument = await dokumentHochladen(cookie);

    expect((await dokumentVerschieben(cookie, dokument.id, ordner.id)).status).toBe(200);
    expect((await dokumenteInOrdnern(cookie)).map((d) => [d.id, d.ordnerId])).toEqual([[dokument.id, ordner.id]]);
    expect(await nichtZugeordnet(cookie)).toEqual([]);

    expect((await dokumentVerschieben(cookie, dokument.id, null)).status).toBe(200);
    expect(await dokumenteInOrdnern(cookie)).toEqual([]);
    expect((await nichtZugeordnet(cookie)).map((d) => d.id)).toEqual([dokument.id]);
  });

  test("ein Dokument lässt sich aus dem Thema in den Ordner zurücklegen, solange keine Session es nutzt (Ticket 251)", async () => {
    const cookie = await personAnmelden(u, "undine");
    const ordner = await ordnerAnlegen(cookie, "Skripte");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const dokument = await dokumentHochladen(cookie, themaId);

    expect((await dokumentVerschieben(cookie, dokument.id, ordner.id)).status).toBe(200);
    expect((await dokumenteInOrdnern(cookie)).map((d) => [d.id, d.ordnerId, d.themaId])).toEqual([[dokument.id, ordner.id, null]]);
  });

  test("das Dokument eines Themas bleibt im Thema, sobald eine Session es nutzt, ein fremder Ordner nimmt keines auf", async () => {
    const olga = await personAnmelden(u, "olga3");
    const paul = await personAnmelden(u, "paul3");
    const fremd = await ordnerAnlegen(olga, "Olgas");
    const eigener = await ordnerAnlegen(paul, "Pauls");
    const themaId = await themaAnlegen(u, paul);
    const imThema = await dokumentHochladen(paul, themaId);
    const lernziele = await u.anfrage(`/api/themen/${themaId}/lernziele`, {
      cookie: paul,
      body: { lernziele: [{ wortlaut: "das EKG beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
    });
    const lernzielIds = ((await lernziele.json()) as { id: string }[]).map((l) => l.id);
    expect((await u.anfrage("/api/sessions", { cookie: paul, body: { themaId, lernzielIds, dokumentIds: [imThema.id] } })).status).toBe(201);
    const lose = await dokumentHochladen(paul);

    expect((await dokumentVerschieben(paul, imThema.id, eigener.id)).status).toBe(404);
    expect((await dokumentVerschieben(paul, lose.id, fremd.id)).status).toBe(404);
    expect(await dokumenteInOrdnern(paul)).toEqual([]);
  });
});

describe("Dokument in einem Ordner", () => {
  test("gehört keinem Thema, bis die Person es einem Thema hinzufügt; dann liegt es im Thema statt im Ordner", async () => {
    const cookie = await personAnmelden(u, "ida");
    const ordner = await ordnerAnlegen(cookie, "Skripte");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const dokument = await dokumentHochladen(cookie);
    await dokumentVerschieben(cookie, dokument.id, ordner.id);
    const imThema = async () =>
      dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie })).json());
    expect(await imThema()).toEqual([]);

    const antwort = await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie, methode: "PATCH", body: { themaId } });

    expect(antwort.status).toBe(200);
    expect((await imThema()).map((d) => [d.id, d.ordnerId])).toEqual([[dokument.id, null]]);
    expect(await dokumenteInOrdnern(cookie)).toEqual([]);
  });

  test("wird Material einer offenen Session erst, wenn die Person es ihr hinzufügt", async () => {
    const cookie = await personAnmelden(u, "jan");
    const ordner = await ordnerAnlegen(cookie, "Skripte");
    const material = await dokumentHochladen(cookie);
    const start = await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "EKG", dokumentIds: [material.id] } });
    const session = sessionSchema.parse(await start.json());
    const dokument = await dokumentHochladen(cookie);
    await dokumentVerschieben(cookie, dokument.id, ordner.id);
    const materialDerSession = async () =>
      sessionSchema.parse(await (await u.anfrage(`/api/sessions/${session.id}`, { cookie })).json()).dokumentIds;
    expect(await materialDerSession()).toEqual([material.id]);

    const antwort = await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie, methode: "PATCH", body: { sessionId: session.id } });

    expect(antwort.status).toBe(200);
    expect(dokumentSchema.parse(await antwort.json())).toMatchObject({ sessionId: session.id, ordnerId: null });
    expect((await materialDerSession()).toSorted()).toEqual([material.id, dokument.id].toSorted());
    expect(await dokumenteInOrdnern(cookie)).toEqual([]);
  });
});

describe("Inhalte, Quellen", () => {
  test("zeigt ein Dokument im Ordner mit dem Ordner als Ort, eines unter \"Nicht zugeordnet\" ohne Ort", async () => {
    const cookie = await personAnmelden(u, "quentin");
    const ordner = await ordnerAnlegen(cookie, "Vorklinik");
    const lose = dokumentSchema.parse(await (await hochladen(u, cookie, null, TEXT)).json());
    const imOrdner = dokumentSchema.parse(await (await hochladen(u, cookie, null, { ...TEXT, name: "ekg.txt" })).json());
    await u.anfrage(`/api/dokumente/${imOrdner.id}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } });

    const antwort = await u.anfrage("/api/inhalte/quellen", { cookie });
    const quellen = inhaltEintragSchema.array().parse(await antwort.json());
    expect(quellen.map((q) => [q.id, q.ort])).toEqual([
      [imOrdner.id, "Vorklinik"],
      [lose.id, ""],
    ]);
  });
});
