import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { kontoAnlegen, passwortZuruecksetzen } from "../src/server/konto";
import { cookieAus, datenbankAusVorlage, datenbankLoeschen, umgebungErstellen, type Umgebung } from "./umgebung";
import { testordnerAnlegen } from "../scripts/testablage";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

describe("Konto anlegen durch den Gründer", () => {
  test("ein Benutzername lässt sich nur einmal vergeben", async () => {
    await kontoAnlegen(u.auth, { benutzername: "jonas", startpasswort: "start-passwort-10" });

    await expect(kontoAnlegen(u.auth, { benutzername: "jonas", startpasswort: "anderes-passwort" })).rejects.toThrow();
  });

  test("Grossbuchstaben im Benutzernamen werden klein, die Anmeldung klappt in beiden Schreibweisen", async () => {
    await kontoAnlegen(u.auth, { benutzername: "Klara", startpasswort: "start-passwort-11" });

    for (const name of ["klara", "KLARA"]) {
      const antwort = await u.anfrage("/api/auth/sign-in/username", { body: { username: name, password: "start-passwort-11" } });
      expect(antwort.status).toBe(200);
    }
  });

  test("Benutzernamen mit Leerzeichen oder E-Mail-Form werden abgelehnt", async () => {
    await expect(kontoAnlegen(u.auth, { benutzername: "lea maria", startpasswort: "start-passwort-12" })).rejects.toThrow();
    await expect(kontoAnlegen(u.auth, { benutzername: "lea@example.org", startpasswort: "start-passwort-12" })).rejects.toThrow();
  });
});

describe("Passwort zurücksetzen (Ticket 538)", () => {
  test("altes Passwort und Sitzungen gelten nicht mehr, nach dem Wechsel sind die Daten da", async () => {
    const anmelden = async (passwort: string) => {
      const antwort = await u.anfrage("/api/auth/sign-in/username", { body: { username: "vera", password: passwort } });
      return { status: antwort.status, cookie: cookieAus(antwort) };
    };
    const wechseln = (cookie: string, neuesPasswort: string) =>
      u.anfrage("/api/erster-login", {
        cookie,
        body: { neuesPasswort, sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } },
      });
    await kontoAnlegen(u.auth, { benutzername: "vera", startpasswort: "start-passwort-538" });
    const alt = await anmelden("start-passwort-538");
    expect((await wechseln(alt.cookie, "vergessenes-passwort")).status).toBe(204);
    expect((await u.anfrage("/api/ich", { cookie: alt.cookie, methode: "PATCH", body: { hintergrund: "Medizin" } })).ok).toBe(true);

    const { startpasswort } = await passwortZuruecksetzen(u.auth, "Vera");

    expect((await u.anfrage("/api/ich", { cookie: alt.cookie })).status).toBe(401);
    expect((await anmelden("vergessenes-passwort")).status).toBe(401);
    const neu = await anmelden(startpasswort);
    expect(neu.status).toBe(200);
    expect((await u.anfrage("/api/themen", { cookie: neu.cookie })).status).toBe(403);
    expect((await wechseln(neu.cookie, "neues-eigenes-passwort")).status).toBe(204);
    expect(await (await u.anfrage("/api/ich", { cookie: neu.cookie })).json()).toMatchObject({
      hintergrund: "Medizin",
      mussPasswortWechseln: false,
      offeneZustimmungen: [],
    });
  });

  test("ein unbekannter Benutzername wird abgelehnt", async () => {
    await expect(passwortZuruecksetzen(u.auth, "niemand")).rejects.toThrow("Kein Konto mit Benutzername niemand");
  });
});

const TSX = fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url));
const SKRIPT = fileURLToPath(new URL("../scripts/konto-anlegen.ts", import.meta.url));
const ZURUECKSETZEN = fileURLToPath(new URL("../scripts/passwort-zuruecksetzen.ts", import.meta.url));

describe("Skripte konto:anlegen und passwort:zuruecksetzen", () => {
  test("mit --administrator auf einen bestehenden Benutzernamen vergibt es nur die Rolle und legt kein zweites Konto an", async () => {
    const { adminUrl } = await datenbankAusVorlage();
    // Ein leerer Arbeitsordner, damit das Skript keine .env liest. Dasselbe Geheimnis wie die Testumgebung, denn das
    // Skript setzt damit die Passwörter der Rollen, und die gelten im ganzen Postgres-Server.
    const ordner = testordnerAnlegen("turned-konto-skript-");
    // BASE_URL setzt Vitest selbst auf "/", darum hier eine echte Adresse.
    const env = { ...process.env, DATABASE_URL: adminUrl, BETTER_AUTH_SECRET: inject("geheimnis"), BASE_URL: "http://localhost:3000" };
    const skript = (...argumente: string[]) => promisify(execFile)(TSX, [SKRIPT, ...argumente], { cwd: ordner, env });
    const db = new pg.Client({ connectionString: adminUrl });
    await db.connect();
    try {
      const angelegt = await skript("paula");
      expect(angelegt.stdout).toContain("Konto angelegt.");
      const vorher = await db.query<{ id: string; password: string }>("SELECT p.id, z.password FROM person p JOIN zugang z ON z.person_id = p.id");

      const rolle = await skript("Paula", "--administrator");

      expect(rolle.stdout).toBe("paula ist jetzt Administrator.\n");
      const nachher = await db.query("SELECT p.id, p.administrator, z.password FROM person p JOIN zugang z ON z.person_id = p.id");
      expect(nachher.rows).toEqual(vorher.rows.map((z) => ({ ...z, administrator: true })));

      // Ticket 538: im selben Test, weil jeder Start von tsx lange dauert.
      const zurueck = (name: string) => promisify(execFile)(TSX, [ZURUECKSETZEN, name], { cwd: ordner, env });
      expect((await zurueck("paula")).stdout).toMatch(/Startpasswort: \S{16}\n/);
      await expect(zurueck("niemand")).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("Kein Konto mit Benutzername niemand") as string });
    } finally {
      await db.end();
      rmSync(ordner, { recursive: true, force: true });
      await datenbankLoeschen(adminUrl);
    }
  }, 300_000); // Startet tsx viermal. Im Container auf dem Windows-Ordner dauert ein Start bis 2 Minuten.
});
