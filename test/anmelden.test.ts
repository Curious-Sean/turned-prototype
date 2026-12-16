import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { kontoAnlegen } from "../src/server/konto";
import { cookieAus, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

describe("Anmelden mit Benutzername", () => {
  test("eine vom Gründer angelegte Person meldet sich mit Benutzername und Startpasswort an", async () => {
    await kontoAnlegen(u.auth, { benutzername: "anna", startpasswort: "start-passwort-1" });

    const antwort = await u.anfrage("/api/auth/sign-in/username", {
      body: { username: "anna", password: "start-passwort-1" },
    });

    expect(antwort.status).toBe(200);
    const ich = await u.anfrage("/api/ich", { cookie: cookieAus(antwort) });
    expect(await ich.json()).toMatchObject({ benutzername: "anna" });
  });
});
