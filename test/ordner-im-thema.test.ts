import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  dokumentSchema,
  inhaltEintragSchema,
  lernzielListeSchema,
  notizKurzSchema,
  notizSchema,
  ordnerSchema,
  papierkorbEintragSchema,
  sessionSchema,
  themenUebersichtSchema,
} from "../src/shared/schemas";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 577 (02-datenmodell.md, Regel "Ordner im Thema"): Ein Thema hat eigene Ordner für Sessions, eigene Notizen und
// Skizzen. Die Datenbank hält eine Zeile nur in einem Ordner desselben Themas.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function sql(text: string, werte: unknown[] = []): Promise<Record<string, unknown>[]> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    return (await c.query<Record<string, unknown>>(text, werte)).rows;
  } finally {
    await c.end();
  }
}

const senden = (cookie: string, methode: string, pfad: string, body?: object) => u.anfrage(pfad, { cookie, methode, body });
const lesen = async (cookie: string, pfad: string): Promise<unknown> => (await u.anfrage(pfad, { cookie })).json();
const uebersicht = async (cookie: string) => themenUebersichtSchema.parse(await lesen(cookie, "/api/themen"));

async function ordnerAnlegen(cookie: string, name: string, themaId: string | null, oberordnerId: string | null = null): Promise<string> {
  return ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name, themaId, oberordnerId } })).json()).id;
}
async function sessionAnlegen(cookie: string, themaId: string | null): Promise<string> {
  const lernziele = [{ wortlaut: "die Vorlast erklären", denkstufe: "understand", erkennbarAn: "" }];
  const ziele = themaId ? lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele } })).json()) : [];
  const antwort = await u.anfrage("/api/sessions", { cookie, body: { themaId, lernzielIds: ziele.map((z) => z.id), schwerpunkt: "Vorlast" } });
  return sessionSchema.parse(await antwort.json()).id;
}
async function notizAnlegen(cookie: string, ort: object): Promise<string> {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  expect((await senden(cookie, "PATCH", `/api/notizen/${id}`, ort)).status).toBe(200);
  return id;
}
/** Thema und Ordner jeder sichtbaren Session, nach id. */
async function sessionOrte(cookie: string) {
  const alle = inhaltEintragSchema.array().parse(await lesen(cookie, "/api/inhalte/sessions"));
  return Object.fromEntries(alle.map((s) => [s.id, [s.themaId, s.ordnerId ?? null]]));
}
async function notizOrte(cookie: string) {
  const alle = notizKurzSchema.array().parse(await lesen(cookie, "/api/notizen"));
  return Object.fromEntries(alle.map((n) => [n.id, [n.themaId, n.ordnerId]]));
}
const papierkorb = async (cookie: string) =>
  papierkorbEintragSchema.array().parse(await lesen(cookie, "/api/papierkorb")).map((e) => [e.art, e.id]);
const ablegen = async (cookie: string, session: string, body: object) => (await senden(cookie, "PATCH", `/api/sessions/${session}`, body)).status;

const zurueckholen = async (cookie: string, art: string, id: string) =>
  (await u.anfrage(`/api/papierkorb/${art}/${id}/wiederherstellen`, { cookie, body: {} })).status;

/** Zwei Themen, im ersten ein Ordner mit Unterordner, darin eine Session und eine Notiz. */
async function aufbau(name: string) {
  const cookie = await personAnmelden(u, name);
  const [herz, niere] = [await themaAnlegen(u, cookie, "Herz"), await themaAnlegen(u, cookie, "Niere")];
  const klinik = await ordnerAnlegen(cookie, "Klinik", herz);
  const woche = await ordnerAnlegen(cookie, "Woche 1", herz, klinik);
  const session = await sessionAnlegen(cookie, herz);
  expect(await ablegen(cookie, session, { themaId: herz, ordnerId: woche })).toBe(200);
  const notiz = await notizAnlegen(cookie, { ordnerId: klinik });
  return { cookie, herz, niere, klinik, woche, session, notiz };
}

