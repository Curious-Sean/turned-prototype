import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { konfigurationPruefen, umgebungLaden } from "../src/server/konfiguration";
import { testordnerAnlegen } from "../scripts/testablage";
import { alleEreignisse, personAnmelden, umgebungErstellen, type Umgebung, turnyFragen } from "./umgebung";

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
    // Leer aus der Umgebung gilt wie nicht gesetzt.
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
    u = await umgebungErstellen([], undefined, { ohneSchluessel: true });
    const cookie = await personAnmelden(u, "kim");

    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    expect(ereignisse).toMatchObject([{ art: "fehler", code: "kein_schluessel" }]);
    expect(u.api.anfragen).toHaveLength(0);
  });
});
