import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ichSchema } from "../src/shared/schemas";
import { kontoAnlegen, kontoOeffnen } from "../src/server/konto";
import { idAus, MERKMAL, personAnmelden, umgebungErstellen, URSPRUNG, type Umgebung } from "./umgebung";

// Ticket 696, ADR 0016: Turned öffnet ohne Login. Der Server antwortet nur dem Fenster der App, auch wenn eine Webseite oder
// ein anderes Programm den Port kennt.

describe("Zugang zum Server", () => {
  let u: Umgebung;
  let cookie: string;
  beforeAll(async () => {
    u = await umgebungErstellen();
    cookie = await personAnmelden(u, "mia");
  });
  afterAll(async () => {
    await u.schliessen();
  });

  const thema = { name: "Kardiologie" };
  const code = async (antwort: Response) => [antwort.status, ((await antwort.json()) as { code: string }).code];

  test("das Fenster der App liest und schreibt", async () => {
    expect((await u.anfrage("/api/ich", { cookie, ursprung: null })).status).toBe(200);
    expect((await u.anfrage("/api/themen", { cookie, body: thema })).status).toBe(201);
  });

  test("eine fremde Herkunft bekommt nichts, auch mit dem richtigen Merkmal", async () => {
    for (const ursprung of ["https://example.org", "http://localhost:3001", "http://127.0.0.1:9999", "null"]) {
      expect(await code(await u.anfrage("/api/ich", { cookie, ursprung })), ursprung).toEqual([403, "fremde_herkunft"]);
      expect(await code(await u.anfrage("/api/themen", { cookie, ursprung, body: thema })), ursprung).toEqual([403, "fremde_herkunft"]);
    }
  });

  test("ohne Herkunft lässt der Server nichts ändern", async () => {
    expect(await code(await u.anfrage("/api/themen", { cookie, ursprung: null, body: thema }))).toEqual([403, "fremde_herkunft"]);
    expect(await code(await u.anfrage("/api/konto", { cookie, ursprung: null, methode: "DELETE" }))).toEqual([403, "fremde_herkunft"]);
  });

  test("ohne das Merkmal der App oder mit einem falschen bekommt niemand etwas, auch nicht mit der richtigen Herkunft", async () => {
    for (const merkmal of [null, "", `${MERKMAL}x`, MERKMAL.slice(1)]) {
      expect(await code(await u.anfrage("/api/ich", { cookie, merkmal, ursprung: null }))).toEqual([401, "kein_zugang"]);
      expect(await code(await u.anfrage("/api/themen", { cookie, merkmal, body: thema }))).toEqual([401, "kein_zugang"]);
    }
  });

  test("jede Adresse unter /api verlangt das Merkmal, ausser Handyfoto und Rückkehr von ChatGPT", async () => {
    const wege = u.app.routes.filter((r) => r.path.startsWith("/api/") && !r.path.includes("*") && r.method !== "ALL");
    const offen = new Set<string>();
    for (const { method, path } of wege) {
      const antwort = await u.app.request(`${URSPRUNG}${path.replace(/:\w+(\{[^}]*\})?/g, "x")}`, { method, headers: { origin: URSPRUNG, cookie } });
      if (antwort.status !== 401 || ((await antwort.json()) as { code?: string }).code !== "kein_zugang") offen.add(path);
    }
    expect(wege.length).toBeGreaterThan(150);
    expect([...offen].sort()).toEqual(["/api/chatgpt/rueckkehr", "/api/handyfoto"]);
  });
});

describe("Konto ohne Login", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen();
  });
  afterAll(async () => {
    await u.schliessen();
  });

  test("beim ersten Start entsteht ein Konto ohne Namen, danach öffnet Turned immer dasselbe", async () => {
    const [erstes, zugleich] = await Promise.all([kontoOeffnen(u.personen), kontoOeffnen(u.personen)]);

    expect(zugleich).toBe(erstes);
    expect(await kontoOeffnen(u.personen)).toBe(erstes);
    const ich = ichSchema.parse(await (await u.anfrage("/api/ich", { cookie: `person=${erstes}` })).json());
    expect(ich).toMatchObject({ benutzername: "", kostenlimitDollar: null, umzugHinweis: false });
    await u.alsVerwaltung("DELETE FROM person");
  });

  test("gibt es mehrere Konten, öffnet Turned das des Administrators und löscht keines", async () => {
    await kontoAnlegen(u.personen, "aeltestes");
    const admin = idAus(await personAnmelden(u, "admin"));
    await kontoAnlegen(u.personen, "neustes");
    await u.alsVerwaltung("UPDATE person SET administrator = (username = 'admin'), created_at = CASE username WHEN 'aeltestes' THEN now() - interval '1 year' ELSE created_at END");

    expect(await kontoOeffnen(u.personen)).toBe(admin);
    expect((await u.personen.query("SELECT 1 FROM person")).rowCount).toBe(3);
  });
});
