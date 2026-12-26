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
        prioritaet: "normal",
        datum: "2027-02-15",
        uhrzeit: null,
        endeDatum: null,
        endeUhrzeit: null,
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

  // Ticket 389, entschieden am 22.12.2026 vom Gründer: Uhrzeit für alle Arten optional, dazu optional ein Ende.
  test("ein Lerntermin ohne Uhrzeit und eine Prüfung mit Uhrzeit sind gültig", async () => {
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

    expect(ohneZeit.status).toBe(201);
    expect(mitZeit.status).toBe(201);
    expect((await termineLesen(cookie)).map(({ name, uhrzeit }) => ({ name, uhrzeit }))).toEqual([
      { name: "Effloreszenzen", uhrzeit: null },
      { name: "Klausur", uhrzeit: "09:00" },
    ]);
  });
});

describe("Ticket 389: Termin ohne Thema, Priorität, Zeitspanne, persönlicher Meilenstein", () => {
  test("ein Termin ohne Thema steht in der Liste, mit Thema null", async () => {
    const cookie = await personAnmelden(u, "kira");

    const angelegt = await u.anfrage("/api/termine", {
      cookie,
      body: { name: "Physikum bestanden", art: "meilenstein", datum: "2027-03-01" },
    });

    expect(angelegt.status).toBe(201);
    expect(await termineLesen(cookie)).toEqual([
      {
        id: terminSchema.parse(await angelegt.json()).id,
        themaId: null,
        themaName: null,
        name: "Physikum bestanden",
        art: "meilenstein",
        prioritaet: "normal",
        datum: "2027-03-01",
        uhrzeit: null,
        endeDatum: null,
        endeUhrzeit: null,
      },
    ]);
  });

  test("eine Prüfung über mehrere Tage mit Uhrzeiten und Priorität, ein Ende vor dem Anfang ist ungültig", async () => {
    const cookie = await personAnmelden(u, "lars");
    const themaId = await themaAnlegen(cookie, "Chirurgie");

    const spanne = await u.anfrage("/api/termine", {
      cookie,
      body: {
        themaId,
        name: "OSCE",
        art: "pruefung",
        prioritaet: "hoch",
        datum: "2027-03-01",
        uhrzeit: "08:00",
        endeDatum: "2027-03-03",
        endeUhrzeit: "12:00",
      },
    });
    const verkehrt = await u.anfrage("/api/termine", {
      cookie,
      body: { name: "Verkehrt", art: "uebrige", datum: "2027-03-05", endeDatum: "2027-03-04" },
    });
    const zeitOhneDatum = await u.anfrage("/api/termine", {
      cookie,
      body: { name: "Halb", art: "uebrige", datum: "2027-03-05", endeUhrzeit: "10:00" },
    });

    expect(spanne.status).toBe(201);
    expect(verkehrt.status).toBe(400);
    expect(zeitOhneDatum.status).toBe(400);
    expect((await termineLesen(cookie)).map(({ name, prioritaet, datum, uhrzeit, endeDatum, endeUhrzeit }) => ({ name, prioritaet, datum, uhrzeit, endeDatum, endeUhrzeit }))).toEqual([
      { name: "OSCE", prioritaet: "hoch", datum: "2027-03-01", uhrzeit: "08:00", endeDatum: "2027-03-03", endeUhrzeit: "12:00" },
    ]);
  });

  test("Ändern setzt das Thema später und nimmt es wieder weg", async () => {
    const cookie = await personAnmelden(u, "mara");
    const themaId = await themaAnlegen(cookie, "Gynäkologie");
    const { id } = terminSchema.parse(
      await (await u.anfrage("/api/termine", { cookie, body: { name: "Klausur", art: "pruefung", datum: "2027-04-01" } })).json(),
    );

    const mitThema = await u.anfrage(`/api/termine/${id}`, {
      cookie,
      methode: "PATCH",
      body: { themaId, name: "Klausur", art: "pruefung", datum: "2027-04-01" },
    });
    const themaNach = (await termineLesen(cookie)).map((t) => t.themaName);
    const ohneThema = await u.anfrage(`/api/termine/${id}`, {
      cookie,
      methode: "PATCH",
      body: { name: "Klausur", art: "pruefung", datum: "2027-04-01" },
    });

    expect(mitThema.status).toBe(200);
    expect(themaNach).toEqual(["Gynäkologie"]);
    expect(ohneThema.status).toBe(200);
    expect((await termineLesen(cookie)).map((t) => t.themaName)).toEqual([null]);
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

describe("Termin ändern", () => {
  // Ticket 236: Name, Art, Datum und Uhrzeit ändern sich. Seit Ticket 389 auch das Thema, siehe oben. Fremde Termine bleiben unberührt.
  test("aus dem Lerntermin wird eine ganztägige Prüfung, ein fremder Termin bleibt", async () => {
    const gabi = await personAnmelden(u, "gabi");
    const henri = await personAnmelden(u, "henri");
    const themaGabi = await themaAnlegen(gabi, "Pharmakologie");
    const themaHans = await themaAnlegen(henri, "Anatomie");
    const eigener = terminSchema.parse(
      await (
        await u.anfrage("/api/termine", {
          cookie: gabi,
          body: { themaId: themaGabi, name: "Lernen", art: "lerntermin", datum: "2027-05-01", uhrzeit: "09:00" },
        })
      ).json(),
    ).id;
    const fremder = terminSchema.parse(
      await (await u.anfrage("/api/termine", { cookie: henri, body: { themaId: themaHans, name: "Testat", art: "pruefung", datum: "2027-05-02" } })).json(),
    ).id;

    const geaendert = await u.anfrage(`/api/termine/${eigener}`, {
      cookie: gabi,
      methode: "PATCH",
      body: { themaId: themaGabi, name: "Klausur", art: "pruefung", datum: "2027-06-10" },
    });
    const fremdGeaendert = await u.anfrage(`/api/termine/${fremder}`, {
      cookie: gabi,
      methode: "PATCH",
      body: { name: "Weg", art: "pruefung", datum: "2027-06-10" },
    });

    expect(geaendert.status).toBe(200);
    expect(fremdGeaendert.status).toBe(404);
    expect(await termineLesen(gabi)).toEqual([
      { id: eigener, themaId: themaGabi, themaName: "Pharmakologie", name: "Klausur", art: "pruefung", prioritaet: "normal", datum: "2027-06-10", uhrzeit: null, endeDatum: null, endeUhrzeit: null },
    ]);
    expect((await termineLesen(henri)).map((t) => t.name)).toEqual(["Testat"]);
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
