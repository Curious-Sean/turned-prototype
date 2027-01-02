import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dokumentSchema, karteikarteSchema, lernzielListeSchema, sessionSchema, sessionUmzugSchema, themenplanSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 221 (02-datenmodell.md, Regel "Session in ein anderes Thema"): Die Lernziele einer Session gehen mit ihr in das
// andere Thema. Nutzt sie auch eine andere Session, bleiben sie, und das andere Thema bekommt eine Kopie mit dem Stand.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function lesen(sql: string): Promise<unknown[]> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await c.end();
  }
}

const ziel = (wortlaut: string, grundlagen: number[] = []) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "", grundlagen });

async function lernziele(cookie: string, themaId: string) {
  return lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
}
async function zieleAnlegen(cookie: string, themaId: string, liste: ReturnType<typeof ziel>[]) {
  return lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: liste } })).json());
}
async function starten(cookie: string, themaId: string | null, name: string, lernzielIds: string[], dokumentIds: string[] = []) {
  const antwort = await u.anfrage("/api/sessions", { cookie, body: { themaId, lernzielIds, dokumentIds, schwerpunkt: name } });
  return sessionSchema.parse(await antwort.json()).id;
}
const session = async (cookie: string, id: string) => sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
const vorschau = async (cookie: string, id: string) => sessionUmzugSchema.parse(await (await u.anfrage(`/api/sessions/${id}/umzug`, { cookie })).json());
const umziehen = (cookie: string, id: string, body: object) => u.anfrage(`/api/sessions/${id}`, { cookie, methode: "PATCH", body });
async function plan(cookie: string, themaId: string) {
  const { schritte, pfeile } = themenplanSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie })).json());
  return { schritte, pfeile };
}
async function dokumente(cookie: string, themaId: string) {
  return dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie })).json()).map((d) => d.id);
}

test("Lernziele der Session gehen mit ihrem Stand, geteilte bleiben und stehen als Kopie im neuen Thema", async () => {
  const cookie = await personAnmelden(u, "mara");
  const [alt, neu] = [await themaAnlegen(u, cookie, "Herz"), await themaAnlegen(u, cookie, "Niere")];
  const [eigen, geteilt, fremd] = await zieleAnlegen(cookie, alt, [ziel("Nachlast"), ziel("Vorlast", [0]), ziel("Klappen", [0])]);
  const [schon] = await zieleAnlegen(cookie, neu, [ziel("Filtration")]);
  if (!eigen || !geteilt || !fremd || !schon) throw new Error("Lernziele fehlen");
  for (const z of [eigen, geteilt]) await u.anfrage(`/api/lernziele/${z.id}`, { cookie, methode: "PATCH", body: { selbst: true } });
  const pdf = async (name: string) =>
    dokumentSchema.parse(await (await hochladen(u, cookie, alt, { name, daten: pdfBauen([{ zeilen: [name] }]) })).json()).id;
  const [nurHier, beide] = [await pdf("nur.pdf"), await pdf("beide.pdf")];
  const gezogen = await starten(cookie, alt, "Druck im Herz", [eigen.id, geteilt.id], [nurHier, beide]);
  const andere = await starten(cookie, alt, "Klappenfehler", [geteilt.id, fremd.id], [beide]);

  expect(await vorschau(cookie, gezogen)).toEqual({
    wandern: [{ kurznummer: "L1", wortlaut: "Nachlast" }],
    bleiben: [{ kurznummer: "L2", wortlaut: "Vorlast", sessions: [{ name: "Klappenfehler", imPapierkorb: false }] }],
    dokumente: ["nur.pdf"],
    pfeile: 2,
  });
  // Ohne Bestätigung ändert sich nichts.
  expect((await umziehen(cookie, gezogen, { themaId: neu })).status).toBe(409);
  expect((await lernziele(cookie, alt)).map((l) => l.id)).toEqual([eigen.id, geteilt.id, fremd.id]);

  expect((await umziehen(cookie, gezogen, { themaId: neu, bestaetigt: true })).status).toBe(200);

  expect((await lernziele(cookie, alt)).map((l) => [l.id, l.stand])).toEqual([[geteilt.id, "selbst"], [fremd.id, "open"]]);
  const dort = await lernziele(cookie, neu);
  expect(dort.map((l) => [l.kurznummer, l.wortlaut, l.stand])).toEqual([
    ["L1", "Filtration", "open"],
    ["L2", "Vorlast", "selbst"],
    ["L3", "Nachlast", "selbst"],
  ]);
  const kopie = dort.find((l) => l.wortlaut === "Vorlast")?.id ?? "";
  expect(kopie).not.toBe(geteilt.id);
  expect(await session(cookie, gezogen)).toMatchObject({ themaId: neu, lernzielIds: [kopie, eigen.id] });
  expect((await session(cookie, andere)).lernzielIds).toEqual([geteilt.id, fremd.id]);
  // Beide Pläne: Pfeile über die Grenze der Themen fallen weg, der zwischen den mitgenommenen bleibt.
  expect(await plan(cookie, alt)).toEqual({ schritte: { [geteilt.id]: 1, [fremd.id]: 2 }, pfeile: [] });
  expect((await plan(cookie, neu)).pfeile).toEqual([{ von: eigen.id, nach: kopie }]);
  expect([await dokumente(cookie, alt), await dokumente(cookie, neu)]).toEqual([[beide], [nurHier]]);
  expect((await session(cookie, gezogen)).dokumentIds.sort()).toEqual([nurHier, beide].sort());
});

