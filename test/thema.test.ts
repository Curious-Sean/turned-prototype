import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { themaSchema, themenUebersichtSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Thema anlegen, Schritte 1 und 2 von "Neues Thema", siehe 03-lernablauf.md und 02-datenmodell.md, "Rahmen eines Themas".

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

describe("Thema anlegen", () => {
  test("ein neues Thema hat den eingegebenen Rahmen, die Materialtreue ist ohne Wahl leer (Ticket 87)", async () => {
    const cookie = await personAnmelden(u, "jana");

    const angelegt = await u.anfrage("/api/themen", {
      cookie,
      body: {
        name: "Kardiologie",
        ordnerId: null,
        zweck: "pruefung",
        rahmen: {
          hintergrund: "für die Famulatur",
          setting: "mündliche Prüfung, 15 Minuten, Fallbesprechung",
          weglassen: "Kinderkardiologie",
          tiefenfilter: "wenn es die Behandlung ändert",
          exaktWerte: "Kalium 3,5 bis 5,0 mmol/l",
        },
      },
    });

    expect(angelegt.status).toBe(201);
    const { id } = themaSchema.parse(await angelegt.json());
    const gelesen = themaSchema.parse(await (await u.anfrage(`/api/themen/${id}`, { cookie })).json());
    expect(gelesen).toEqual({
      id,
      name: "Kardiologie",
      ordnerId: null,
      zweck: "pruefung",
      rahmen: {
        hintergrund: "für die Famulatur",
        setting: "mündliche Prüfung, 15 Minuten, Fallbesprechung",
        weglassen: "Kinderkardiologie",
        tiefenfilter: "wenn es die Behandlung ändert",
        exaktWerte: "Kalium 3,5 bis 5,0 mmol/l",
        materialtreue: null,
      },
      kurzbeschreibung: "",
      rahmenAn: true,
      lernzeitFaktor: null,
      exaktVorschlaege: [],
      fachzeichen: [],
      eLearning: null,
    });
  });
});

describe("Nur die eigene Person sieht ihre Themen", () => {
  test("eine andere Person findet das Thema weder in ihrer Liste noch über seine Adresse", async () => {
    const kira = await personAnmelden(u, "kira");
    const lars = await personAnmelden(u, "lars");
    const angelegt = await u.anfrage("/api/themen", { cookie: kira, body: { name: "Nephrologie" } });
    const { id } = themaSchema.parse(await angelegt.json());

    const listeLars = themenUebersichtSchema.parse(await (await u.anfrage("/api/themen", { cookie: lars })).json());
    const direkt = await u.anfrage(`/api/themen/${id}`, { cookie: lars });

    expect(listeLars.themen).toEqual([]);
    expect(direkt.status).toBe(404);
    const listeKira = themenUebersichtSchema.parse(await (await u.anfrage("/api/themen", { cookie: kira })).json());
    expect(listeKira.themen.map((t) => t.name)).toEqual(["Nephrologie"]);
  });
});

describe("Rahmen ändern", () => {
  test("ein geändertes Feld und eine andere Materialtreue gelten, die übrigen Felder bleiben", async () => {
    const cookie = await personAnmelden(u, "rosa");
    const { id } = themaSchema.parse(
      await (
        await u.anfrage("/api/themen", {
          cookie,
          body: { name: "Pharmakologie", rahmen: { weglassen: "Historisches", exaktWerte: "Halbwertszeiten" } },
        })
      ).json(),
    );

    const antwort = await u.anfrage(`/api/themen/${id}`, {
      cookie,
      methode: "PATCH",
      body: { rahmen: { weglassen: "Historisches, Preise", materialtreue: "normal" } },
    });

    expect(antwort.status).toBe(200);
    const gelesen = themaSchema.parse(await (await u.anfrage(`/api/themen/${id}`, { cookie })).json());
    expect(gelesen.rahmen).toEqual({
      hintergrund: "",
      setting: "",
      weglassen: "Historisches, Preise",
      tiefenfilter: "",
      exaktWerte: "Halbwertszeiten",
      materialtreue: "normal",
    });
  });

  test("eine Materialtreue ausserhalb von strikt, normal und flexibel lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "sven");
    const { id } = themaSchema.parse(await (await u.anfrage("/api/themen", { cookie, body: { name: "Chirurgie" } })).json());

    const antwort = await u.anfrage(`/api/themen/${id}`, {
      cookie,
      methode: "PATCH",
      body: { rahmen: { materialtreue: "locker" } },
    });

    expect(antwort.status).toBe(400);
  });
});
