import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { lernzielListeSchema, lernzielVorschlagListeSchema, sessionSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 493, entschieden am 25.12.2026 vom Gründer: Zu den Probe-PDFs liegen die Lernziele fertig bei, und der Plan der
// Session entsteht ohne Modell. Die Umgebung hat keine Aufnahme: Jeder Aufruf des Modells scheiterte.

const DATEI = JSON.parse(readFileSync(new URL("../src/server/probe-pdfs/lernziele.json", import.meta.url), "utf8")) as Record<
  "de" | "en",
  { wortlaut: string; gruppe: string }[]
>;

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function themaMitProbePdfs(benutzername: string): Promise<{ cookie: string; themaId: string }> {
  const cookie = await personAnmelden(u, benutzername);
  const themaId = await themaAnlegen(u, cookie, "Brotbacken");
  expect((await u.anfrage(`/api/themen/${themaId}/probe-pdfs`, { cookie, body: {} })).status).toBe(201);
  return { cookie, themaId };
}

async function vorschlag(cookie: string, themaId: string) {
  const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });
  expect(antwort.status).toBe(200);
  return lernzielVorschlagListeSchema.parse(await antwort.json());
}

test("mit nur den Probe-PDFs kommen die Lernziele wörtlich aus der Datei, in der Sprache der Oberfläche", async () => {
  const { cookie, themaId } = await themaMitProbePdfs("probe_ziele");
  const vorher = u.api.anfragen.length;

  const de = await vorschlag(cookie, themaId);
  expect(de.map((z) => z.wortlaut)).toEqual(DATEI.de.map((z) => z.wortlaut));
  expect(de[2]).toMatchObject({ denkstufe: "evaluate", fundstelle: "S. 7–8", dokument: 0, grundlagen: [1], gruppe: "Sauerteig ansetzen" });
  expect(de[8]).toMatchObject({ dokument: 2, grundlagen: [7], gruppe: "Brot lagern" });

  await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { sprache: "en" } });
  expect((await vorschlag(cookie, themaId)).map((z) => z.wortlaut)).toEqual(DATEI.en.map((z) => z.wortlaut));
  expect(u.api.anfragen).toHaveLength(vorher);
});

test("hat das Thema schon Lernziele, schlägt Turny weitere vor", async () => {
  const { cookie, themaId } = await themaMitProbePdfs("probe_weitere");
  await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: (await vorschlag(cookie, themaId)).slice(0, 1) } });
  const vorher = u.api.anfragen.length;

  await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

  expect(u.api.anfragen.length).toBeGreaterThan(vorher);
});

test("mit nur den Probe-PDFs schneidet der Code den Plan der Session aus dem Plan des Themas", async () => {
  const { cookie, themaId } = await themaMitProbePdfs("probe_plan");
  await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: await vorschlag(cookie, themaId) } });
  const ziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  // "Brot lagern": L8 bis L10, L9 baut auf L8 auf. Gewählt nur L9: L8 kommt als offene Grundlage dazu.
  const l9 = ziele.find((z) => z.kurznummer === "L9")?.id ?? "";
  const neu = sessionSchema.parse(
    await (await u.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds: [], lernzielIds: [l9] } })).json(),
  );

  const vorher = u.api.anfragen.length;

  const antwort = await u.anfrage(`/api/sessions/${neu.id}/plan`, { cookie, body: {} });

  expect(antwort.status).toBe(201);
  const session = sessionSchema.parse(await antwort.json());
  expect(session.name).toBe("Brot lagern");
  expect(session.plan?.map((s) => [s.name, s.lernziele.map((l) => l.kurznummer)])).toEqual([["Brot lagern", ["L8", "L9"]]]);
  expect(u.api.anfragen).toHaveLength(vorher);
});