test("eine gesetzte Reihenfolge geht mit und schliesst an die des neuen Themas an", async () => {
  const cookie = await personAnmelden(u, "nils");
  const [alt, neu] = [await themaAnlegen(u, cookie, "Herz"), await themaAnlegen(u, cookie, "Niere")];
  const [a, b, c] = await zieleAnlegen(cookie, alt, [ziel("A"), ziel("B"), ziel("C")]);
  const [x] = await zieleAnlegen(cookie, neu, [ziel("X")]);
  if (!a || !b || !c || !x) throw new Error("Lernziele fehlen");
  const gesetzt = { schritte: { [a.id]: 3, [b.id]: 1, [c.id]: 2 }, pfeile: [] };
  expect((await u.anfrage(`/api/themen/${alt}/lernzielplan`, { cookie, methode: "PUT", body: gesetzt })).ok).toBe(true);
  const id = await starten(cookie, alt, "S", [a.id, b.id]);

  expect((await umziehen(cookie, id, { themaId: neu, bestaetigt: true })).status).toBe(200);

  expect((await plan(cookie, alt)).schritte).toEqual({ [c.id]: 1 });
  expect((await plan(cookie, neu)).schritte).toEqual({ [x.id]: 1, [b.id]: 2, [a.id]: 3 });
});

