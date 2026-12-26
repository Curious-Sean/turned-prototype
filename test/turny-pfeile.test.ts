import pg from "pg";
import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { lernzielListeSchema, sessionPfeileSchema, sessionSchema } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 378, 03-lernablauf.md, "Pfeile zwischen Lernzielen" (entschieden am 22.12.2026 vom Gründer): Turny setzt beim
// Planen von sich aus Pfeile zwischen Lernzielen und im Planmodus auf Wunsch der Person. Mit Thema stehen sie im Plan des
// Themas, den auch das Netz der Session zeigt. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Lena startet eine Session zu L1 bis L3 ohne Pfeile, oder nur zu den Lernzielen ab Stelle `ab`. Gibt Session, Thema und die IDs nach Kurznummer zurück. */
async function sessionMitDreiZielen(umgebung: Umgebung, cookie: string, ab = 0) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokument = await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." });
  const { id: dokumentId } = (await dokument.json()) as { id: string };
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "die Nachlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
          ],
        },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.slice(ab).map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  const [l1, l2, l3] = lernziele.map((l) => l.id);
  return { id, themaId, l1: l1 ?? "", l2: l2 ?? "", l3: l3 ?? "" };
}

/** Ticket 381: macht die Session und ihre Lernziele zu einer Session ohne Thema mit eigenen Lernzielen. */
async function ohneThema(umgebung: Umgebung, sessionId: string, lernzielIds: string[]): Promise<void> {
  const c = new pg.Client({ connectionString: umgebung.verwaltungUrl });
  await c.connect();
  try {
    await c.query("UPDATE session SET thema_id = NULL WHERE id = $1", [sessionId]);
    await c.query("UPDATE lernziel SET thema_id = NULL, session_id = $1 WHERE id = ANY($2)", [sessionId, lernzielIds]);
  } finally {
    await c.end();
  }
}

async function sessionPfeileLesen(umgebung: Umgebung, cookie: string, sessionId: string): Promise<string[]> {
  const plan = sessionPfeileSchema.parse(await (await umgebung.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie })).json());
  return plan.pfeile.map((p) => `${p.von}>${p.nach}`).sort();
}

async function pfeileLesen(umgebung: Umgebung, cookie: string, themaId: string): Promise<string[]> {
  const plan = (await (await umgebung.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie })).json()) as {
    pfeile: { von: string; nach: string }[];
  };
  return plan.pfeile.map((p) => `${p.von}>${p.nach}`).sort();
}

/** Turnys Plan: L1 und L2 in "Der Kreislauf", L3 in "Wie ACE-Hemmer wirken", dazu die genannten Pfeile als JSON. */
function planMitPfeilen(pfeile: string): Aufnahme {
  const json = JSON.stringify({
    neueGrundlagen: [],
    pfeile: JSON.parse(pfeile) as unknown,
    schritte: [
      { name: "Der Kreislauf", lernziele: ["L1", "L2"], voraussetzungen: [] },
      { name: "Wie ACE-Hemmer wirken", lernziele: ["L3"], voraussetzungen: [1] },
    ],
  });
  return {
    datei: "plan-zwei-schritte.sse",
    ersetzen: {
      von: String.raw`{\"neueGrundlagen\":[],\"schritte\":[{\"name\":\"Der Kreislauf\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]},{\"name\":\"Wie ACE-Hemmer wirken\",\"lernziele\":[\"L2\"],\"voraussetzungen\":[1]}]}`,
      durch: JSON.stringify(json).slice(1, -1),
    },
  };
}

