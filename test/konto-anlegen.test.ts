import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { kontoAnlegen, passwortZuruecksetzen } from "../src/server/konto";
import { cookieAus, SCHLUESSEL_GEHEIMNIS, umgebungErstellen, type Umgebung } from "./umgebung";
import { kontoAnlegenBefehl, passwortZuruecksetzenBefehl } from "../scripts/konto-befehl";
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

/** Startet ein Skript als eigenen Prozess. Sparsam aufrufen: Jeder Start lädt den ganzen Server (Ticket 136). */
async function skriptStarten(name: string, argumente: string[], adminUrl: string): Promise<{ stdout: string }> {
  // Ein leerer Arbeitsordner, damit das Skript keine .env liest. Dasselbe Geheimnis wie die Testumgebung, denn das
  // Skript setzt damit die Passwörter der Rollen, und die gelten im ganzen Postgres-Server.
  const ordner = testordnerAnlegen("turned-konto-skript-");
  // BASE_URL setzt Vitest selbst auf "/", darum hier eine echte Adresse.
  const env = { ...process.env, DATABASE_URL: adminUrl, BETTER_AUTH_SECRET: inject("geheimnis"), SCHLUESSEL_GEHEIMNIS, BASE_URL: "http://localhost:3000" };
  try {
    return await promisify(execFile)(TSX, [fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)), ...argumente], { cwd: ordner, env });
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

describe("Skripte konto:anlegen und passwort:zuruecksetzen", () => {
  test("mit --administrator auf einen bestehenden Benutzernamen vergibt es nur die Rolle und legt kein zweites Konto an", async () => {
    const konten = async () =>
      (
        await db.query<{ id: string; administrator: boolean; password: string }>(
          "SELECT p.id, p.administrator, z.password FROM person p JOIN zugang z ON z.person_id = p.id ORDER BY p.id",
        )
      ).rows;
    const db = new pg.Client({ connectionString: u.verwaltungUrl });
    await db.connect();
    try {
      expect(await kontoAnlegenBefehl(u.auth, "paula", false)).toMatch(/^Konto angelegt\.\n {2}Benutzername: paula\n {2}Startpasswort: \S{16}$/);
      const { rows } = await db.query<{ id: string }>("SELECT id FROM person WHERE username = 'paula'");
      const id = rows[0]?.id;
      const vorher = await konten();

      const rolle = await skriptStarten("konto-anlegen.ts", ["Paula", "--administrator"], u.verwaltungUrl);

      expect(rolle.stdout).toBe("paula ist jetzt Administrator.\n");
      expect(vorher.find((z) => z.id === id)?.administrator).toBe(false);
      expect(await konten()).toEqual(vorher.map((z) => (z.id === id ? { ...z, administrator: true } : z)));
    } finally {
      await db.end();
    }
  }, 60_000);

  test("passwort:zuruecksetzen nennt das neue Startpasswort", async () => {
    await kontoAnlegen(u.auth, { benutzername: "olga", startpasswort: "start-passwort-136" });

    expect(await passwortZuruecksetzenBefehl(u.auth, "olga")).toMatch(/Startpasswort: \S{16}$/);
  });

  test("passwort:zuruecksetzen endet bei einem unbekannten Benutzernamen mit Fehler", async () => {
    await expect(skriptStarten("passwort-zuruecksetzen.ts", ["niemand"], u.verwaltungUrl)).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Kein Konto mit Benutzername niemand") as string,
    });
  }, 60_000);
});
