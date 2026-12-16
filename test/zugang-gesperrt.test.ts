import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { kontoAnlegen } from "../src/server/konto";
import { cookieAus, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
  await kontoAnlegen(u.auth, { benutzername: "bruno", startpasswort: "start-passwort-2" });
});
afterAll(async () => {
  await u.schliessen();
});

describe("Kein anderer Weg ins Konto", () => {
  test("falsches Passwort wird abgelehnt", async () => {
    const antwort = await u.anfrage("/api/auth/sign-in/username", {
      body: { username: "bruno", password: "falsches-passwort" },
    });
    expect(antwort.status).toBe(401);
  });

  test("freie Registrierung gibt es nicht", async () => {
    const antwort = await u.anfrage("/api/auth/sign-up/email", {
      body: { email: "neu@example.org", name: "neu", username: "neu", password: "irgendein-passwort" },
    });
    expect(antwort.status).toBe(404);
  });

  test("Login über Google gibt es nicht", async () => {
    const antwort = await u.anfrage("/api/auth/sign-in/social", { body: { provider: "google" } });
    expect(antwort.status).toBe(404);
  });

  test("Anmelden mit der Ersatz-E-Mail statt Benutzername geht nicht", async () => {
    const antwort = await u.anfrage("/api/auth/sign-in/email", {
      body: { email: "bruno@benutzername.turned.invalid", password: "start-passwort-2" },
    });
    expect(antwort.status).toBe(404);
  });

  test("ohne Anmeldung keine Daten", async () => {
    const antwort = await u.anfrage("/api/ich");
    expect(antwort.status).toBe(401);
  });

  test("Anfragen einer fremden Seite an den ersten Login lehnt der Server ab", async () => {
    await kontoAnlegen(u.auth, { benutzername: "cleo", startpasswort: "start-passwort-15" });
    const cookie = cookieAus(
      await u.anfrage("/api/auth/sign-in/username", { body: { username: "cleo", password: "start-passwort-15" } }),
    );
    const body = { neuesPasswort: "von-fremder-seite", sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } };

    const fremd = await u.anfrage("/api/erster-login", { cookie, body, ursprung: "https://boese.example" });
    const ohne = await u.anfrage("/api/erster-login", { cookie, body, ursprung: null });

    expect(fremd.status).toBe(403);
    expect(ohne.status).toBe(403);
    const ich: unknown = await (await u.anfrage("/api/ich", { cookie })).json();
    expect(ich).toMatchObject({ mussPasswortWechseln: true });
  });
});