describe("Ort", () => {
  test("Ordner eines Themas stehen getrennt, eine Session geht ohne Rückfrage hinein und heraus, die Reihenfolge gilt je Thema", async () => {
    const { cookie, herz, klinik, woche, session, notiz } = await aufbau("ort");
    const frei = await ordnerAnlegen(cookie, "Semester", null);
    expect((await uebersicht(cookie)).ordner.map((o) => o.id)).toEqual([frei]);
    expect((await uebersicht(cookie)).themenOrdner).toEqual([
      { id: klinik, name: "Klinik", oberordnerId: null, themaId: herz },
      { id: woche, name: "Woche 1", oberordnerId: klinik, themaId: herz },
    ]);
    expect(await notizOrte(cookie)).toEqual({ [notiz]: [herz, klinik] });

    expect(await ablegen(cookie, session, { themaId: herz })).toBe(200);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [herz, null] });

    expect((await senden(cookie, "PUT", "/api/ordner/reihenfolge", { ids: [woche, klinik] })).ok).toBe(true);
    expect((await senden(cookie, "PUT", "/api/ordner/reihenfolge", { ids: [frei] })).ok).toBe(true);
    expect((await senden(cookie, "PUT", "/api/ordner/reihenfolge", { ids: [frei, woche, klinik] })).ok).toBe(false);
    expect((await uebersicht(cookie)).themenOrdner?.map((o) => o.id)).toEqual([woche, klinik]);
  });

  test("weder Server noch Datenbank legen etwas in den Ordner eines fremden Themas", async () => {
    const { cookie, herz, niere, klinik, session, notiz } = await aufbau("fremd");
    const frei = await ordnerAnlegen(cookie, "Semester", null);
    const andere = await ordnerAnlegen(cookie, "Labor", niere);
    const ohne = await sessionAnlegen(cookie, null);

    expect(await ablegen(cookie, session, { themaId: herz, ordnerId: andere, bestaetigt: true })).toBe(404);
    expect(await ablegen(cookie, session, { themaId: herz, ordnerId: frei, bestaetigt: true })).toBe(404);
    expect(await ablegen(cookie, ohne, { themaId: null, ordnerId: klinik })).toBe(404);
    expect((await senden(cookie, "PATCH", `/api/themen/${niere}`, { ordnerId: klinik })).status).toBe(404);
    expect((await senden(cookie, "PATCH", `/api/ordner/${andere}`, { oberordnerId: klinik })).status).toBe(404);
    expect((await senden(cookie, "PATCH", `/api/ordner/${andere}`, { oberordnerId: frei })).status).toBe(404);
    expect((await senden(cookie, "POST", "/api/ordner", { name: "X", themaId: niere, oberordnerId: klinik })).status).toBe(404);

    // Auch ohne den Server: Die Verwaltung umgeht Row-Level Security, nicht den Trigger.
    const verstoesse: [string, string[]][] = [
      ["UPDATE session SET ordner_id = $1 WHERE id = $2", [andere, session]],
      ["UPDATE session SET ordner_id = $1 WHERE id = $2", [klinik, ohne]],
      ["UPDATE session SET thema_id = $1 WHERE id = $2", [niere, session]],
      ["UPDATE notiz SET ordner_id = $1 WHERE id = $2", [andere, notiz]],
      ["UPDATE thema SET ordner_id = $1 WHERE id = $2", [klinik, niere]],
      ["UPDATE ordner SET oberordner_id = $1 WHERE id = $2", [andere, klinik]],
    ];
    for (const [text, werte] of verstoesse) await expect(sql(text, werte), text).rejects.toMatchObject({ code: "23503" });
    expect((await sessionOrte(cookie))[session]?.[0]).toBe(herz);
  });

  test("wechselt oder verlässt eine Session ihr Thema, liegt sie nicht mehr im alten Ordner", async () => {
    const { cookie, herz, niere, klinik, session } = await aufbau("wechsel");
    const labor = await ordnerAnlegen(cookie, "Labor", niere);
    expect(await ablegen(cookie, session, { themaId: niere, bestaetigt: true })).toBe(200);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [niere, null] });
    expect(await ablegen(cookie, session, { themaId: herz, ordnerId: klinik, bestaetigt: true })).toBe(200);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [herz, klinik] });
    expect(await ablegen(cookie, session, { themaId: null, bestaetigt: true })).toBe(200);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [null, null] });
    expect(await ablegen(cookie, session, { themaId: niere, ordnerId: labor, bestaetigt: true })).toBe(200);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [niere, labor] });
  });

  test("die Skizze einer Seite liegt in einem Ordner ihres Themas und verlässt ihn mit dem Dokument", async () => {
    const { cookie, herz, niere, klinik } = await aufbau("skizze");
    const labor = await ordnerAnlegen(cookie, "Labor", niere);
    const pdf = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herz"] }]) };
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, herz, pdf)).json()).id;
    const [skizze] = await sql(
      `INSERT INTO skizze (person_id, dokument_id, seite, titel, szene, vorschau, unter_skizzen)
       SELECT person_id, id, 1, 'Klappen', '{}'::jsonb, ''::bytea, true FROM dokument WHERE id = $1 RETURNING id`,
      [dokument],
    );
    const id = String(skizze?.["id"]);
    const ort = async () => ((await lesen(cookie, "/api/skizzen")) as { id: string; ort: { themaId: string; ordnerId: string | null } }[]).find((s) => s.id === id)?.ort;

    expect((await senden(cookie, "PATCH", `/api/skizzen/${id}/ordner`, { ordnerId: labor })).status).toBe(404);
    expect((await senden(cookie, "PATCH", `/api/skizzen/${id}/ordner`, { ordnerId: klinik })).status).toBe(204);
    expect(await ort()).toMatchObject({ themaId: herz, ordnerId: klinik });
    await sql("UPDATE dokument SET thema_id = $1 WHERE id = $2", [niere, dokument]);
    expect(await ort()).toMatchObject({ themaId: niere, ordnerId: null });
  });
});

