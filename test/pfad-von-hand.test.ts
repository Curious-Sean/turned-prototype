import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { lernzielListeSchema, sessionSchema, themenplanSchema, type Session } from "../src/shared/schemas";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 223: Den Plan der Session ändert die Person auch von Hand, im Netz des aufgeklappten Plans. Erledigte Stücke
// bleiben, die Änderung wirkt ab dem laufenden Stück. Reihenfolge und Gruppen wirken auch im Plan des Themas (Entscheid
// des Nutzers vom 21.12.2026). Ein Lernziel kommt aus der Session heraus oder aus dem Thema hinzu, das gilt nur für die
// Session. Hand und Planmodus überschreiben einander nicht: Wer mit einem veralteten Stand ändert, wird abgewiesen.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** plan.sse mit L3 im Plan und G1 ohne Pfeil: G1 kommt ans Ende des Pfads. */
const ALT = String.raw`\"fuer\":[\"L2\"]}],\"schritte\":[{\"name\":\"Der Kreislauf\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]},{\"name\":\"Vorlast und Nachlast\",\"lernziele\":[\"G1\"],\"voraussetzungen\":[1]},{\"name\":\"Wie ACE-Hemmer wirken\",\"lernziele\":[\"L2\"]`;
const PLAN: Aufnahme = {
  datei: "plan.sse",
  ersetzen: { von: ALT, durch: ALT.replace(String.raw`[\"L2\"]}]`, "[]}]").replace(String.raw`[\"L2\"]`, String.raw`[\"L2\",\"L3\"]`) },
};

/**
 * Thema mit L1 bis L4 im Pfad 1 bis 4, Gruppen Herz {L1, L3} und Hemmer {L2, L4}, Session mit L1 bis L3. Turnys Grundlage
 * wird L5. Danach ist Stück 1 (Herz: L1) erledigt und Stück 2 (Hemmer: L2) läuft.
 */
async function vorbereiten() {
  u = await umgebungErstellen([PLAN]);
  const umgebung = u;
  const cookie = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const daten of ["ACE-Hemmer senken die Nachlast.", "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft."]) {
    const antwort = await hochladen(umgebung, cookie, themaId, { name: `${String(dokumentIds.length)}.txt`, daten });
    dokumentIds.push(((await antwort.json()) as { id: string }).id);
  }
  const angelegt = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: ["den Kreislauf beschreiben", "erklären, wie ACE-Hemmer wirken", "eine Therapie wählen", "Nebenwirkungen nennen"].map(
            (wortlaut) => ({ wortlaut, denkstufe: "remember", erkennbarAn: "", grundlagen: [] }),
          ),
        },
      })
    ).json(),
  );
  const [l1, l2, l3, l4] = angelegt.map((l) => l.id) as [string, string, string, string];
  const [herz, hemmer] = [crypto.randomUUID(), crypto.randomUUID()];
  await umgebung.anfrage(`/api/themen/${themaId}/lernzielplan`, {
    methode: "PUT",
    cookie,
    body: {
      schritte: { [l1]: 1, [l2]: 2, [l3]: 3, [l4]: 4 },
      pfeile: [],
      gruppen: [
        { id: herz, name: "Herz", lernziele: [l1, l3] },
        { id: hemmer, name: "Hemmer", lernziele: [l2, l4] },
      ],
    },
  });
  const gestartet = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds, lernzielIds: [l1, l2, l3] } });
  const { id } = sessionSchema.parse(await gestartet.json());
  const geplant = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" })).json());
  const l5 = geplant.plan?.at(-1)?.lernziele[0]?.id ?? "";
  await umgebung.alsVerwaltung(`UPDATE schritt SET status = CASE nr WHEN 1 THEN 'erledigt' WHEN 2 THEN 'laeuft' ELSE 'offen' END WHERE session_id = '${id}'`);
  const session = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
  return { umgebung, cookie, themaId, id, session, ziele: { l1, l2, l3, l4, l5 }, gruppen: { herz, hemmer } };
}

const stuecke = (s: Session) => (s.plan ?? []).map((p) => [p.nr, p.name, p.status, p.lernziele.map((l) => l.kurznummer)]);

