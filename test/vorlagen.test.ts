import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ichSchema, vorlagenSchema, type Vorlagenwerte } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 484: eigene Vorlagen für die Übersicht und Änderungen an den vier Lernphasen von Turned. Sie gehören zum Konto
// (02-datenmodell.md, "Vorlagen für die Übersicht").

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const WERTE: Vorlagenwerte = { fokus: "praxis", tiefe: "ueberblick", zeit: 60, eintraege: null, folge: "lange" };
/** Die Werte von "Locker", wie Turned sie ausliefert (Ticket 482). */
const LOCKER: Vorlagenwerte = { fokus: null, tiefe: "standard", zeit: 15, eintraege: 3, folge: "faellig" };

const anlegen = (cookie: string, name: unknown, werte: unknown = WERTE) => u.anfrage("/api/vorlagen", { cookie, body: { name, werte } });
const aendern = (cookie: string, id: string, name: unknown, werte: unknown = WERTE) => u.anfrage(`/api/vorlagen/${id}`, { cookie, methode: "PUT", body: { name, werte } });
const loeschen = (cookie: string, id: string) => u.anfrage(`/api/vorlagen/${id}`, { cookie, methode: "DELETE" });
/** Die Vorlagen, wie jedes Gerät sie beim Laden bekommt. */
const geladen = async (cookie: string) => ichSchema.parse(await (await u.anfrage("/api/ich", { cookie })).json()).vorlagen;
const angelegt = async (cookie: string, name: string) => {
  const antwort = await anlegen(cookie, name);
  expect(antwort.status).toBe(201);
  const neu = vorlagenSchema.parse(await antwort.json()).find((v) => v.name === name);
  if (!neu) throw new Error(`Vorlage ${name} fehlt in der Antwort`);
  return neu.id;
};

describe("Vorlagen", () => {
  test("eine eigene Vorlage bleibt mit Namen und allen Werten, lässt sich ändern und löschen", async () => {
    const cookie = await personAnmelden(u, "vorlageeigen");
    expect(await geladen(cookie)).toEqual([]);

    const id = await angelegt(cookie, "Praktikum");
    expect(await geladen(cookie)).toEqual([{ id, name: "Praktikum", werte: WERTE }]);

    expect((await aendern(cookie, id, "  Famulatur ", LOCKER)).status).toBe(200);
    expect(await geladen(cookie)).toEqual([{ id, name: "Famulatur", werte: LOCKER }]);

    expect((await loeschen(cookie, id)).status).toBe(200);
    expect(await geladen(cookie)).toEqual([]);
  });

  test("eine geänderte Lernphase bleibt, mit den Werten und dem Namen des Standards ist sie wieder wie ausgeliefert", async () => {
    const cookie = await personAnmelden(u, "vorlagestandard");

    expect((await aendern(cookie, "locker", null, { ...LOCKER, eintraege: 5 })).status).toBe(200);
    expect(await geladen(cookie)).toEqual([{ id: "locker", name: null, werte: { ...LOCKER, eintraege: 5 } }]);
    expect((await aendern(cookie, "locker", "Ferien", LOCKER)).status).toBe(200);
    expect(await geladen(cookie)).toEqual([{ id: "locker", name: "Ferien", werte: LOCKER }]);

    expect((await aendern(cookie, "locker", null, LOCKER)).status).toBe(200);
    expect(await geladen(cookie)).toEqual([]);
    // Eine Lernphase von Turned lässt sich ändern, aber nicht löschen.
    expect((await loeschen(cookie, "locker")).status).toBe(404);
  });

  test("ungültige Namen und Werte lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "vorlageungueltig");
    for (const name of ["", "   ", "x".repeat(31), null, 7]) expect((await anlegen(cookie, name)).status).toBe(400);
    for (const falsch of [{ zeit: 20 }, { eintraege: 4 }, { tiefe: null }, { zeit: null }, { fokus: "beides" }, { folge: undefined }]) {
      expect((await anlegen(cookie, "Praktikum", { ...WERTE, ...falsch })).status).toBe(400);
    }
    expect((await aendern(cookie, "gibtesnicht", "Praktikum")).status).toBe(404);
    expect(await geladen(cookie)).toEqual([]);
    expect((await anlegen(cookie, "x".repeat(30))).status).toBe(201);
  });

  test("kein Name kommt doppelt vor, auch nicht der einer Lernphase, bis diese anders heisst", async () => {
    const cookie = await personAnmelden(u, "vorlagedoppelt");
    const id = await angelegt(cookie, "Praktikum");
    // Der Name der Lernphase folgt der Sprache, darum ist er in beiden vergeben.
    for (const name of ["Praktikum", " praktikum", "Aktiv", "Active"]) expect((await anlegen(cookie, name)).status).toBe(409);
    expect((await aendern(cookie, "locker", "Praktikum", LOCKER)).status).toBe(409);
    expect((await aendern(cookie, id, "Praktikum", LOCKER)).status).toBe(200);

    expect((await aendern(cookie, "locker", "Ferien", LOCKER)).status).toBe(200);
    expect((await anlegen(cookie, "Locker")).status).toBe(201);
    expect((await aendern(cookie, "locker", null, LOCKER)).status).toBe(409);
  });

  test("höchstens 10 eigene Vorlagen, auch wenn zwei Anfragen zugleich kommen; geänderte Lernphasen zählen nicht", async () => {
    const cookie = await personAnmelden(u, "vorlagezahl");
    expect((await aendern(cookie, "aktiv", null)).status).toBe(200);
    for (let i = 1; i <= 9; i++) await angelegt(cookie, `Vorlage ${String(i)}`);
    const status = await Promise.all([anlegen(cookie, "Eine"), anlegen(cookie, "Andere")]);
    expect(status.map((a) => a.status).sort()).toEqual([201, 409]);
    expect((await geladen(cookie)).filter((v) => v.id !== "aktiv")).toHaveLength(10);
  });

  test("eine andere Person sieht, ändert und löscht die Vorlage nicht", async () => {
    const eigene = await personAnmelden(u, "vorlageanna");
    const fremde = await personAnmelden(u, "vorlageben");
    const id = await angelegt(eigene, "Praktikum");

    expect(await geladen(fremde)).toEqual([]);
    expect((await aendern(fremde, id, "Gekapert")).status).toBe(404);
    expect((await loeschen(fremde, id)).status).toBe(404);
    expect(await geladen(eigene)).toEqual([{ id, name: "Praktikum", werte: WERTE }]);
    // Der gleiche Name ist nur bei derselben Person vergeben.
    expect((await anlegen(fremde, "Praktikum")).status).toBe(201);
  });

  test("der Export enthält die Vorlagen", async () => {
    const cookie = await personAnmelden(u, "vorlageexport");
    await angelegt(cookie, "Praktikum");
    const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));
    const tabelle: unknown = JSON.parse(new TextDecoder().decode(dateien.get("Tabellen/uebersicht_vorlage.json")));
    expect(tabelle).toMatchObject([{ name: "Praktikum", fokus: "praxis", tiefe: "ueberblick", zeit: 60, eintraege: null, folge: "lange" }]);
  });
});