describe("Papierkorb", () => {
  test("ein Ordner im Thema geht samt Inhalt und kommt in sein Thema zurück", async () => {
    const { cookie, herz, klinik, woche, session, notiz } = await aufbau("korb");
    const vorher = [await sessionOrte(cookie), await notizOrte(cookie), await uebersicht(cookie)];
    expect((await senden(cookie, "DELETE", `/api/ordner/${klinik}`)).status).toBe(204);
    expect(await sessionOrte(cookie)).toEqual({});
    expect(await notizOrte(cookie)).toEqual({});
    expect(await papierkorb(cookie)).toEqual([["ordner", klinik]]);
    expect((await u.anfrage(`/api/papierkorb/ordner/${klinik}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect([await sessionOrte(cookie), await notizOrte(cookie), await uebersicht(cookie)]).toEqual(vorher);
    expect(vorher[0]).toEqual({ [session]: [herz, woche] });
    expect(vorher[1]).toEqual({ [notiz]: [herz, klinik] });
  });

  test("das Thema geht mit seinen Ordnern, behaltene Sessions und Notizen stehen ohne Ordner da", async () => {
    const { cookie, herz, klinik, session, notiz } = await aufbau("behalten");
    expect((await senden(cookie, "DELETE", `/api/themen/${herz}`, { sessions: false, notizen: false })).ok).toBe(true);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [null, null] });
    expect(await notizOrte(cookie)).toEqual({ [notiz]: [null, null] });
    expect((await uebersicht(cookie)).themenOrdner).toEqual([]);
    expect((await u.anfrage(`/api/papierkorb/thema/${herz}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect((await uebersicht(cookie)).themenOrdner?.[0]).toMatchObject({ id: klinik, themaId: herz });
  });

  // Ticket 596, entschieden am 27.12.2026 vom Gründer: "soll nur das zurückkommen, was auch ursprünglich im ordner war".
  test("liegt das Thema noch im Papierkorb, kommt der Ordner mit seinem Inhalt ausserhalb der Themen zurück", async () => {
    const { cookie, herz, niere, klinik, woche, session, notiz } = await aufbau("beides");
    const andererOrdner = await ordnerAnlegen(cookie, "Labor", herz);
    const [andereSession, andereNotiz] = [await sessionAnlegen(cookie, herz), await notizAnlegen(cookie, { ordnerId: andererOrdner })];
    await senden(cookie, "DELETE", `/api/ordner/${klinik}`);
    await senden(cookie, "DELETE", `/api/themen/${herz}`, { sessions: true, notizen: true });
    expect(await zurueckholen(cookie, "ordner", klinik)).toBe(204);

    const draussen = [
      { id: klinik, name: "Klinik", oberordnerId: null },
      { id: woche, name: "Woche 1", oberordnerId: klinik },
    ];
    expect(await uebersicht(cookie)).toMatchObject({ ordner: draussen, themenOrdner: [], themen: [{ id: niere }] });
    expect(await sessionOrte(cookie)).toEqual({ [session]: [null, woche] });
    expect(await notizOrte(cookie)).toEqual({ [notiz]: [null, klinik] });
    expect(await papierkorb(cookie)).toEqual([["thema", herz]]);

    // Das Thema kommt später ohne den Ordner zurück, nichts steht doppelt.
    expect(await zurueckholen(cookie, "thema", herz)).toBe(204);
    const danach = await uebersicht(cookie);
    expect(danach.ordner).toEqual(draussen);
    expect(danach.themenOrdner?.map((o) => o.id)).toEqual([andererOrdner]);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [null, woche], [andereSession]: [herz, null] });
    expect(await notizOrte(cookie)).toEqual({ [notiz]: [null, klinik], [andereNotiz]: [herz, andererOrdner] });
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("was die Person vorher einzeln aus dem Ordner löschte, bleibt im Papierkorb und kommt danach sichtbar ins Thema zurück", async () => {
    const { cookie, herz, klinik, woche, session, notiz } = await aufbau("einzeln");
    const bleibt = await notizAnlegen(cookie, { ordnerId: klinik });
    await senden(cookie, "DELETE", `/api/notizen/${notiz}`);
    await senden(cookie, "DELETE", `/api/ordner/${woche}`);
    await senden(cookie, "DELETE", `/api/ordner/${klinik}`);
    await senden(cookie, "DELETE", `/api/themen/${herz}`, { sessions: true, notizen: true });
    expect(await zurueckholen(cookie, "ordner", klinik)).toBe(204);

    expect((await uebersicht(cookie)).ordner.map((o) => o.id)).toEqual([klinik]);
    expect(await notizOrte(cookie)).toEqual({ [bleibt]: [null, klinik] });
    expect(await sessionOrte(cookie)).toEqual({});
    expect((await papierkorb(cookie)).toSorted()).toEqual([["notiz", notiz], ["ordner", woche], ["thema", herz]].toSorted());

    for (const [art, id] of [["thema", herz], ["notiz", notiz], ["ordner", woche]] as const) expect(await zurueckholen(cookie, art, id)).toBe(204);
    expect(await notizOrte(cookie)).toEqual({ [bleibt]: [null, klinik], [notiz]: [herz, null] });
    expect((await uebersicht(cookie)).themenOrdner).toEqual([{ id: woche, name: "Woche 1", oberordnerId: null, themaId: herz }]);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [herz, woche] });
  });

  test("mit einem gewöhnlichen Ordner gehen Versuche und Mitschrift einer Session ohne Thema und kommen mit ihm zurück", async () => {
    const cookie = await personAnmelden(u, "versuche");
    const ordner = await ordnerAnlegen(cookie, "Semester", null);
    const session = await sessionAnlegen(cookie, null);
    expect(await ablegen(cookie, session, { themaId: null, ordnerId: ordner })).toBe(200);
    await sql("INSERT INTO versuch (person_id, session_id, art, frage) SELECT person_id, id, 'lernzielfrage', 'F' FROM session WHERE id = $1", [session]);
    await sql("INSERT INTO mitschrift (person_id, session_id) SELECT person_id, id FROM session WHERE id = $1", [session]);
    const mitgegangen = async () =>
      (
        await sql(
          `SELECT geloescht_mit, geloescht_am IS NOT NULL AS weg FROM versuch WHERE session_id = $1
           UNION ALL SELECT geloescht_mit, geloescht_am IS NOT NULL FROM mitschrift WHERE session_id = $1`,
          [session],
        )
      ).map((z) => [z["geloescht_mit"], z["weg"]]);

    await senden(cookie, "DELETE", `/api/ordner/${ordner}`);
    expect(await mitgegangen()).toEqual([[ordner, true], [ordner, true]]);
    expect(await zurueckholen(cookie, "ordner", ordner)).toBe(204);
    expect(await mitgegangen()).toEqual([[null, false], [null, false]]);
  });

  test("nach 30 Tagen löscht der Dienst Thema und Ordner endgültig, die behaltene Session bleibt", async () => {
    const { cookie, herz, session } = await aufbau("frist");
    await senden(cookie, "DELETE", `/api/themen/${herz}`, { sessions: false, notizen: true });
    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000) });
    expect(await sql("SELECT id FROM ordner WHERE thema_id = $1", [herz])).toEqual([]);
    expect(await sessionOrte(cookie)).toEqual({ [session]: [null, null] });
  });

  test("das Konto lässt sich mit gefüllten Ordnern im Thema löschen", async () => {
    const { herz } = await aufbau("weg");
    await sql("DELETE FROM person WHERE id = (SELECT person_id FROM thema WHERE id = $1)", [herz]);
    expect(await sql("SELECT id FROM ordner WHERE thema_id = $1", [herz])).toEqual([]);
  });
});
