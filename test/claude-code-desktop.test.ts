import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { claudeCodeDesktopErstellen, type ClaudeCodeDesktop } from "../src/server/claude-code-desktop";
import { desktopApp } from "../src/server/desktop";
import { weitereOrte } from "../src/server/gateway/claude-code-cli";
import { ANTHROPIC_SCHLUESSEL, plattform, unterschriftGilt } from "../src/server/gateway/claude-code-holen";
import { administratorMachen } from "../src/server/konto";
import { modellzugangSchema } from "../src/shared/schemas";
import { testordnerAnlegen } from "../scripts/testablage";
import { personAnmelden, umgebungErstellen } from "./umgebung";

// Ticket 618: Claude Code in der Desktop-App. Kein Test ruft Anthropic auf, meldet sich an oder startet das echte Programm.

describe("Orte ausserhalb des PATH", () => {
  test("Windows: npm neben seinem Skript, WinGet ohne Verknüpfung", () => {
    const orte = weitereOrte({ PATH: "C:\\npm", LOCALAPPDATA: "C:\\L", ProgramFiles: "C:\\P" }, "win32", "C:\\Users\\p", (o) =>
      o === "C:\\L\\Microsoft\\WinGet\\Packages" ? ["Anderes_1", "Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe"] : [],
    );
    expect(orte).toEqual([
      "C:\\L\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe",
      "C:\\P\\WinGet\\Links\\claude.exe",
      "C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe",
      "C:\\P\\nodejs\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe",
    ]);
  });

  test("Mac: npm unter nvm", () => {
    expect(weitereOrte({}, "darwin", "/Users/p", (o) => (o === "/Users/p/.nvm/versions/node" ? ["v24.1.0"] : []))).toContain("/Users/p/.nvm/versions/node/v24.1.0/bin/claude");
  });
});

describe("Unterschrift", () => {
  const datei = (name: string) => readFileSync(new URL(`claude-code-manifest/${name}`, import.meta.url));

  test("das echte Manifest der Fassung 2.1.352 besteht, ein verändertes oder anders unterschriebenes nicht", () => {
    const [manifest, unterschrift] = [datei("manifest.json"), datei("manifest.json.sig").toString("utf8")];
    expect(unterschriftGilt(manifest, unterschrift)).toBe(true);
    expect(unterschriftGilt(Buffer.concat([manifest, Buffer.from(" ")]), unterschrift)).toBe(false);
    expect(unterschriftGilt(manifest, "")).toBe(false);
    expect(unterschriftGilt(manifest, unterschreiben(manifest))).toBe(false);
    expect(ANTHROPIC_SCHLUESSEL.asymmetricKeyDetails?.modulusLength).toBe(4096);
  });
});

const eigen = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** Eine Unterschrift in der Form von Anthropic, mit dem Schlüssel der Tests. */
function unterschreiben(daten: Buffer): string {
  const kopf = Buffer.from([4, 0, 1, 10, 0, 0]);
  const wert = sign("sha512", Buffer.concat([daten, kopf, Buffer.from([4, 0xff, 0, 0, 0, kopf.length])]), eigen.privateKey);
  const zahl = Buffer.alloc(2);
  zahl.writeUInt16BE(2048);
  const rumpf = Buffer.concat([kopf, Buffer.from([0, 0, 0, 0]), zahl, wert]);
  const laenge = Buffer.alloc(2);
  laenge.writeUInt16BE(rumpf.length);
  return `-----BEGIN PGP SIGNATURE-----\n\n${Buffer.concat([Buffer.from([0x89]), laenge, rumpf]).toString("base64")}\n=AAAA\n-----END PGP SIGNATURE-----\n`;
}

const system = plattform() ?? "linux-x64";

/**
 * Ein nachgestelltes Claude Code. "angemeldet" ist eine Datei in seinem Einstellungsordner. `auth login` meldet an, hängt
 * mit der Datei "hängt" und scheitert mit der Datei "scheitert".
 */
const attrappe = (version: string) => `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path");
const in_ = (n) => path.join(process.env.CLAUDE_CONFIG_DIR, n);
const a = process.argv.slice(2).join(" ");
fs.appendFileSync(in_("aufrufe"), a + (process.env.DISABLE_UPDATES ? " ohne-updates" : "") + "\\n");
if (a === "--version") console.log("${version} (Claude Code)");
else if (a === "auth status") process.exit(fs.existsSync(in_("angemeldet")) ? 0 : 1);
else if (a.startsWith("auth login")) {
  if (fs.existsSync(in_("hängt"))) setInterval(() => {}, 1000);
  else if (fs.existsSync(in_("scheitert"))) process.exit(1);
  else fs.writeFileSync(in_("angemeldet"), "");
}
`;

