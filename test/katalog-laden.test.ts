import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { datenbankVerbinden, type Datenbank } from "../src/server/db/client";
import { KATALOG_URL, katalogPruefen, katalogStarten, type Katalogdaten } from "../src/server/gateway/katalog";
import { datenbankAusVorlage, datenbankLoeschen } from "./umgebung";

// Laden des Modellkatalogs beim Start und einmal am Tag, Ticket 56. Statt models.dev antwortet `holen` mit dem Auszug
// im Testordner. Die Kopie im Repo ersetzt hier ein Auszug, in dem Claude Opus 5.5 einen anderen Preis hat.

const ROH: unknown = JSON.parse(readFileSync(new URL("katalog/models-dev.json", import.meta.url), "utf8"));

/** Der Auszug mit einem anderen Eingabepreis für Claude Opus 5.5, damit man sieht, welche Fassung gilt. */
function mitOpusEingabe(eingabe: number): unknown {
  const roh = structuredClone(ROH) as { anthropic: { models: { "claude-opus-5-5": { cost: { input: number } } } } };
  roh.anthropic.models["claude-opus-5-5"].cost.input = eingabe;
  return roh;
}

function geprueft(roh: unknown): Katalogdaten {
  const daten = katalogPruefen(roh);
  if (!daten) throw new Error("Auszug besteht das Schema nicht");
  return daten;
}

const KOPIE = geprueft(mitOpusEingabe(1));

type Holen = (url: string, init: RequestInit) => Promise<Response>;
const antwortet = (roh: unknown): Holen => () => Promise.resolve(Response.json(roh));
const nichtErreichbar: Holen = () => Promise.reject(new TypeError("fetch failed"));

let adminUrl: string;
let db: Datenbank;
beforeEach(async () => {
  const neu = await datenbankAusVorlage();
  adminUrl = neu.adminUrl;
  db = datenbankVerbinden(neu.verbindungen.app);
});
afterEach(async () => {
  await db.schliessen();
  await datenbankLoeschen(adminUrl);
});

/** Startet den Katalog ohne echten Takt und ohne Meldungen und wartet auf den ersten Abruf. Gibt den Katalog und die Arbeit des täglichen Takts zurück. */
async function starten(holen: Holen) {
  const takt: { arbeit?: () => Promise<void>; ms?: number } = {};
  const { katalog, ersterAbruf } = await katalogStarten({
    db,
    holen,
    kopie: KOPIE,
    wiederholen: (arbeit, ms) => {
      takt.arbeit = arbeit;
      takt.ms = ms;
    },
    melden: () => undefined,
  });
  await ersterAbruf;
  return { katalog, takt };
}

const opusEingabe = (k: Awaited<ReturnType<typeof starten>>["katalog"]) => k.preis("anthropic", "claude-opus-5-5")?.eingabe;

describe("Modellkatalog laden", () => {
  test("ohne geladene Fassung gilt die Kopie im Repo", async () => {
    const { katalog } = await starten(nichtErreichbar);

    expect(opusEingabe(katalog)).toBe(1);
  });

  // Ticket 743
  test("der Start wartet nicht auf models.dev, bis dahin gilt die Fassung von vorher", async () => {
    const katalog = await Promise.race([
      katalogStarten({ db, holen: () => new Promise(() => undefined), kopie: KOPIE, wiederholen: () => undefined }).then((k) => k.katalog),
      new Promise<null>((fertig) => setTimeout(() => { fertig(null); }, 2_000)),
    ]);

    expect(katalog?.preis("anthropic", "claude-opus-5-5")?.eingabe).toBe(1);
  });

  test("der Server lädt den Katalog beim Start", async () => {
    const { katalog } = await starten(antwortet(ROH));

    expect(opusEingabe(katalog)).toBe(4);
  });

  test("die letzte gültige Fassung bleibt in der Datenbank und gilt nach einem Neustart ohne Netz", async () => {
    await starten(antwortet(ROH));

    const { katalog } = await starten(nichtErreichbar);

    expect(opusEingabe(katalog)).toBe(4);
  });

  test("danach lädt er einmal am Tag, und die neue Fassung gilt sofort", async () => {
    const neu = mitOpusEingabe(8);
    let antwort: unknown = ROH;
    const { katalog, takt } = await starten(() => Promise.resolve(Response.json(antwort)));

    antwort = neu;
    await takt.arbeit?.();

    expect(takt.ms).toBe(24 * 60 * 60 * 1000);
    expect(opusEingabe(katalog)).toBe(8);
  });

  test("eine Antwort, die das zod-Schema nicht besteht, ersetzt nichts, auch nicht in der Datenbank", async () => {
    let antwort: unknown = ROH;
    const { katalog, takt } = await starten(() => Promise.resolve(Response.json(antwort)));

    antwort = { anthropic: { models: { kaputt: { id: 1 } } } };
    await takt.arbeit?.();
    const nachNeustart = await starten(nichtErreichbar);

    expect(opusEingabe(katalog)).toBe(4);
    expect(opusEingabe(nachNeustart.katalog)).toBe(4);
  });

  test("eine Antwort mit Fehlerstatus ersetzt nichts", async () => {
    const { katalog } = await starten(() => Promise.resolve(new Response("Bad Gateway", { status: 502 })));

    expect(opusEingabe(katalog)).toBe(1);
  });

  test("der Abruf sendet keine Daten über Personen: nur die feste Adresse, ohne Kopfzeilen und ohne Inhalt", async () => {
    const abrufe: { url: string; init: RequestInit }[] = [];

    await starten((url, init) => {
      abrufe.push({ url, init });
      return Promise.resolve(Response.json(ROH));
    });

    expect(abrufe).toHaveLength(1);
    expect(abrufe[0]?.url).toBe(KATALOG_URL);
    expect(KATALOG_URL).toBe("https://models.dev/api.json");
    expect(Object.keys(abrufe[0]?.init ?? {})).toEqual(["signal"]);
  });
});