describe("Turny setzt Pfeile", () => {
  test("beim Planen setzt Turny Pfeile zwischen Lernzielen, sie stehen im Plan des Themas", async () => {
    u = await umgebungErstellen([planMitPfeilen('[{"von":"L1","nach":"L2"},{"von":"L2","nach":"L3"}]')]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId, l1, l2, l3 } = await sessionMitDreiZielen(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    expect(await pfeileLesen(u, cookie, themaId)).toEqual([`${l1}>${l2}`, `${l2}>${l3}`].sort());
  });

  test("Ticket 492: Lernziele des Themas, die weder Ziel noch Grundlage sind, streicht der Code aus dem Plan", async () => {
    u = await umgebungErstellen([planMitPfeilen('[{"von":"L1","nach":"L2"}]')]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId, l3 } = await sessionMitDreiZielen(u, cookie, 2);

    const antwort = await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    const { plan } = sessionSchema.parse(await antwort.json());
    expect(plan?.map((s) => ({ nr: s.nr, ziele: s.lernziele.map((l) => l.id), voraussetzungen: s.voraussetzungen }))).toEqual([
      { nr: 1, ziele: [l3], voraussetzungen: [] },
    ]);
    expect(await pfeileLesen(u, cookie, themaId)).toEqual([]);
  });

  test("im Planmodus setzt und entfernt Turny Pfeile auf Wunsch und sieht die bisherigen", async () => {
    const aenderung = JSON.stringify({
      neueGrundlagen: [],
      pfeileSetzen: [{ von: "L1", nach: "L3" }],
      pfeileEntfernen: [{ von: "L1", nach: "L2" }],
      schritte: [
        { schritt: 1, name: "Der Kreislauf", lernziele: ["L1", "L2"], voraussetzungen: [] },
        { schritt: 2, name: "Wie ACE-Hemmer wirken", lernziele: ["L3"], voraussetzungen: [1] },
      ],
    });
    const planmodusAntwort: Aufnahme = {
      datei: "planmodus-aendern.sse",
      ersetzen: {
        von: String.raw`{\"neueGrundlagen\":[],\"schritte\":[{\"schritt\":1,\"name\":\"Den Kreislauf verstehen\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}]}`,
        durch: JSON.stringify(aenderung).slice(1, -1),
      },
    };
    u = await umgebungErstellen([planMitPfeilen('[{"von":"L1","nach":"L2"}]'), planmodusAntwort]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId, l1, l3 } = await sessionMitDreiZielen(u, cookie);
    await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
    await u.anfrage(`/api/sessions/${id}/planmodus`, { cookie, body: { an: true } });

    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Verbinde L1 mit L3, nicht mit L2.", sicherheit: null } }));

    expect(JSON.stringify(u.api.anfragen[1])).toContain("Pfeile im Plan des Themas: L1 zu L2");
    expect(await pfeileLesen(u, cookie, themaId)).toEqual([`${l1}>${l3}`]);
  });

  // Ticket 381, entschieden am 22.12.2026 vom Gründer: Ohne Thema stehen Turnys Pfeile im Plan der Session.
  test("ohne Thema setzt Turny beim Planen Pfeile, sie bleiben im Plan der Session", async () => {
    u = await umgebungErstellen([planMitPfeilen('[{"von":"L1","nach":"L2"},{"von":"L2","nach":"L3"}]')]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l1, l2, l3 } = await sessionMitDreiZielen(u, cookie);
    await ohneThema(u, id, [l1, l2, l3]);

    const antwort = await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status, await antwort.clone().text()).toBe(201);
    expect(await sessionPfeileLesen(u, cookie, id)).toEqual([`${l1}>${l2}`, `${l2}>${l3}`].sort());
  });

  test("ohne Thema setzt und entfernt Turny im Planmodus Pfeile und sieht die bisherigen", async () => {
    const aenderung = JSON.stringify({
      neueGrundlagen: [],
      pfeileSetzen: [{ von: "L1", nach: "L3" }],
      pfeileEntfernen: [{ von: "L1", nach: "L2" }],
      schritte: [
        { schritt: 1, name: "Der Kreislauf", lernziele: ["L1", "L2"], voraussetzungen: [] },
        { schritt: 2, name: "Wie ACE-Hemmer wirken", lernziele: ["L3"], voraussetzungen: [1] },
      ],
    });
    const planmodusAntwort: Aufnahme = {
      datei: "planmodus-aendern.sse",
      ersetzen: {
        von: String.raw`{\"neueGrundlagen\":[],\"schritte\":[{\"schritt\":1,\"name\":\"Den Kreislauf verstehen\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]}]}`,
        durch: JSON.stringify(aenderung).slice(1, -1),
      },
    };
    u = await umgebungErstellen([planMitPfeilen('[{"von":"L1","nach":"L2"}]'), planmodusAntwort]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l1, l2, l3 } = await sessionMitDreiZielen(u, cookie);
    await ohneThema(u, id, [l1, l2, l3]);
    await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
    await u.anfrage(`/api/sessions/${id}/planmodus`, { cookie, body: { an: true } });

    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Verbinde L1 mit L3, nicht mit L2.", sicherheit: null } }));

    expect(JSON.stringify(u.api.anfragen[1])).toContain("Pfeile im Plan der Session: L1 zu L2");
    expect(await sessionPfeileLesen(u, cookie, id)).toEqual([`${l1}>${l3}`]);
  });
});