/** Die Quelle von Anthropic, nachgestellt. `ersetzen` tauscht einzelne Antworten aus. */
function quelle(version: string, ersetzen: Record<string, () => Response | Promise<Response>> = {}): typeof globalThis.fetch {
  const programm = Buffer.from(attrappe(version));
  const manifest = Buffer.from(JSON.stringify({ version, platforms: { [system]: { binary: "claude", checksum: createHash("sha256").update(programm).digest("hex"), size: programm.length } } }));
  const antworten: Record<string, () => Response | Promise<Response>> = {
    stable: () => new Response(`${version}\n`),
    "manifest.json": () => new Response(new Uint8Array(manifest)),
    "manifest.json.sig": () => new Response(unterschreiben(manifest)),
    "claude.zst": () => new Response(new Uint8Array(zstdCompressSync(programm))),
    ...ersetzen,
  };
  return (adresse) => {
    const url = adresse instanceof Request ? adresse.url : adresse.toString();
    expect(url).toMatch(/^https:\/\/downloads\.claude\.ai\/claude-code-releases\//);
    return Promise.resolve(antworten[url.split("/").at(-1) ?? ""]?.() ?? new Response(null, { status: 404 }));
  };
}

let wurzel: string;
let ordner: string;
const inEinstellungen = (name: string) => path.join(wurzel, "einstellungen", name);
const aufrufe = () => (existsSync(inEinstellungen("aufrufe")) ? readFileSync(inEinstellungen("aufrufe"), "utf8").trim().split("\n") : []);
const abgelegt = () => (existsSync(ordner) ? readdirSync(ordner) : []);

beforeEach(() => {
  wurzel = testordnerAnlegen("turned-test-claude-desktop-");
  ordner = path.join(wurzel, "claude-code");
  mkdirSync(path.join(wurzel, "einstellungen"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(wurzel, "einstellungen"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  desktopApp.claudeCodeOrdner = ordner;
});
afterEach(() => {
  desktopApp.claudeCodeOrdner = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(wurzel, { recursive: true, force: true });
});

function vorhanden(version: string, name = "claude"): string {
  const programm = path.join(wurzel, name);
  writeFileSync(programm, attrappe(version));
  chmodSync(programm, 0o755);
  return programm;
}

type Holen = NonNullable<Parameters<typeof claudeCodeDesktopErstellen>[0]["holen"]>;
function erstellen(fetch: typeof globalThis.fetch, { kandidaten = [], ...holen }: Holen & { kandidaten?: string[] } = {}, anmeldenMs?: number): ClaudeCodeDesktop {
  const desktop = claudeCodeDesktopErstellen({ ordner, kandidaten: () => kandidaten, holen: { fetch, schluessel: eigen.publicKey, ...holen }, ...(anmeldenMs === undefined ? {} : { anmeldenMs }) });
  if (!desktop) throw new Error("Für dieses System gibt es keine Desktop-App");
  return desktop;
}
const ergebnis = (d: ClaudeCodeDesktop) =>
  vi.waitFor(
    () => {
      const v = d.vorgang();
      if (v.art !== "ruht") throw new Error(v.art);
      return v.ergebnis;
    },
    { timeout: 20_000, interval: 20 },
  );

describe("Finden", () => {
  test("ein genügend neues geht vor, auch hinter einem zu alten; ohne neues zählt das zu alte", async () => {
    const [alt, neu] = [vorhanden("2.0.0", "alt"), vorhanden("2.1.300", "neu")];
    expect(await erstellen(quelle("2.1.400"), { kandidaten: [alt, neu] }).suchen()).toMatchObject({ programm: neu, stand: { stand: "bereit", version: "2.1.300" } });
    expect((await erstellen(quelle("2.1.400"), { kandidaten: [alt] }).suchen()).stand).toMatchObject({ stand: "zu_alt", version: "2.0.0" });
  });
});

describe("Holen", () => {
  test("holt, prüft, meldet an und benutzt danach das eigene, ohne das vorhandene zu verändern", async () => {
    const alt = vorhanden("2.0.0");
    const d = erstellen(quelle("2.1.400"), { kandidaten: [alt] });
    d.holen();
    expect(await ergebnis(d)).toBe("fertig");
    expect(abgelegt()).toEqual(["2.1.400"]);
    expect(await d.suchen()).toMatchObject({ programm: path.join(ordner, "2.1.400", "claude"), stand: { stand: "bereit" } });
    expect(readFileSync(alt, "utf8")).toBe(attrappe("2.0.0"));
    // Das eigene erneuert sich nicht selbst, beim vorhandenen ändert Turned daran nichts.
    expect(aufrufe()).toContain("auth login ohne-updates");
    expect(aufrufe()).toContain("--version");
  });

  test("ist es schon angemeldet, entfällt die Anmeldung; ohne gepackte Datei nimmt es die ungepackte", async () => {
    writeFileSync(inEinstellungen("angemeldet"), "");
    const d = erstellen(quelle("2.1.400", { "claude.zst": () => new Response(null, { status: 404 }), claude: () => new Response(attrappe("2.1.400")) }));
    d.holen();
    expect(await ergebnis(d)).toBe("fertig");
    expect(aufrufe().some((a) => a.startsWith("auth login"))).toBe(false);
  });

  const altesManifest = Buffer.from(JSON.stringify({ version: "2.1.300", platforms: { [system]: { checksum: "0".repeat(64), size: 1 } } }));
  const faelle: [string, string, Record<string, () => Response | Promise<Response>>, Holen?][] = [
    ["anderer Inhalt", "pruefsumme", { "claude.zst": () => new Response(new Uint8Array(zstdCompressSync(Buffer.from(attrappe("2.1.400").replace("Claude Code", "Claude Codx"))))) }],
    ["mehr Inhalt als angekündigt", "pruefsumme", { "claude.zst": () => new Response(new Uint8Array(zstdCompressSync(Buffer.alloc(1_000_000)))) }],
    ["beschädigte Datei", "pruefsumme", { "claude.zst": () => new Response("kein zstd") }],
    ["falsche Signatur", "signatur", { "manifest.json.sig": () => new Response(unterschreiben(Buffer.from("anderes"))) }],
    ["echtes, aber älteres Manifest", "signatur", { "manifest.json": () => new Response(new Uint8Array(altesManifest)), "manifest.json.sig": () => new Response(unterschreiben(altesManifest)) }],
    ["kein Netz", "netz", { stable: () => Promise.reject(new TypeError("fetch failed")) }],
    ["Fehlerseite statt Version", "netz", { stable: () => new Response("<html>") }],
    ["Verbindung bleibt stehen", "netz", { "claude.zst": () => new Response(new ReadableStream({ start: (s) => { s.enqueue(new Uint8Array([40, 181])); } })) }, { wartezeit: 200 }],
    ["zu wenig Platz", "platz", {}, { frei: () => Promise.resolve(10) }],
  ];
  test.each(faelle)("%s: Meldung, nichts gestartet, nichts bleibt liegen", async (_, grund, ersetzen, angaben) => {
    const d = erstellen(quelle("2.1.400", ersetzen), angaben);
    d.holen();
    expect(await ergebnis(d)).toBe(grund);
    expect(abgelegt()).toEqual([]);
    expect(aufrufe()).toEqual([]);
  });

  test("Abbrechen lässt nichts liegen, danach geht Holen wieder", async () => {
    let offen = true;
    const haengt = () => new Response(new ReadableStream({ start: (s) => { s.enqueue(new Uint8Array([40, 181])); } }), { headers: { "content-length": "1000" } });
    const ganz = quelle("2.1.400");
    const d = erstellen((a, i) => (offen && String(a instanceof Request ? a.url : a).endsWith(".zst") ? Promise.resolve(haengt()) : ganz(a, i)));
    d.holen();
    await vi.waitFor(() => { expect(d.vorgang()).toEqual({ art: "holen", geladen: 2, groesse: 1000 }); });
    d.abbrechen();
    expect(await ergebnis(d)).toBe("abgebrochen");
    expect(abgelegt()).toEqual([]);
    offen = false;
    d.holen();
    expect(await ergebnis(d)).toBe("fertig");
  });
});

describe("Aktualisieren", () => {
  test("holt eine neuere Fassung; scheitert die Prüfung, bleibt die alte; der nächste Start räumt auf", async () => {
    const erst = erstellen(quelle("2.1.400"));
    erst.holen();
    await ergebnis(erst);
    await erstellen(quelle("2.1.500", { "manifest.json.sig": () => new Response("") })).aktualisieren();
    expect(abgelegt()).toEqual(["2.1.400"]);
    const d = erstellen(quelle("2.1.500"));
    await d.aktualisieren();
    expect((await d.suchen()).stand.version).toBe("2.1.500");
    mkdirSync(path.join(ordner, ".holen-rest"));
    await erstellen(quelle("2.1.500")).suchen();
    expect(abgelegt()).toEqual(["2.1.500"]);
  });

  test("fragt nicht bei Anthropic nach, wenn das vorhandene genügt oder Turned nie eines geholt hat", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    await erstellen(fetch).aktualisieren();
    mkdirSync(path.join(ordner, "2.1.400"), { recursive: true });
    await erstellen(fetch, { kandidaten: [vorhanden("2.1.300")] }).aktualisieren();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("Anmelden", () => {
  test("mit dem Abo oder mit einem API-Konto, beides über das Programm selbst", async () => {
    const d = erstellen(quelle("2.1.400"), { kandidaten: [vorhanden("2.1.300")] });
    d.anmelden(true);
    expect(await ergebnis(d)).toBe("fertig");
    expect(aufrufe()).toContain("auth login --console");
  });

  test("Abbrechen, Zeitablauf und ein Fehler des Programms", async () => {
    const kandidaten = [vorhanden("2.1.300")];
    writeFileSync(inEinstellungen("hängt"), "");
    const d = erstellen(quelle("2.1.400"), { kandidaten });
    d.anmelden(false);
    await vi.waitFor(() => { expect(aufrufe()).toContain("auth login"); }, { timeout: 10_000 });
    d.abbrechen();
    expect(await ergebnis(d)).toBe("abgebrochen");
    const kurz = erstellen(quelle("2.1.400"), { kandidaten }, 100);
    kurz.anmelden(false);
    expect(await ergebnis(kurz)).toBe("zeit");
    rmSync(inEinstellungen("hängt"));
    writeFileSync(inEinstellungen("scheitert"), "");
    d.anmelden(false);
    expect(await ergebnis(d)).toBe("anmeldung");
  });

  test("bleibt der Browser zu, beginnt sie neu in einem Fenster", async () => {
    writeFileSync(inEinstellungen("hängt"), "");
    const fenster = vi.fn((programm: string, konsole: boolean) => {
      rmSync(inEinstellungen("hängt"));
      return spawn(programm, ["auth", "login", ...(konsole ? ["--console"] : [])]);
    });
    const d = claudeCodeDesktopErstellen({ ordner, kandidaten: () => [vorhanden("2.1.300")], fenster });
    if (!d) throw new Error("Für dieses System gibt es keine Desktop-App");
    d.imFenster();
    expect(d.vorgang()).toEqual({ art: "ruht", ergebnis: null });
    d.anmelden(true);
    await vi.waitFor(() => { expect(d.vorgang()).toEqual({ art: "anmelden", fenster: "moeglich" }); }, { timeout: 10_000 });
    d.imFenster();
    expect(await ergebnis(d)).toBe("fertig");
    expect(fenster).toHaveBeenCalledExactlyOnceWith(expect.any(String), true);
  });
});

describe("Schnittstelle", () => {
  const WEGE = [["vorgang", "GET"], ["holen", "POST"], ["anmelden", "POST"], ["fenster", "POST"], ["abbrechen", "POST"]] as const;

  test("nur in der Desktop-App und nur für Administratoren", async () => {
    const d = erstellen(quelle("2.1.400"));
    const [mit, ohne] = await Promise.all([umgebungErstellen([], undefined, { claudeCodeDesktop: d }), umgebungErstellen([], undefined, {})]);
    try {
      for (const [u, name] of [[mit, "a"], [ohne, "b"]] as const) {
        const cookie = await personAnmelden(u, `person${name}`);
        const status = async () => Promise.all(WEGE.map(async ([w, methode]) => (await u.anfrage(`/api/modellzugang/claude-code/${w}`, { cookie, methode, ...(methode === "POST" ? { body: { konsole: false } } : {}) })).status));
        expect(await status()).toEqual(u === mit ? [403, 403, 403, 403, 403] : [404, 404, 404, 404, 404]);
        if (u === mit) expect(d.vorgang()).toEqual({ art: "ruht", ergebnis: null });
        await administratorMachen(u.auth, `person${name}`);
        if (u === ohne) expect(await status()).toEqual([404, 404, 404, 404, 404]);
        const { claudeCode } = modellzugangSchema.parse(await (await u.anfrage("/api/modellzugang", { cookie })).json());
        expect(claudeCode).toMatchObject({ stand: "fehlt", desktop: u === mit ? { angemeldet: false, vorgang: { art: "ruht" } } : null });
        if (u === mit) {
          expect((await u.anfrage("/api/modellzugang/claude-code/holen", { cookie, methode: "POST", body: {} })).status).toBe(200);
          expect(await ergebnis(d)).toBe("fertig");
          const danach = modellzugangSchema.parse(await (await u.anfrage("/api/modellzugang", { cookie })).json());
          expect(danach.claudeCode).toMatchObject({ stand: "bereit", desktop: { angemeldet: true } });
        }
      }
    } finally {
      await Promise.all([mit.schliessen(), ohne.schliessen()]);
    }
  });
});
