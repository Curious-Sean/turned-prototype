import pg from "pg";
import { afterEach, describe, expect, test } from "vitest";
import { lernzielListeSchema, sessionSchema, sessionPfeileSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 377, entschieden am 22.12.2026 vom Gründer: Auch ohne Thema setzt die Person im Plan der Session Pfeile. Sie
// gelten für die Lernziele der Session und bleiben nach dem Neuladen.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

async function sql(umgebung: Umgebung, text: string, werte: unknown[] = []): Promise<void> {
  const c = new pg.Client({ connectionString: umgebung.verwaltungUrl });
  await c.connect();
  try {
    await c.query(text, werte);
  } finally {
    await c.end();
  }
}

/** Lena mit einer Session ohne Thema und den Lernzielen L1 und L2, dazu eine zweite Session im Thema. */
async function vorbereiten(umgebung: Umgebung) {
  const lena = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, lena, "Herz");
  const ziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie: lena,
        body: {
          lernziele: ["Klappenfehler einteilen", "Herzgeräusche zuordnen"].map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "", grundlagen: [] })),
        },
      })
    ).json(),
  );
  const ids = ziele.map((z) => z.id);
  const neueSession = async () =>
    sessionSchema.parse(
      await (await umgebung.anfrage("/api/sessions", { cookie: lena, body: { themaId, schwerpunkt: "Klappen", dokumentIds: [], lernzielIds: ids } })).json(),
    ).id;
  const imThema = await neueSession();
  const sessionId = await neueSession();
  await sql(umgebung, "UPDATE session SET thema_id = NULL WHERE id = $1", [sessionId]);
  await sql(umgebung, "UPDATE lernziel SET thema_id = NULL, session_id = $2 WHERE id = $1", [ids[0], sessionId]);
  await sql(umgebung, "UPDATE lernziel SET thema_id = NULL, session_id = $2 WHERE id = $1", [ids[1], sessionId]);
  return { lena, sessionId, imThema, l1: ids[0] ?? "", l2: ids[1] ?? "" };
}

describe("Pfeile im Plan einer Session ohne Thema", () => {
  test("gesetzte Pfeile bleiben nach dem Neuladen, der Lesevorgang nennt auch die Lernziele der Session", async () => {
    u = await umgebungErstellen();
    const { lena, sessionId, l1, l2 } = await vorbereiten(u);

    const leer = sessionPfeileSchema.parse(await (await u.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie: lena })).json());
    expect(leer.pfeile).toEqual([]);
    expect(leer.ziele.map((z) => z.id).sort()).toEqual([l1, l2].sort());

    const gesetzt = await u.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie: lena, methode: "PUT", body: { pfeile: [{ von: l1, nach: l2 }] } });
    expect(gesetzt.status, await gesetzt.clone().text()).toBe(200);
    const neu = sessionPfeileSchema.parse(await (await u.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie: lena })).json());
    expect(neu.pfeile).toEqual([{ von: l1, nach: l2 }]);

    await u.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie: lena, methode: "PUT", body: { pfeile: [] } });
    const leerNoch = sessionPfeileSchema.parse(await (await u.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie: lena })).json());
    expect(leerNoch.pfeile).toEqual([]);
  });

  test("ein fremdes Lernziel im Pfeil ist ungültig, eine Session mit Thema hat diesen Weg nicht", async () => {
    u = await umgebungErstellen();
    const { lena, sessionId, imThema, l1 } = await vorbereiten(u);
    const fremd = "00000000-0000-4000-8000-000000000001";

    const schlecht = await u.anfrage(`/api/sessions/${sessionId}/lernzielplan`, { cookie: lena, methode: "PUT", body: { pfeile: [{ von: l1, nach: fremd }] } });
    expect(schlecht.status).toBe(400);
    const mitThema = await u.anfrage(`/api/sessions/${imThema}/lernzielplan`, { cookie: lena });
    expect(mitThema.status).toBe(404);
  });

  test("Ticket 750: Beim Erstellen des Plans liest Turny, worauf ein Lernziel aufbaut", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const lena = await personAnmelden(u, "lena");
    const ziel = (wortlaut: string, grundlagen: number[] = []) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "", grundlagen });
    const gestartet = await u.anfrage("/api/sessions", {
      cookie: lena,
      body: { themaId: null, schwerpunkt: "", neueLernziele: [ziel("Klappenfehler einteilen"), ziel("eine Aortenstenose erkennen", [0])] },
    });
    const { id } = sessionSchema.parse(await gestartet.json());
    expect((await u.anfrage(`/api/sessions/${id}/plan`, { cookie: lena, methode: "POST" })).status).toBe(201);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("L2 (understand, Stand open, baut auf L1): eine Aortenstenose erkennen");
  });
});