describe("Plan der Session von Hand", () => {
  test("die Reihenfolge ändert sich ab dem laufenden Stück, erledigte bleiben, im Thema tauschen die Lernziele der Session ihre Plätze", async () => {
    const { umgebung, cookie, themaId, id, session, ziele } = await vorbereiten();
    expect(stuecke(session)).toEqual([
      [1, "Herz", "erledigt", ["L1"]],
      [2, "Hemmer", "laeuft", ["L2"]],
      [3, "Herz", "offen", ["L3"]],
      [4, "Vorlast und Nachlast", "offen", ["L5"]],
    ]);

    const antwort = await umgebung.anfrage(`/api/sessions/${id}/pfad`, {
      methode: "PUT",
      cookie,
      body: { folge: [ziele.l3, ziele.l5, ziele.l2], stand: session.planStand },
    });
    expect(antwort.status).toBe(200);
    const neu = sessionSchema.parse(await antwort.json());
    // Die aktuelle Schrittnummer bleibt, dort steht das Lernziel, das nachrückt.
    expect(stuecke(neu)).toEqual([
      [1, "Herz", "erledigt", ["L1"]],
      [2, "Herz", "laeuft", ["L3"]],
      [3, "Vorlast und Nachlast", "offen", ["L5"]],
      [4, "Hemmer", "offen", ["L2"]],
    ]);
    expect(neu.planStand).toBe(session.planStand + 1);

    const thema = themenplanSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie })).json());
    expect(thema.schritte).toMatchObject({ [ziele.l1]: 1, [ziele.l3]: 2, [ziele.l4]: 4, [ziele.l2]: 5, [ziele.l5]: 3 });
  });

  test("ohne Thema folgen die Voraussetzungen aus den Pfeilen der Session (Ticket 737)", async () => {
    const { umgebung, cookie, id, session, ziele } = await vorbereiten();
    await umgebung.anfrage(`/api/sessions/${id}`, { methode: "PATCH", cookie, body: { themaId: null, bestaetigt: true } });
    const pfeile = [{ von: ziele.l3, nach: ziele.l2 }, { von: ziele.l1, nach: ziele.l5 }];
    expect((await umgebung.anfrage(`/api/sessions/${id}/lernzielplan`, { methode: "PUT", cookie, body: { pfeile } })).status).toBe(200);

    const antwort = await umgebung.anfrage(`/api/sessions/${id}/pfad`, {
      methode: "PUT",
      cookie,
      body: { folge: [ziele.l3, ziele.l5, ziele.l2], stand: session.planStand },
    });
    expect(antwort.status, await antwort.clone().text()).toBe(200);
    const neu = sessionSchema.parse(await antwort.json());
    expect(neu.plan?.map((p) => [p.lernziele.map((l) => l.kurznummer), p.voraussetzungen])).toEqual([
      [["L1"], []],
      [["L3"], []],
      [["L5"], [1]],
      [["L2"], [2]],
    ]);
  });

  test("ein Lernziel kommt heraus, eines aus dem Thema hinzu, die Gruppenzuordnung gilt auch im Thema", async () => {
    const { umgebung, cookie, themaId, id, session, ziele, gruppen } = await vorbereiten();
    const antwort = await umgebung.anfrage(`/api/sessions/${id}/pfad`, {
      methode: "PUT",
      cookie,
      body: { folge: [ziele.l4, ziele.l3], gruppen: [{ lernziel: ziele.l3, gruppe: gruppen.hemmer }], stand: session.planStand },
    });
    expect(antwort.status).toBe(200);
    const neu = sessionSchema.parse(await antwort.json());
    expect(stuecke(neu)).toEqual([
      [1, "Herz", "erledigt", ["L1"]],
      [2, "Hemmer", "laeuft", ["L4", "L3"]],
    ]);
    expect(neu.lernzielIds.toSorted()).toEqual([ziele.l1, ziele.l3, ziele.l4].toSorted());

    const thema = themenplanSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie })).json());
    expect(thema.gruppen.find((g) => g.id === gruppen.hemmer)?.lernziele).toEqual([ziele.l2, ziele.l4, ziele.l3]);
  });

  test("ein veralteter Stand, ein erledigtes Lernziel oder ein fremdes werden abgewiesen, der Plan bleibt", async () => {
    const { umgebung, cookie, id, session, ziele } = await vorbereiten();
    const aendern = (body: unknown) => umgebung.anfrage(`/api/sessions/${id}/pfad`, { methode: "PUT", cookie, body });
    expect((await aendern({ folge: [ziele.l3, ziele.l2, ziele.l5], stand: session.planStand })).status).toBe(200);
    const veraltet = await aendern({ folge: [ziele.l5, ziele.l2, ziele.l3], stand: session.planStand });
    expect(veraltet.status).toBe(409);
    expect(await veraltet.json()).toMatchObject({ code: "geaendert" });
    expect((await aendern({ folge: [ziele.l1, ziele.l2], stand: session.planStand + 1 })).status).toBe(400);
    expect((await aendern({ folge: [crypto.randomUUID()], stand: session.planStand + 1 })).status).toBe(400);
    expect((await aendern({ folge: [], stand: session.planStand + 1 })).status).toBe(400);
    const danach = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
    expect(stuecke(danach).map((s) => s[3])).toEqual([["L1"], ["L3"], ["L2"], ["L5"]]);
  });
});
