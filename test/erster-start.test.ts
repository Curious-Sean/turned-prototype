import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { KeinSchluessel } from "../src/server/gateway";
import { konfigurationPruefen, umgebungLaden } from "../src/server/konfiguration";
import { administratorMachen } from "../src/server/konto";
import { modellseiteSchema } from "../src/shared/schemas";
import { modellwahlErstellen } from "../src/server/modellwahl";
import { testordnerAnlegen } from "../scripts/testablage";
import { alleEreignisse, personAnmelden, TESTKATALOG, umgebungErstellen, type Umgebung, turnyFragen } from "./umgebung";

// Ticket 70: turned startet ohne vorbereitete `.env`.

let ordner: string | undefined;
let u: Umgebung | undefined;
afterEach(async () => {
  if (ordner) rmSync(ordner, { recursive: true, force: true });
  ordner = undefined;
  await u?.schliessen();
  u = undefined;
});

function envDatei(): string {
  ordner = testordnerAnlegen("turned-test-env-");
  return join(ordner, ".env");
}

describe("Geheimnis beim ersten Start", () => {
  test.each(["BETTER_AUTH_SECRET", "SCHLUESSEL_GEHEIMNIS"])("fehlt %s, erzeugt turned eines mit mindestens 32 Zeichen, das nach einem Neustart gleich bleibt", (name) => {
    const datei = envDatei();

    const erster = umgebungLaden(datei, {})[name];
    // Leer aus der Umgebung, wie eine leere Zeile in der .env neben compose.yaml.
    const nachNeustart = umgebungLaden(datei, { [name]: "" })[name];

    expect(erster?.length).toBeGreaterThanOrEqual(32);
    expect(nachNeustart).toBe(erster);
  });

  test("übrige Zeilen in .env bleiben, ein gesetztes Geheimnis bleibt unverändert", () => {
    const datei = envDatei();
    writeFileSync(datei, "PORT=3001");

    expect(umgebungLaden(datei, {}).PORT).toBe("3001");
    expect(readFileSync(datei, "utf8")).toMatch(/^PORT=3001\nBETTER_AUTH_SECRET=/);
    expect(umgebungLaden(datei, { BETTER_AUTH_SECRET: "aus-der-umgebung" }).BETTER_AUTH_SECRET).toBe("aus-der-umgebung");
  });
});

describe("Datenbank ohne DATABASE_URL", () => {
  const geheimnis = { BETTER_AUTH_SECRET: "x".repeat(32) };

  test("in der Entwicklung nimmt turned die lokale Datenbank aus npm run dev:db", () => {
    expect(konfigurationPruefen(geheimnis).DATABASE_URL).toBe("postgres://postgres:postgres@127.0.0.1:5433/postgres");
  });

  test("in production bleibt DATABASE_URL Pflicht, mit klarer Meldung", () => {
    expect(() => konfigurationPruefen({ ...geheimnis, NODE_ENV: "production" })).toThrow(
      "DATABASE_URL fehlt. In production ist sie Pflicht",
    );
  });
});

describe("Ohne API-Schlüssel", () => {
  test("Turny meldet \"Kein Schlüssel eingerichtet\", und kein Aufruf geht an einen Anbieter", async () => {
    u = await umgebungErstellen([], undefined, { modellUmgebung: {} });
    const cookie = await personAnmelden(u, "kim");

    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect(ereignisse).toMatchObject([{ art: "fehler", code: "kein_schluessel" }]);
    expect(u.api.anfragen).toHaveLength(0);
  });
});

/** Ein Schlüssel, wie ihn der Administrator auf der Seite "Modelle" einträgt. Nur für Tests. */
const SCHLUESSEL = "sk-ant-test-aus-dem-browser-1234";

async function administratorAnmelden(umgebung: Umgebung, benutzername: string): Promise<string> {
  const cookie = await personAnmelden(umgebung, benutzername);
  await administratorMachen(umgebung.auth, benutzername);
  return cookie;
}

describe("Schlüssel im Browser", () => {
  test("Turny antwortet mit dem eingetragenen Schlüssel, die Datenbank hält ihn nur verschlüsselt", async () => {
    u = await umgebungErstellen(["hallo.sse"], undefined, { modellUmgebung: {} });
    const cookie = await administratorAnmelden(u, "ada");

    const speichern = await u.anfrage("/api/admin/schluessel/anthropic", { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });
    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect(speichern.status).toBe(200);
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    expect(u.api.kopfzeilen[0]?.get("x-api-key")).toBe(SCHLUESSEL);
    const { rows } = await u.db.pool.query<{ schluessel: string }>("SELECT schluessel FROM anbieterschluessel");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.schluessel).not.toContain(SCHLUESSEL);
  });

  test("ein Backup der Datenbank ohne das Geheimnis aus .env verrät den Schlüssel nicht", async () => {
    u = await umgebungErstellen([], undefined, { modellUmgebung: {} });
    const cookie = await administratorAnmelden(u, "bea");
    await u.anfrage("/api/admin/schluessel/anthropic", { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });

    const fremdesGeheimnis = modellwahlErstellen({
      db: u.db,
      umgebung: { BETTER_AUTH_SECRET: "ein-ganz-anderes-geheimnis-mit-32-zeichen" },
      katalog: TESTKATALOG,
    });

    await expect(fremdesGeheimnis.zugang("gut")).rejects.toBeInstanceOf(KeinSchluessel);
  });
});

describe("Schlüssel aus Umgebung und Datenbank", () => {
  test("steht für einen Anbieter beides da, gilt der aus der Umgebung, und die Seite sagt das, ohne einen ganz zu zeigen", async () => {
    const ausUmgebung = "sk-ant-aus-der-umgebung-abcd";
    u = await umgebungErstellen([], undefined, { modellUmgebung: { ANTHROPIC_API_KEY: ausUmgebung } });
    const cookie = await administratorAnmelden(u, "cleo");

    const antwort = await u.anfrage("/api/admin/schluessel/anthropic", { cookie, methode: "PUT", body: { schluessel: SCHLUESSEL } });
    const text = await antwort.text();
    const seite = modellseiteSchema.parse(JSON.parse(text));

    expect(await u.modellwahl.zugang("gut")).toMatchObject({ schluessel: ausUmgebung });
    expect(seite.schluessel.find((s) => s.anbieter === "anthropic")).toEqual({
      anbieter: "anthropic",
      gilt: "umgebung",
      umgebung: { endung: "abcd" },
      gespeichert: { endung: "1234", lesbar: true },
    });
    expect(text).not.toContain(ausUmgebung);
    expect(text).not.toContain(SCHLUESSEL);
  });
});
