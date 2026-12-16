import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { terminSchema, themaSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Termine: Prüfung und Abgabe pro Thema, siehe 02-datenmodell.md, Tabelle `termin`, und 04-oberflaeche.md, Kalender.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function themaAnlegen(cookie: string, name: string): Promise<string> {
  return themaSchema.parse(await (await u.anfrage("/api/themen", { cookie, body: { name } })).json()).id;
}

async function termineLesen(cookie: string) {
  return z.array(terminSchema).parse(await (await u.anfrage("/api/termine", { cookie })).json());
}

describe("Termin anlegen", () => {
  test("ein angelegter Termin steht in der Liste, mit Thema, Art und Datum", async () => {
    const cookie = await personAnmelden(u, "anna");
    const themaId = await themaAnlegen(cookie, "Kardiologie");

    const angelegt = await u.anfrage("/api/termine", {
      cookie,
      body: { themaId, name: "Prüfung Kardiologie", art: "pruefung", datum: "2027-02-15" },
    });

    expect(angelegt.status).toBe(201);
    const { id } = terminSchema.parse(await angelegt.json());
    expect(await termineLesen(cookie)).toEqual([
      {
        id,
        themaId,
        themaName: "Kardiologie",
        name: "Prüfung Kardiologie",
        art: "pruefung",
        datum: "2027-02-15",
        uhrzeit: null,
      },
    ]);
  });

  test("ein Lerntermin hat eine Uhrzeit, ein übriger Termin ist ganztägig", async () => {
    const cookie = await personAnmelden(u, "ida");
    const themaId = await themaAnlegen(cookie, "Neurologie");

    const lernen = await u.anfrage("/api/termine", {
      cookie,
      body: { themaId, name: "Hirnnerven", art: "lerntermin", datum: "2027-02-10", uhrzeit: "14:30" },
    });
    const uebrig = await u.anfrage("/api/termine", {
      cookie,
      body: { themaId, name: "Sprechstunde", art: "uebrige", datum: "2027-02-11" },
    });

    expect(lernen.status).toBe(201);
    expect(uebrig.status).toBe(201);
    expect((await termineLesen(cookie)).map(({ name, art, uhrzeit }) => ({ name, art, uhrzeit }))).toEqual([
      { name: "Hirnnerven", art: "lerntermin", uhrzeit: "14:30" },
      { name: "Sprechstunde", art: "uebrige", uhrzeit: null },
    ]);
  });

  test("ein Lerntermin ohne Uhrzeit und eine Prüfung mit Uhrzeit sind ungültig", async () => {
    const cookie = await personAnmelden(u, "jonas");
    const themaId = await themaAnlegen(cookie, "Dermatologie");

    const ohneZeit = await u.anfrage("/api/termine", {
      cookie,
      body: { themaId, name: "Effloreszenzen", art: "lerntermin", datum: "2027-02-10" },
    });
    const mitZeit = await u.anfrage("/api/termine", {
      cookie,
      body: { themaId, name: "Klausur", art: "pruefung", datum: "2027-02-12", uhrzeit: "09:00" },
    });

    expect(ohneZeit.status).toBe(400);
    expect(mitZeit.status).toBe(400);
    expect(await termineLesen(cookie)).toEqual([]);
  });
});

describe("Nur die eigene Person sieht ihre Termine", () => {
  test("eine andere Person sieht den Termin nicht und kann keinen an ein fremdes Thema hängen", async () => {
    const berta = await personAnmelden(u, "berta");
    const carl = await personAnmelden(u, "carl");
    const themaId = await themaAnlegen(berta, "Anatomie");
    await u.anfrage("/api/termine", {
      cookie: berta,
      body: { themaId, name: "Testat Anatomie", art: "pruefung", datum: "2027-01-20" },
    });

    const fremd = await u.anfrage("/api/termine", {
      cookie: carl,
      body: { themaId, name: "Untergeschoben", art: "abgabe", datum: "2027-01-21" },
    });

    expect(fremd.status).toBe(404);
    expect(await termineLesen(carl)).toEqual([]);
    expect((await termineLesen(berta)).map((t) => t.name)).toEqual(["Testat Anatomie"]);
  });

  test("ohne Anmeldung gibt es keine Termine", async () => {
    expect((await u.anfrage("/api/termine")).status).toBe(401);
  });
});

describe("Termin löschen", () => {
  test("ein gelöschter Termin ist weg, ein fremder bleibt", async () => {
    const emil = await personAnmelden(u, "emil");
    const fiona = await personAnmelden(u, "fiona");
    const themaEmil = await themaAnlegen(emil, "Biochemie");
    const themaFiona = await themaAnlegen(fiona, "Histologie");
    const anlegen = async (cookie: string, themaId: string, name: string) =>
      terminSchema.parse(
        await (await u.anfrage("/api/termine", { cookie, body: { themaId, name, art: "abgabe", datum: "2027-04-01" } })).json(),
      ).id;
    const eigener = await anlegen(emil, themaEmil, "Seminararbeit");
    const fremder = await anlegen(fiona, themaFiona, "Präparat");

    const geloescht = await u.anfrage(`/api/termine/${eigener}`, { cookie: emil, methode: "DELETE" });
    const fremdGeloescht = await u.anfrage(`/api/termine/${fremder}`, { cookie: emil, methode: "DELETE" });

    expect(geloescht.status).toBe(204);
    expect(fremdGeloescht.status).toBe(404);
    expect(await termineLesen(emil)).toEqual([]);
    expect((await termineLesen(fiona)).map((t) => t.name)).toEqual(["Präparat"]);
  });
});

describe("Export als ICS-Datei", () => {
  test("die Datei enthält alle eigenen Termine und keine fremden, als Kalender zum Herunterladen", async () => {
    const greta = await personAnmelden(u, "greta");
    const hans = await personAnmelden(u, "hans");
    const themaGreta = await themaAnlegen(greta, "Pathologie");
    const themaHans = await themaAnlegen(hans, "Radiologie");
    const { id } = terminSchema.parse(
      await (
        await u.anfrage("/api/termine", {
          cookie: greta,
          body: { themaId: themaGreta, name: "Klausur Pathologie", art: "pruefung", datum: "2027-05-03" },
        })
      ).json(),
    );
    await u.anfrage("/api/termine", {
      cookie: hans,
      body: { themaId: themaHans, name: "Befundbericht", art: "abgabe", datum: "2027-05-04" },
    });

    const antwort = await u.anfrage("/api/termine.ics", { cookie: greta });

    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(antwort.headers.get("content-disposition")).toBe('attachment; filename="turned-termine.ics"');
    const datei = await antwort.text();
    expect(datei).toContain(`UID:${id}@turned\r\n`);
    expect(datei).toContain("SUMMARY:Klausur Pathologie\r\nDESCRIPTION:Prüfung · Pathologie\r\n");
    expect(datei).not.toContain("Befundbericht");
  });
});
