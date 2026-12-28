import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { kontoAnlegen } from "../src/server/konto";
import { loginbremseErstellen } from "../src/server/loginbremse";
import { umgebungErstellen, type Umgebung } from "./umgebung";

describe("Login-Bremse (Ticket 523)", () => {
  /** So viele Passwörter kann jemand in einer Stunde prüfen lassen, der bei jeder Pause sofort weitermacht. */
  function proStunde(adresse: (i: number) => string): number {
    let zeit = 0;
    let geprueft = 0;
    const bremse = loginbremseErstellen(() => new Date(zeit));
    for (let i = 0; zeit < 3_600_000; i++) {
      const { warteMs } = bremse.versuch(adresse(i), "anna");
      if (warteMs === 0) geprueft++;
      zeit += Math.max(warteMs, 10);
    }
    return geprueft;
  }

  test("ein Angreifer prüft von einer Adresse höchstens rund einen Versuch pro Minute, von vielen einen alle fünf Sekunden", () => {
    expect(proStunde(() => "a")).toBeLessThan(75);
    expect(proStunde((i) => `adresse-${String(i)}`)).toBeLessThan(760);
  });

  test("die Person kommt von ihrer Adresse aus herein, während ein Angreifer von einer anderen gebremst ist", () => {
    const bremse = loginbremseErstellen(() => new Date(0));
    for (let i = 0; i < 20; i++) bremse.versuch("angreifer", "anna");
    expect(bremse.versuch("angreifer", "anna").warteMs).toBeGreaterThan(0);
    expect(bremse.versuch("zuhause", "anna").warteMs).toBe(0);
  });

  test("gelungene Anmeldungen zählen nicht", () => {
    const bremse = loginbremseErstellen(() => new Date(0));
    for (let i = 0; i < 100; i++) {
      const versuch = bremse.versuch("a", "anna");
      expect(versuch.warteMs).toBe(0);
      versuch.gelungen();
    }
  });
});

describe("Anmelden mit Bremse", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen();
    await kontoAnlegen(u.auth, { benutzername: "anna", startpasswort: "start-passwort-1" });
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("ein wechselnder x-forwarded-for umgeht sie nicht, auch nicht mit anderer Schreibweise des Namens", async () => {
    const versuchen = (i: number) =>
      u.app.request("http://localhost:3000/api/auth/sign-in/username", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": `203.0.113.${String(i)}` },
        body: JSON.stringify({ username: i % 2 ? "anna" : "ANNA", password: "falsch-falsch" }),
      });
    const status: number[] = [];
    for (let i = 1; i <= 7; i++) status.push((await versuchen(i)).status);
    expect(status).toEqual([401, 401, 401, 401, 401, 429, 429]);
  });

  test("ein Formular statt JSON kommt nicht an der Bremse vorbei", async () => {
    const antwort = await u.app.request("http://localhost:3000/api/auth/sign-in/username", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://localhost:3000" },
      body: "username=anna&password=start-passwort-1",
    });
    expect(antwort.status).toBe(400);
  });
});

describe("Anmelden hinter einem Vermittler (Ticket 541)", () => {
  const VERMITTLER = "172.30.0.2";
  let direkt: Umgebung;
  let server: Umgebung;
  beforeAll(async () => {
    direkt = await umgebungErstellen();
    server = await umgebungErstellen([], undefined, { vertrauterVermittler: VERMITTLER });
    for (const u of [direkt, server]) await kontoAnlegen(u.auth, { benutzername: "anna", startpasswort: "start-passwort-1" });
  });
  afterAll(async () => {
    await direkt.schliessen();
    await server.schliessen();
  });

  /** Ein falsches Passwort über eine Verbindung von `verbindung`, mit dem Kopf `weitergeleitet`. */
  const falsch = async (u: Umgebung, verbindung: string, weitergeleitet: string) => {
    const antwort = await u.app.request(
      "http://localhost:3000/api/auth/sign-in/username",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": weitergeleitet },
        body: JSON.stringify({ username: "anna", password: "falsch-falsch" }),
      },
      { incoming: { socket: { remoteAddress: verbindung } } },
    );
    return antwort.status;
  };
  /** Sechs Versuche, jeder mit einer anderen Adresse im Kopf. Der sechste wird gebremst, wenn sie als eine Person zählen. */
  const sechster = async (u: Umgebung, verbindung: string, kopf: (i: number) => string) => {
    let status = 0;
    for (let i = 1; i <= 6; i++) status = await falsch(u, verbindung, kopf(i));
    return status;
  };

  test("ohne die Einstellung zählt nur die Verbindung, auch vom Vermittler aus", async () => {
    expect(await sechster(direkt, VERMITTLER, (i) => `203.0.113.${String(i)}`)).toBe(429);
  });

  test("mit der Einstellung zählt die Adresse, die der Vermittler nennt, nur in Verbindungen von ihm", async () => {
    // Wer am Vermittler vorbei verbindet, wählt seine Adresse nicht selbst.
    expect(await sechster(server, "198.51.100.7", (i) => `203.0.113.${String(i)}`)).toBe(429);
    // Den letzten Eintrag schreibt der Vermittler, alles davor kann erfunden sein. So sieht Node eine IPv4-Adresse oft.
    expect(await sechster(server, `::ffff:${VERMITTLER}`, (i) => `203.0.113.${String(i)}, 192.0.2.1`)).toBe(429);
    // Eine andere Person hinter demselben Vermittler ist nicht gebremst.
    expect(await falsch(server, `::ffff:${VERMITTLER}`, "192.0.2.2")).toBe(401);
  });
});
