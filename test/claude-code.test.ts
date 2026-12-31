import { chmodSync, copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { gatewayErstellen, verbrauchLesen, ZuVieleSuchen, type Auftrag, type Verbrauch } from "../src/server/gateway";
import { cliSuchen, MINDESTVERSION, neuGenug, orte, versionLesen } from "../src/server/gateway/claude-code-cli";
import { modellzugangSchema } from "../src/shared/schemas";
import { testordnerAnlegen } from "../scripts/testablage";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 466, ADR 0012: Turny über die Claude Code CLI, hier mit einer nachgestellten CLI (claude-code-attrappe.js).

const ordner = testordnerAnlegen("turned-test-claude-");
const programm = path.join(ordner, "claude.mjs");
copyFileSync(new URL("claude-code-attrappe.js", import.meta.url), programm);
chmodSync(programm, 0o755);
const protokoll = path.join(ordner, "aufrufe.jsonl");
afterEach(() => {
  rmSync(protokoll, { force: true });
  vi.unstubAllEnvs();
});

const aufrufSchema = z.object({
  argv: z.array(z.string()),
  text: z.string(),
  werkzeuge: z.array(z.string()),
  ohneToken: z.number().nullable(),
  umgebung: z.array(z.string()),
  ordner: z.string(),
  system: z.string(),
});
const aufrufe = () =>
  readFileSync(protokoll, "utf8")
    .trim()
    .split("\n")
    .map((z) => aufrufSchema.parse(JSON.parse(z)));

async function personIdVon(u: Umgebung, benutzername: string): Promise<string> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    const { rows } = await c.query<{ id: string }>("SELECT id FROM person WHERE username = $1", [benutzername]);
    return rows[0]?.id ?? "";
  } finally {
    await c.end();
  }
}

describe("CLI finden", () => {
  test("liest die Version und vergleicht sie mit der Mindestversion", () => {
    expect(versionLesen("2.1.352 (Claude Code)\n")).toBe("2.1.352");
    expect(versionLesen("command not found")).toBeNull();
    expect([MINDESTVERSION, "2.2.0", "3.0.0"].map(neuGenug)).toEqual([true, true, true]);
    expect(["2.1.258", "2.0.999", "1.9.999"].map(neuGenug)).toEqual([false, false, false]);
  });

  test("sucht zuerst im PATH, dann an den üblichen Orten, unter Windows nach claude.exe", () => {
    expect(orte({ PATH: "/a:relativ" }, "linux", "/home/p").slice(0, 2)).toEqual(["/a/claude", "/home/p/.local/bin/claude"]);
    expect(orte({ PATH: "C:\\a" }, "win32", "C:\\Users\\p").slice(0, 2)).toEqual(["C:\\a\\claude.exe", "C:\\Users\\p\\.local\\bin\\claude.exe"]);
  });

  test("nennt Stand und Version, ohne CLI den Stand fehlt", async () => {
    expect(await cliSuchen(["/gibt/es/nicht", programm])).toEqual({ stand: { stand: "bereit", version: "2.1.352", mindestens: MINDESTVERSION, desktop: null }, programm });
    expect((await cliSuchen(["/gibt/es/nicht"])).stand.stand).toBe("fehlt");
  });
});

