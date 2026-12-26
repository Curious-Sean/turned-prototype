import { afterEach, describe, expect, test } from "vitest";
import { exaktWerteFuerPruefung, exaktWerteFuerTurny, vorschlaegeAnnehmen } from "../src/server/exakt-werte";
import { verbrauchLesen } from "../src/server/gateway";
import { fragePruefen } from "../src/server/fragepruefung";
import { themaSchema } from "../src/shared/schemas";
import { hochladen, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 420: Die Person umschreibt ihre Exakt-Werte, Turny schlägt die Zahlen aus dem Material vor.

const MATERIAL = [
  {
    dateiname: "elektrolyte.pdf",
    seiten: [
      { nr: 1, text: "Elektrolyte im Serum" },
      { nr: 2, text: "Kalium: 3,5–5,0 mmol/l. Natrium: 135–145 mmol/l." },
    ],
  },
  { dateiname: "saeure-basen.pdf", seiten: [{ nr: 1, text: "pH arteriell 7,35 bis 7,45" }] },
];

describe("Der Code nimmt nur Zahlen an, die auf der Seite ihrer Fundstelle stehen", () => {
  test("eine Zahl auf ihrer Seite bleibt, eine Zahl von einer anderen Seite oder erfunden fällt weg", () => {
    const angenommen = vorschlaegeAnnehmen(
      [
        { wert: "3,5–5,0 mmol/l", bedeutung: "Normwert Kalium im Serum", fundstelle: "D1 S. 2" },
        { wert: "135–145 mmol/l", bedeutung: "Normwert Natrium", fundstelle: "D1 S. 1" },
        { wert: "2,2–2,6 mmol/l", bedeutung: "Normwert Calcium", fundstelle: "D1 S. 2" },
        { wert: "7,35–7,45", bedeutung: "Normaler arterieller pH", fundstelle: "D2 S. 1" },
        { wert: "4 mmol/l", bedeutung: "Kalium", fundstelle: "D3 S. 1" },
      ],
      MATERIAL,
      [],
    );

    expect(angenommen).toEqual([
      { wert: "3,5–5,0 mmol/l", bedeutung: "Normwert Kalium im Serum", fundstelle: "S. 2", dokument: "elektrolyte.pdf", gestrichen: false },
      { wert: "7,35–7,45", bedeutung: "Normaler arterieller pH", fundstelle: "S. 1", dokument: "saeure-basen.pdf", gestrichen: false },
    ]);
  });

  test("neu geholte Vorschläge kommen hinzu, schon angenommene und gestrichene bleiben, wie sie sind", () => {
    const bisher = [
      { wert: "3,5–5,0 mmol/l", bedeutung: "Kalium", fundstelle: "S. 2", dokument: "elektrolyte.pdf", gestrichen: false },
      { wert: "135–145 mmol/l", bedeutung: "Natrium", fundstelle: "S. 2", dokument: "elektrolyte.pdf", gestrichen: true },
    ];

    const angenommen = vorschlaegeAnnehmen(
      [
        { wert: "135 – 145 mmol/l", bedeutung: "Natrium im Serum", fundstelle: "D1 S. 2" },
        { wert: "7,35–7,45", bedeutung: "pH", fundstelle: "D2 S. 1" },
      ],
      MATERIAL,
      bisher,
    );

    expect(angenommen).toEqual([
      ...bisher,
      { wert: "7,35–7,45", bedeutung: "pH", fundstelle: "S. 1", dokument: "saeure-basen.pdf", gestrichen: false },
    ]);
  });
});

describe("Angenommene Zahlen gelten als Exakt-Werte, gestrichene nicht", () => {
  const thema = {
    exaktWerte: "alle Normwerte der Elektrolyte",
    exaktVorschlaege: [
      { wert: "3,5–5,0 mmol/l", bedeutung: "Normwert Kalium", fundstelle: "S. 2", dokument: "elektrolyte.pdf", gestrichen: false },
      { wert: "135–145 mmol/l", bedeutung: "Normwert Natrium", fundstelle: "S. 2", dokument: "elektrolyte.pdf", gestrichen: true },
    ],
  };

  function pruefen(wortlaut: string) {
    return fragePruefen(
      { lernziel: "L1", eigenschaften: [], punkte: [{ wortlaut, fundstelle: null }] },
      { lernziele: ["L1"], exaktWerte: exaktWerteFuerPruefung(thema), materialtreue: "flexibel", stelleLesen: () => null },
    ).maengel;
  }

  test("die Prüfung lässt eine angenommene Zahl durch und lehnt eine gestrichene ab", () => {
    expect(pruefen("Kalium liegt normal bei 3,5–5,0 mmol/l")).toEqual([]);
    expect(pruefen("Natrium liegt normal bei 135–145 mmol/l")).toEqual([{ art: "zahl", punkt: 1, zahl: "135–145" }]);
  });

  test("Turny sieht die angenommenen Zahlen und eigene Ziffern, die Umschreibung ohne Ziffern nicht", () => {
    expect(exaktWerteFuerTurny(thema)).toBe("3,5–5,0 mmol/l (Normwert Kalium)");
    expect(exaktWerteFuerTurny({ exaktWerte: "Calcium 2,2–2,6 mmol/l\nalle Grenzwerte", exaktVorschlaege: [] })).toBe(
      "Calcium 2,2–2,6 mmol/l",
    );
    expect(exaktWerteFuerTurny({ exaktWerte: "alle Grenzwerte", exaktVorschlaege: [] })).toBe("");
  });
});

describe("Turny schlägt zur Umschreibung die Zahlen aus dem Material vor", () => {
  let u: Umgebung | null = null;
  afterEach(async () => {
    await u?.schliessen();
    u = null;
  });

  const SKRIPT = { name: "elektrolyte.txt", daten: "Normwerte im Serum: Kalium 3,5–5,0 mmol/l, Natrium 135–145 mmol/l." };

  async function themaMitUmschreibung(umgebung: Umgebung, cookie: string, exaktWerte: string): Promise<string> {
    const angelegt = await umgebung.anfrage("/api/themen", { cookie, body: { name: "Elektrolyte", rahmen: { exaktWerte } } });
    const themaId = themaSchema.parse(await angelegt.json()).id;
    expect((await hochladen(umgebung, cookie, themaId, SKRIPT)).status).toBe(201);
    return themaId;
  }

  test("eine Umschreibung ohne Ziffern führt zu Zahlen mit Fundstelle, eine Zahl ohne Beleg fällt weg", async () => {
    u = await umgebungErstellen(["exakt-werte-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "elena");
    const themaId = await themaMitUmschreibung(u, cookie, "alle Normwerte der Elektrolyte");

    const antwort = await u.anfrage(`/api/themen/${themaId}/exakt-werte/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    expect(themaSchema.parse(await antwort.json()).exaktVorschlaege).toEqual([
      { wert: "3,5–5,0 mmol/l", bedeutung: "Normwert Kalium im Serum", fundstelle: "S. 1", dokument: "elektrolyte.txt", gestrichen: false },
      { wert: "135–145 mmol/l", bedeutung: "Normwert Natrium im Serum", fundstelle: "S. 1", dokument: "elektrolyte.txt", gestrichen: false },
    ]);
    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain("<umschreibung>\\nalle Normwerte der Elektrolyte\\n</umschreibung>");
    expect(anfrage).toContain("Kalium 3,5–5,0 mmol/l");
    const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
    const verbrauch = await verbrauchLesen(u.db, sitzung?.user.id ?? "");
    expect(verbrauch.map((v) => v.zweck)).toEqual(["exakt_werte"]);
  });

  test("die Person streicht eine Zahl und holt sie zurück", async () => {
    u = await umgebungErstellen(["exakt-werte-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "emil");
    const themaId = await themaMitUmschreibung(u, cookie, "Normwerte");
    await u.anfrage(`/api/themen/${themaId}/exakt-werte/vorschlag`, { cookie, body: {} });

    const gestrichen = await u.anfrage(`/api/themen/${themaId}/exakt-werte`, {
      cookie,
      methode: "PATCH",
      body: { wert: "135–145 mmol/l", gestrichen: true },
    });
    expect(themaSchema.parse(await gestrichen.json()).exaktVorschlaege.map((v) => v.gestrichen)).toEqual([false, true]);

    const zurueck = await u.anfrage(`/api/themen/${themaId}/exakt-werte`, {
      cookie,
      methode: "PATCH",
      body: { wert: "135–145 mmol/l", gestrichen: false },
    });
    expect(themaSchema.parse(await zurueck.json()).exaktVorschlaege.map((v) => v.gestrichen)).toEqual([false, false]);
  });

  test("ohne Umschreibung entsteht kein Modellaufruf", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "ella");
    const themaId = await themaMitUmschreibung(u, cookie, "");

    const antwort = await u.anfrage(`/api/themen/${themaId}/exakt-werte/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(400);
    expect(u.api.anfragen).toEqual([]);
  });
});