test("eine Session im Papierkorb zählt als andere Session, Versuche, Karten und Konzepte folgen der gezogenen", async () => {
  const cookie = await personAnmelden(u, "olga");
  const [alt, neu] = [await themaAnlegen(u, cookie, "Herz"), await themaAnlegen(u, cookie, "Niere")];
  const [z] = await zieleAnlegen(cookie, alt, [ziel("Vorlast")]);
  if (!z) throw new Error("Lernziel fehlt");
  const gezogen = await starten(cookie, alt, "Bleibt", [z.id]);
  const weg = await starten(cookie, alt, "Geht weg", [z.id]);
  expect((await u.anfrage(`/api/sessions/${weg}`, { cookie, methode: "DELETE", body: {} })).status).toBe(204);
  // Versuche entstehen sonst nur mit Turny. Je ein Versuch pro Session zum Konzept "Druck", im neuen Thema gibt es es schon.
  await u.alsVerwaltung(
    `WITH p AS (SELECT person_id FROM session WHERE id = '${gezogen}'),
      k AS (INSERT INTO konzept (person_id, thema_id, name, stand) SELECT person_id, '${alt}', n, 'wrong' FROM p, unnest(ARRAY['Druck','Wand']) n RETURNING id, name),
      d AS (INSERT INTO konzept (person_id, thema_id, name, stand) SELECT person_id, '${neu}', 'Druck', 'hinted' FROM p),
      v AS (INSERT INTO versuch (person_id, session_id, lernziel_id, art, frage) SELECT person_id, s::uuid, '${z.id}', 'lernzielfrage', s FROM p, unnest(ARRAY['${gezogen}','${weg}']) s RETURNING id, session_id),
      b AS (INSERT INTO bewertungspunkt (person_id, versuch_id, nr, wortlaut, pruefergebnis, konzept_id)
        SELECT p.person_id, v.id, row_number() OVER (PARTITION BY v.id), k.name, 'gestuetzt', k.id FROM p, v, k WHERE k.name = 'Druck' OR v.session_id = '${gezogen}')
      INSERT INTO karteikarte (person_id, lernziel_id, session_id, frage, antwort, faellig, fsrs)
        SELECT person_id, '${z.id}', s, f, 'A', now(), '{}' FROM p, (VALUES ('${gezogen}'::uuid, 'aus der Session'), (NULL, 'ohne Session')) w(s, f)`,
  );

  expect((await vorschau(cookie, gezogen)).bleiben).toEqual([
    { kurznummer: "L1", wortlaut: "Vorlast", sessions: [{ name: "Geht weg", imPapierkorb: true }] },
  ]);
  expect((await umziehen(cookie, gezogen, { themaId: neu, bestaetigt: true })).status).toBe(200);

  const karten = async (themaId: string) =>
    karteikarteSchema.array().parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json()).map((k) => k.frage);
  expect([await karten(alt), await karten(neu)]).toEqual([["ohne Session"], ["aus der Session"]]);
  const zeilen = await lesen(
    `SELECT v.session_id = '${gezogen}' AS gezogen, v.lernziel_id = '${z.id}' AS altes_ziel, k.name, k.thema_id = '${neu}' AS neu
     FROM bewertungspunkt b JOIN versuch v ON v.id = b.versuch_id JOIN konzept k ON k.id = b.konzept_id
     WHERE v.session_id IN ('${gezogen}', '${weg}') ORDER BY 1, 3`,
  );
  expect(zeilen).toEqual([
    { gezogen: false, altes_ziel: true, name: "Druck", neu: false },
    { gezogen: true, altes_ziel: false, name: "Druck", neu: true },
    { gezogen: true, altes_ziel: false, name: "Wand", neu: true },
  ]);
});

test("niemand zieht eine Session in ein fremdes Thema oder die Session einer anderen Person", async () => {
  const [cookie, tom] = [await personAnmelden(u, "pia"), await personAnmelden(u, "tom")];
  const [alt, fremd] = [await themaAnlegen(u, cookie), await themaAnlegen(u, tom)];
  const [z] = await zieleAnlegen(cookie, alt, [ziel("Vorlast")]);
  const id = await starten(cookie, alt, "S", [z?.id ?? ""]);
  expect((await umziehen(cookie, id, { themaId: fremd, bestaetigt: true })).status).toBe(404);
  expect((await umziehen(tom, id, { themaId: fremd, bestaetigt: true })).status).toBe(404);
  expect((await u.anfrage(`/api/sessions/${id}/umzug`, { cookie: tom })).status).toBe(404);
});