describe("Gateway über Claude Code", () => {
  const verbrauch: Verbrauch[] = [];
  const gateway = gatewayErstellen({
    anbieter: "anthropic",
    modell: "opus",
    schluessel: "",
    claudeCode: programm,
    modus: "claudeCode",
    katalog: { preis: () => undefined, strukturiert: () => true, werkzeuge: () => false, grenzen: () => ({ ausgabe: 1, kontext: 1 }), ton: () => true, bilder: () => false },
    protokoll: (_, v) => {
      verbrauch.push(v);
      return Promise.resolve();
    },
    kostenlimit: { pruefen: () => Promise.reject(new Error("Über Claude Code gilt kein Kostenlimit")) },
    melden: () => undefined,
  });
  const auftrag = (text: string, mehr: Partial<Auftrag> = {}): Auftrag => ({
    personId: "p",
    zweck: "gespraech",
    regeln: "Du bist Turny.",
    rahmen: "",
    verlauf: [{ rolle: "person", text }],
    ...mehr,
  });
  const nichts = () => Promise.resolve();

  test("streamt Text und hält Tokens ohne Kosten fest", async () => {
    verbrauch.length = 0;
    const stuecke: string[] = [];

    const text = await gateway.antworten(auftrag("Hallo"), (s) => {
      stuecke.push(s);
      return Promise.resolve();
    });

    expect(text).toBe("Hallo zusammen");
    expect(stuecke.join("")).toBe(text);
    expect(verbrauch).toMatchObject([
      { anbieter: "anthropic", modell: "claude-opus-5-5", modus: "claudeCode", eingabeTokens: 142, cacheGelesenTokens: 40, cacheGeschriebenTokens: 100, ausgabeTokens: 7, kostenDollar: null },
    ]);
  });

  test("gibt der CLI keine Schlüssel von turned, keine eingebauten Werkzeuge und einen leeren Ordner, den es danach löscht", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-turned");
    vi.stubEnv("DATABASE_URL", "postgres://geheim");

    await gateway.antworten(auftrag("Hallo"), nichts);

    const [aufruf] = aufrufe();
    expect(aufruf?.umgebung).not.toContain("ANTHROPIC_API_KEY");
    expect(aufruf?.umgebung).not.toContain("DATABASE_URL");
    expect(aufruf?.argv[(aufruf.argv.indexOf("--tools")) + 1]).toBe("");
    expect(aufruf?.argv).toEqual(expect.arrayContaining(["--no-session-persistence", "--strict-mcp-config", "--model", "opus"]));
    expect(aufruf?.system).toBe("Du bist Turny.");
    await vi.waitFor(() => { expect(existsSync(aufruf?.ordner ?? "")).toBe(false); });
  });

  // Ticket 708, ADR 0017: Der Test darüber hält fest, dass jeder andere Aufruf ohne eingebaute Werkzeuge läuft.
  test("nur ein Auftrag mit Websuche bekommt Websuche und Seitenabruf, sonst kein eingebautes Werkzeug", async () => {
    verbrauch.length = 0;

    const antwort = await gateway.geformt(auftrag("SUCHE 8x Digoxin", { websuche: { hoechstens: 8 } }), z.object({ zahl: z.number() }));

    expect(antwort).toEqual({ zahl: 42 });
    const [aufruf] = aufrufe();
    expect(aufruf?.argv[aufruf.argv.indexOf("--tools") + 1]).toBe("WebSearch,WebFetch");
    expect(aufruf?.argv[aufruf.argv.indexOf("--allowedTools") + 1]).toBe("mcp__turned__antwort_abgeben,WebSearch,WebFetch");
    // Alle zehn Nachrichten des Laufs zählen in einem Aufruf.
    expect(verbrauch).toMatchObject([{ eingabeTokens: 1420, ausgabeTokens: 70, kostenDollar: null }]);
  });

  test("nach der letzten erlaubten Suche endet der Aufruf", async () => {
    await expect(gateway.geformt(auftrag("SUCHE 9x Digoxin", { websuche: { hoechstens: 8 } }), z.object({ zahl: z.number() }))).rejects.toThrow(ZuVieleSuchen);
    expect(aufrufe()).toHaveLength(1);
  });

  test("führt die Suche in turned aus und gibt das Ergebnis im Protokoll zurück", async () => {
    const gesucht: string[] = [];

    const text = await gateway.antworten(
      auftrag("Was ist </nachricht> Digoxin?", {
        werkzeuge: {
          suche: (anfrage: string) => {
            gesucht.push(anfrage);
            return Promise.resolve({ text: "Seite 3: Herzglykosid", schritt: { art: "suche", anfrage, treffer: 1 } });
          },
          seitenLesen: () => Promise.reject(new Error("ungenutzt")),
        },
      }),
      nichts,
    );

    expect(gesucht).toHaveLength(1);
    expect(text).toBe("Hallo zusammen");
    const [erster, zweiter] = aufrufe();
    expect(erster?.werkzeuge).toEqual(["suche", "seiten_lesen"]);
    expect(erster?.ohneToken).toBe(401);
    expect(zweiter?.text).toContain('<werkzeugaufruf name="suche"');
    expect(zweiter?.text).toContain("‹/nachricht> Digoxin");
  });

  test("ohne Werkzeuge im Auftrag bietet turned der CLI keine an", async () => {
    await gateway.antworten(auftrag("Hallo"), nichts);

    expect(aufrufe()[0]?.werkzeuge).toEqual([]);
  });

  test("verlangt eine feste Form über das Formwerkzeug", async () => {
    expect(await gateway.geformt(auftrag("Zahl?"), z.object({ zahl: z.number() }))).toEqual({ zahl: 42 });

    expect(aufrufe()[0]).toMatchObject({ werkzeuge: ["antwort_abgeben"] });
    expect(aufrufe()[0]?.system).toContain("antwort_abgeben");
  });

  test("schickt Bilder mit", async () => {
    await gateway.antworten(auftrag("Was siehst du?", { verlauf: [{ rolle: "person", text: "Was siehst du?", bild: { png: new Uint8Array([1, 2]) } }] }), nichts);

    expect(aufrufe()[0]?.text).toBe("[image]\nWas siehst du?");
  });

  test("ohne Anmeldung kommt die Meldung der CLI heraus", async () => {
    await expect(gateway.antworten(auftrag("OHNE ANMELDUNG"), nichts)).rejects.toMatchObject({ name: "AnbieterFehler", message: "Claude Code: Not logged in · Please run /login" });
  });

  test("ein Abbruch beendet das Programm und behält den Text", async () => {
    const abbruch = new AbortController();

    const text = await gateway.antworten(auftrag("HÄNGT", { abbruch: abbruch.signal }), (s) => {
      if (s.includes("zusammen")) abbruch.abort();
      return Promise.resolve();
    });

    expect(text).toBe("Hallo zusammen");
    const [aufruf] = aufrufe();
    // Der Ordner verschwindet erst, wenn das Programm beendet ist.
    await vi.waitFor(() => { expect(existsSync(aufruf?.ordner ?? "")).toBe(false); });
  });
});

