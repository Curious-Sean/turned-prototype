import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import { fehlerSchema } from "../src/shared/schemas";
import { fehlerform, schluesselSchwaerzen, unerwarteterFehler } from "../src/server/fehlergrund";
import { alleEreignisse, personAnmelden, umgebungErstellen, turnyFragen } from "./umgebung";

// Ticket 333: Jeder Fehler kommt mit Herkunft, Wortlaut der Ursache und ID zur Oberfläche.

describe("Grund eines Fehlers", () => {
  test("ein Fehler des Anbieters behält Anbieter, Modell, HTTP-Status und Wortlaut, ohne Schlüssel", async () => {
    const u = await umgebungErstellen([{ datei: "anbieter-fehler.json", status: 400 }]);
    const cookie = await personAnmelden(u, "ute");

    const ereignisse = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));

    const fehler = ereignisse.at(-1);
    expect(fehler).toMatchObject({
      art: "fehler",
      code: "turny_fehler",
      grund: { herkunft: "anbieter", quelle: "Anthropic", status: 400 },
    });
    const wortlaut = fehler?.art === "fehler" ? (fehler.grund?.wortlaut ?? "") : "";
    expect(wortlaut).toContain("content safety screening is temporarily unavailable");
    expect(wortlaut).not.toContain("AbCdEfGhIjKlMnOpQrStUv");
    expect(fehler?.art === "fehler" && fehler.grund?.modell).toBeTruthy();
    await u.schliessen();
  });

  test("was keine Route abfängt, kommt als 500 mit Grund aus Turned, Fehler der Routen bekommen ihren Grund", async () => {
    const app = new Hono();
    app.use("*", fehlerform);
    app.onError(unerwarteterFehler);
    app.get("/kaputt", () => {
      throw new Error("Spalte fehlt");
    });
    app.get("/fehlt", (c) => c.json({ code: "nicht_gefunden" }, 404));

    const kaputt = await app.request("/kaputt");
    const fehlt = await app.request("/fehlt");

    expect(kaputt.status).toBe(500);
    expect(fehlerSchema.parse(await kaputt.json())).toMatchObject({
      code: "unerwartet",
      grund: { herkunft: "turned", wortlaut: "Spalte fehlt", id: expect.stringMatching(/^[0-9a-f]{8}$/) as unknown },
    });
    expect(fehlerSchema.parse(await fehlt.json())).toMatchObject({ code: "nicht_gefunden", grund: { herkunft: "eingabe", wortlaut: "nicht_gefunden" } });
  });

  test("Zeichenfolgen wie API-Schlüssel werden zu …, UUIDs und gewöhnlicher Text bleiben", () => {
    const text =
      "invalid x-api-key sk-ant-api03-Abc123Def456Ghi789 for 3f1c2a9e-7b6d-4e8f-9a0b-1c2d3e4f5a6b, Bearer abcdefgh12345678, " +
      "deepgram 0123456789abcdef0123456789abcdef01234567, google AIzaSyA1b2C3d4E5f6G7h8I9j0K";
    expect(schluesselSchwaerzen(text)).toBe(
      "invalid x-api-key … for 3f1c2a9e-7b6d-4e8f-9a0b-1c2d3e4f5a6b, Bearer …, deepgram …, google …",
    );
  });
});