// Ticket 268, ADR 0011: Auf der obersten Ebene liegt die Session ohne Thema und behält ihre Lernziele samt Stand. Zurück
// in einem Thema gehen sie ins Thema.
test("eine Session geht mit ihren Lernzielen auf die oberste Ebene, geteilte bleiben im Thema", async () => {
  const cookie = await personAnmelden(u, "rosa");
  const alt = await themaAnlegen(u, cookie, "Herz");
  const [eigen, geteilt, fremd] = await zieleAnlegen(cookie, alt, [ziel("Nachlast"), ziel("Vorlast", [0]), ziel("Klappen", [0])]);
  if (!eigen || !geteilt || !fremd) throw new Error("Lernziele fehlen");
  for (const z of [eigen, geteilt]) await u.anfrage(`/api/lernziele/${z.id}`, { cookie, methode: "PATCH", body: { selbst: true } });
  const pdf = async (name: string) =>
    dokumentSchema.parse(await (await hochladen(u, cookie, alt, { name, daten: pdfBauen([{ zeilen: [name] }]) })).json()).id;
  const [nurHier, beide] = [await pdf("nur.pdf"), await pdf("beide.pdf")];
  const gezogen = await starten(cookie, alt, "Druck im Herz", [eigen.id, geteilt.id], [nurHier, beide]);
  await starten(cookie, alt, "Klappenfehler", [geteilt.id, fremd.id], [beide]);

  expect(await vorschau(cookie, gezogen)).toEqual({
    wandern: [{ kurznummer: "L1", wortlaut: "Nachlast" }],
    bleiben: [{ kurznummer: "L2", wortlaut: "Vorlast", sessions: [{ name: "Klappenfehler", imPapierkorb: false }] }],
    dokumente: ["nur.pdf"],
    pfeile: 2,
  });
  expect((await umziehen(cookie, gezogen, { themaId: null })).status).toBe(409);
  expect((await umziehen(cookie, gezogen, { themaId: null, bestaetigt: true })).status).toBe(200);

  expect((await lernziele(cookie, alt)).map((l) => [l.id, l.stand])).toEqual([[geteilt.id, "selbst"], [fremd.id, "open"]]);
  expect(await plan(cookie, alt)).toMatchObject({ pfeile: [] });
  const eigene = (await lesen(
    `SELECT id, nr, wortlaut, stand FROM lernziel WHERE session_id = '${gezogen}' AND thema_id IS NULL ORDER BY nr`,
  )) as { id: string }[];
  expect(eigene).toMatchObject([
    { nr: 1, wortlaut: "Nachlast", stand: "selbst" },
    { nr: 2, wortlaut: "Vorlast", stand: "selbst" },
  ]);
  // Ticket 750: Der Pfeil zwischen den beiden gehört jetzt der Session, auch mit der Kopie. Der zu "Klappen" fällt weg.
  expect(await lesen(`SELECT lernziel_pfeile AS p FROM session WHERE id = '${gezogen}'`)).toEqual([{ p: [{ von: eigen.id, nach: eigene[1]?.id }] }]);
  const s = await session(cookie, gezogen);
  expect(s.themaId).toBeNull();
  expect([...s.lernzielIds].sort()).toEqual(eigene.map((z) => z.id).sort());
  expect(await dokumente(cookie, alt)).toEqual([beide]);
  expect(await lesen(`SELECT id FROM dokument WHERE session_id = '${gezogen}'`)).toEqual([{ id: nurHier }]);
});