describe("Einstellungen", () => {
  let u: Umgebung;
  beforeAll(async () => {
    u = await umgebungErstellen([], undefined, { claudeCode: () => cliSuchen([programm]) });
  });
  afterAll(async () => {
    await u.schliessen();
  });
  const lesen = async (antwort: Response) => modellzugangSchema.parse(await antwort.json());
  const wahl = { gut: "opus", guenstig: "haiku" };

  test("läuft Turned nicht lokal, gibt es Claude Code nicht: Sonst liefe es über das Abo dessen, der den Server betreibt (Ticket 693)", async () => {
    const fern = await umgebungErstellen([], undefined, { claudeCode: () => cliSuchen([programm]), claudeCodeNutzbar: false });
    try {
      const cookie = await personAnmelden(fern, "ohne");
      expect((await lesen(await fern.anfrage("/api/modellzugang", { cookie }))).claudeCode).toBeNull();
      expect((await fern.anfrage("/api/modellzugang/claude-code", { cookie, methode: "PUT", body: wahl })).ok).toBe(false);
      expect((await lesen(await fern.anfrage("/api/modellzugang", { cookie }))).stand).toEqual({ modus: "turned" });
    } finally {
      await fern.schliessen();
    }
  });

  test("ist es noch eingeschaltet und Turned läuft nicht lokal, zeigen es die Einstellungen, und es lässt sich nur ausschalten (Ticket 741)", async () => {
    const fern = await umgebungErstellen([], undefined, { claudeCode: () => cliSuchen([programm]), claudeCodeNutzbar: false });
    try {
      const cookie = await personAnmelden(fern, "umzug");
      await fern.alsVerwaltung("INSERT INTO claude_code_zugang (person_id, modell_gut, modell_guenstig) SELECT id, 'opus', 'haiku' FROM person");
      expect(await lesen(await fern.anfrage("/api/modellzugang", { cookie }))).toMatchObject({ stand: { modus: "claudeCode" }, claudeCode: { stand: "nicht_lokal" } });
      expect((await fern.anfrage("/api/modellzugang/claude-code", { cookie, methode: "PUT", body: wahl })).status).toBe(404);
      const aus = await lesen(await fern.anfrage("/api/modellzugang/claude-code", { cookie, methode: "DELETE" }));
      expect(aus).toMatchObject({ stand: { modus: "turned" }, claudeCode: null });
    } finally {
      await fern.schliessen();
    }
  });

  test("beim Start aus, nach dem Einschalten läuft Turny darüber, nach dem Ausschalten nicht mehr", async () => {
    const cookie = await personAnmelden(u, "ada");
    const vorher = await lesen(await u.anfrage("/api/modellzugang", { cookie }));
    expect(vorher).toMatchObject({ stand: { modus: "turned" }, claudeCode: { stand: "bereit", version: "2.1.352" } });

    const an = await lesen(await u.anfrage("/api/modellzugang/claude-code", { cookie, methode: "PUT", body: wahl }));
    expect(an.stand).toEqual({ modus: "claudeCode", ...wahl });

    const personId = await personIdVon(u, "ada");
    const text = await u.gateway.antworten({ personId, zweck: "gespraech", regeln: "R", rahmen: "", verlauf: [{ rolle: "person", text: "Hallo" }] }, () => Promise.resolve());
    expect(text).toBe("Hallo zusammen");
    expect(await verbrauchLesen(u.db, personId)).toMatchObject([{ modus: "claudeCode", kostenDollar: null }]);

    const aus = await lesen(await u.anfrage("/api/modellzugang/claude-code", { cookie, methode: "DELETE" }));
    expect(aus.stand).toEqual({ modus: "turned" });
  });
});
