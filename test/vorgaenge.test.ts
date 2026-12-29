import { Hono } from "hono";
import { expect, test } from "vitest";
import type { Angemeldet } from "../src/server/http";
import { vorgaenge } from "../src/server/vorgaenge";

// Ticket 650: Lange Vorgänge laufen weiter, wenn die Verbindung abbricht. Ohne Datenbank, das Modell ist ein Versprechen.

function aufbau() {
  const lauf: { aufrufe: number; fertig: (wert: string) => void; abbruch?: AbortSignal | undefined } = { aufrufe: 0, fertig: () => undefined };
  const lange = vorgaenge();
  const app = new Hono<Angemeldet>();
  app.use(async (c, next) => {
    c.set("personId", c.req.header("person") ?? "lena");
    await next();
  });
  for (const weg of ["/themen/:id/karten", "/lernziele/vorschlag"]) {
    app.use(weg, lange.imHintergrund);
    app.post(weg, async (c) => {
      lauf.aufrufe++;
      lauf.abbruch = c.var.abbruch;
      const wert = await new Promise<string>((weiter) => {
        lauf.fertig = weiter;
      });
      return c.json({ wert }, 201);
    });
  }
  app.route("/", lange.routen);
  const stand = async (weg: string, person = "lena"): Promise<unknown> =>
    (await app.request(`/vorgaenge?weg=${encodeURIComponent(weg)}`, { headers: { person } })).json();
  return { app, lauf, stand };
}

test("eine zweite Anfrage nach Karten wartet auf die erste, ohne zweiten Modellaufruf", async () => {
  const { app, lauf, stand } = aufbau();
  const erste = app.request("/themen/1/karten", { method: "POST" });
  await expect.poll(() => stand("/themen/1/karten")).toEqual({ art: "laeuft" });
  const zweite = app.request("/themen/1/karten", { method: "POST" });
  await new Promise((weiter) => setTimeout(weiter, 10));
  lauf.fertig("K1");
  expect(await (await erste).json()).toEqual({ wert: "K1" });
  const antwort = await zweite;
  expect(antwort.status).toBe(201);
  expect(await antwort.json()).toEqual({ wert: "K1" });
  expect(lauf.aufrufe).toBe(1);
  expect(await stand("/themen/1/karten")).toEqual({ art: "keiner" });
});

test("nach einem Abbruch liegt das Ergebnis genau einmal bereit, nur für dieselbe Person", async () => {
  const { app, lauf, stand } = aufbau();
  const abbruch = new AbortController();
  const erste = app.request(new Request("http://turned/lernziele/vorschlag", { method: "POST", signal: abbruch.signal }));
  await expect.poll(() => stand("/lernziele/vorschlag")).toEqual({ art: "laeuft" });
  abbruch.abort();
  lauf.fertig("L1");
  await erste;
  expect(await stand("/lernziele/vorschlag", "mara")).toEqual({ art: "keiner" });
  expect(await stand("/lernziele/vorschlag")).toEqual({ art: "fertig", status: 201, antwort: { wert: "L1" } });
  expect(await stand("/lernziele/vorschlag")).toEqual({ art: "keiner" });
});

// Ticket 681
test("abbrechen beendet einen Vorschlag für Lernziele, aber keine Karten, und nur für dieselbe Person", async () => {
  const { app, lauf, stand } = aufbau();
  const loeschen = (weg: string, person = "lena") => app.request(`/vorgaenge?weg=${encodeURIComponent(weg)}`, { method: "DELETE", headers: { person } });
  const liste = async (): Promise<unknown> => (await app.request("/vorgaenge")).json();

  const vorschlag = app.request("/lernziele/vorschlag", { method: "POST" });
  await expect.poll(liste).toEqual([{ weg: "/lernziele/vorschlag", stand: "laeuft" }]);
  await loeschen("/lernziele/vorschlag", "mara");
  expect(lauf.abbruch?.aborted).toBe(false);
  expect((await loeschen("/lernziele/vorschlag")).status).toBe(204);
  expect(lauf.abbruch?.aborted).toBe(true);
  expect(await liste()).toEqual([]);
  lauf.fertig("L1");
  await vorschlag;
  expect(await stand("/lernziele/vorschlag")).toEqual({ art: "keiner" });

  const karten = app.request("/themen/1/karten", { method: "POST" });
  await expect.poll(liste).toHaveLength(1);
  expect((await loeschen("/themen/1/karten")).status).toBe(409);
  expect(await liste()).toHaveLength(1);
  lauf.fertig("K1");
  await karten;
});
