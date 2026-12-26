import { afterAll, beforeAll, expect, test } from "vitest";
import { dokumentSchema, zustimmungListeSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 492: Probe-PDFs zum Brotbacken. Der Server legt sie selbst ins Thema, ohne Häkchen der Person.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

test("Probe-PDFs liegen eingelesen im Thema, ohne Zustimmung", async () => {
  const cookie = await personAnmelden(u, "probe_pdfs");
  const themaId = await themaAnlegen(u, cookie);

  const antwort = await u.anfrage(`/api/themen/${themaId}/probe-pdfs`, { cookie, body: {} });

  expect(antwort.status).toBe(201);
  const liste = dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${themaId}/dokumente`, { cookie })).json());
  expect(liste.map((d) => [d.dateiname, d.seitenzahl, d.status])).toEqual([
    ["1 Sauerteig ansetzen.pdf", 9, "bereit"],
    ["2 Brot backen.pdf", 6, "bereit"],
    ["3 Brot lagern.pdf", 4, "bereit"],
  ]);
  expect(u.auftraege).toHaveLength(0);
  const zustimmungen = zustimmungListeSchema.parse(await (await u.anfrage("/api/zustimmungen", { cookie })).json());
  expect(zustimmungen.some((z) => z.art === "nicht_vertraulich")).toBe(false);
});

test("in das Thema einer anderen Person kommen keine Probe-PDFs", async () => {
  const themaId = await themaAnlegen(u, await personAnmelden(u, "probe_besitz"));
  const fremd = await personAnmelden(u, "probe_fremd");
  expect((await u.anfrage(`/api/themen/${themaId}/probe-pdfs`, { cookie: fremd, body: {} })).status).toBe(404);
});