test("eine Session ohne Thema bringt ihre Lernziele und Konzepte ins Thema mit", async () => {
  const cookie = await personAnmelden(u, "sven");
  const neu = await themaAnlegen(u, cookie, "Niere");
  const [x] = await zieleAnlegen(cookie, neu, [ziel("X")]);
  const antwort = await u.anfrage("/api/sessions", {
    cookie,
    body: { themaId: null, schwerpunkt: "frei", neueLernziele: [ziel("A"), ziel("B", [0])] },
  });
  const gezogen = sessionSchema.parse(await antwort.json()).id;
  await u.alsVerwaltung(
    `WITH p AS (SELECT person_id FROM session WHERE id = '${gezogen}'),
      k AS (INSERT INTO konzept (person_id, session_id, name, stand) SELECT person_id, '${gezogen}', n, 'wrong' FROM p, unnest(ARRAY['Druck','Wand']) n RETURNING id, name),
      d AS (INSERT INTO konzept (person_id, thema_id, name, stand) SELECT person_id, '${neu}', 'Druck', 'hinted' FROM p),
      v AS (INSERT INTO versuch (person_id, session_id, art, frage) SELECT person_id, '${gezogen}', 'lernzielfrage', 'F' FROM p RETURNING id)
      INSERT INTO bewertungspunkt (person_id, versuch_id, nr, wortlaut, pruefergebnis, konzept_id)
        SELECT p.person_id, v.id, row_number() OVER (), k.name, 'gestuetzt', k.id FROM p, v, k`,
  );

  expect(await vorschau(cookie, gezogen)).toEqual({
    wandern: [
      { kurznummer: "L1", wortlaut: "A" },
      { kurznummer: "L2", wortlaut: "B" },
    ],
    bleiben: [],
    dokumente: [],
    pfeile: 0,
  });
  expect((await umziehen(cookie, gezogen, { themaId: neu, bestaetigt: true })).status).toBe(200);

  expect((await lernziele(cookie, neu)).map((l) => [l.kurznummer, l.wortlaut])).toEqual([
    ["L1", "X"],
    ["L2", "B"],
    ["L3", "A"],
  ]);
  // Ticket 737: Der Pfeil von A zu B geht mit, A steht darum vor B.
  const [, b, a] = await lernziele(cookie, neu);
  expect(b?.grundlagen).toEqual([a?.id]);
  expect(await lesen(`SELECT count(*)::int AS n FROM lernziel WHERE session_id = '${gezogen}'`)).toEqual([{ n: 0 }]);
  expect(
    await lesen(
      `SELECT k.name, k.stand FROM bewertungspunkt b JOIN konzept k ON k.id = b.konzept_id
       WHERE k.thema_id = '${neu}' ORDER BY 1`,
    ),
  ).toEqual([
    { name: "Druck", stand: "hinted" },
    { name: "Wand", stand: "wrong" },
  ]);
  expect(await lesen(`SELECT count(*)::int AS n FROM konzept WHERE session_id = '${gezogen}'`)).toEqual([{ n: 0 }]);

  // Und wieder hinaus: Die Lernziele gehören wieder der Session, mit ihren Kurznummern.
  expect((await umziehen(cookie, gezogen, { themaId: null, bestaetigt: true })).status).toBe(200);
  expect((await lernziele(cookie, neu)).map((l) => l.id)).toEqual([x?.id]);
  expect(await lesen(`SELECT nr, wortlaut FROM lernziel WHERE session_id = '${gezogen}' ORDER BY nr`)).toEqual([
    { nr: 2, wortlaut: "B" },
    { nr: 3, wortlaut: "A" },
  ]);
  expect(await lesen(`SELECT lernziel_pfeile AS p FROM session WHERE id = '${gezogen}'`)).toEqual([{ p: [{ von: a?.id, nach: b?.id }] }]);
});

test("Ticket 340: Session geht aus dem Thema in einen Ordner, ins Thema wieder hinaus und mit dem Ordner in den Papierkorb", async () => {
  const cookie = await personAnmelden(u, "ordnerperson");
  const thema = await themaAnlegen(u, cookie, "Lunge");
  const [a] = await zieleAnlegen(cookie, thema, [ziel("Atemmechanik")]);
  if (!a) throw new Error("Lernziel fehlt");
  const gezogen = await starten(cookie, thema, "Atmen", [a.id]);
  const ordnerId = ((await (await u.anfrage("/api/ordner", { cookie, body: { name: "Semester" } })).json()) as { id: string }).id;
  const ort = async () => (await lesen(`SELECT thema_id, ordner_id FROM session WHERE id = '${gezogen}'`))[0];

  // Aus dem Thema nur nach Bestätigung, danach ohne Thema im Ordner.
  expect((await umziehen(cookie, gezogen, { themaId: null, ordnerId })).status).toBe(409);
  expect((await umziehen(cookie, gezogen, { themaId: null, ordnerId, bestaetigt: true })).status).toBe(200);
  expect(await ort()).toEqual({ thema_id: null, ordner_id: ordnerId });
  // Ins Thema verlässt sie den Ordner.
  expect((await umziehen(cookie, gezogen, { themaId: thema, bestaetigt: true })).status).toBe(200);
  expect(await ort()).toEqual({ thema_id: thema, ordner_id: null });
  expect((await umziehen(cookie, gezogen, { themaId: null, ordnerId, bestaetigt: true })).status).toBe(200);

  // Mit dem Ordner in den Papierkorb und mit ihm zurück.
  expect((await u.anfrage(`/api/ordner/${ordnerId}`, { cookie, methode: "DELETE" })).status).toBe(204);
  expect((await u.anfrage(`/api/sessions/${gezogen}`, { cookie })).status).toBe(404);
  expect((await u.anfrage(`/api/papierkorb/ordner/${ordnerId}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
  expect(await ort()).toEqual({ thema_id: null, ordner_id: ordnerId });
});
