import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rename, rm, statfs } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { z } from "zod";
import { neuer, versionFragen } from "./claude-code-cli";

// Holt Claude Code direkt von Anthropic in den Ordner der Desktop-App (Ticket 618, ADR 0012). Ablauf und Schlüssel nach
// https://code.claude.com/docs/en/setup, Abschnitt "Binary integrity and code signing": Zu jeder Fassung gibt es ein
// manifest.json mit der SHA256-Prüfsumme je Plattform, unterschrieben mit dem Schlüssel von Anthropic. Turned prüft erst
// die Unterschrift, dann die Prüfsumme des Programms, und startet es erst danach. Es führt kein Installationsskript aus.

/** Einzige Quelle, fest im Code. Umleitungen folgt Turned nicht. */
const QUELLE = "https://downloads.claude.ai/claude-code-releases";

/**
 * Der Schlüssel "Anthropic Claude Code Release Signing", RSA mit 4096 Bit, Fingerabdruck
 * 31DD DE24 DDFA B679 F42D 7BD2 BAA9 29FF 1A7E CACE. Von https://downloads.claude.ai/keys/claude-code.asc, am 28.12.2026
 * mit dem Fingerabdruck auf der Seite "setup" verglichen. Fest im Code, damit ihn niemand unterwegs austauscht.
 */
export const ANTHROPIC_SCHLUESSEL = createPublicKey({
  format: "jwk",
  key: {
    kty: "RSA",
    e: "AQAB",
    n: "p28rSV5I8HmK8CK9GixBUZR_gtJxeOCsRXO4EJiej40jzBmQA3cWXGosVO82ZfFsRKVTtMC5iB_HH9sxjncrmYNWGroJNbx29m_FgYQBgkCXT4AfFl6rnnXqRGLZOerj_4AqE4yQ1GZbhBgR55Z7ro0ieKK8RHYUspBKAFHyWRhCCz6THW6YRbf0p_hG_08TOY6Sj3cJ7_AEoTRf9ZmVNX1k0KvbUSiVGpGY9OIHWgxRJUF2pArU4o_hk-sqGAgEUh8Bjvjwvz6-quLXPg-y0Y8Ugb1Fg6BUppam_zydYY_Q_-yNjnuF154gD1jEeeir8R5czs6zUHSbo2yXUpAsIdWYo5End8vGsluVmFExnUWm_fTVMGoM5Wm3v1VRepMydEnJ-atz4oQdmPQcKNAip5GJO2uyk--xFr9CpKvlR5jral92toYV_m-mur3va8ydamWBo_qG7_wt0sdS81IwH6lcu0SQ39rgKD-bdoPLv05EqVMYTFRI2QZEsWGYTMs0DOrfCIJFH50qyD0x4sWw1gEWeG3jDgY8cj2StZz-zjqzUd05CibcCzEAGm1EQg5y9D40tIsAU1OI7bpgQ9V0lC8lrqE7zJY66UK9Z1daA8jrdDi6migNjHFrXfT3V4QvMthCIO05q05SS3x2G3ZpIgmI-CePUPB1pDf-lhPkU1M",
  },
});

/**
 * Ungefähre Grösse des Downloads in MB, gemessen an Fassung 2.1.352 am 28.12.2026. Fest, weil Turned vor dem Klick nicht
 * bei Anthropic nachfragt. Die genaue Grösse zeigt der Fortschritt.
 */
const DOWNLOAD_MB = { "win32-x64": 130, "darwin-arm64": 120, "darwin-x64": 120, "linux-x64": 130 } as const;
type Plattform = keyof typeof DOWNLOAD_MB;

/** Für andere Plattformen gibt es keine Desktop-App. */
export function plattform(system = process.platform as string, prozessor = process.arch as string): Plattform | null {
  const name = `${system}-${prozessor}`;
  return name in DOWNLOAD_MB ? (name as Plattform) : null;
}
export const downloadMb = (p: Plattform): number => DOWNLOAD_MB[p];

export type HolGrund = "netz" | "platz" | "signatur" | "pruefsumme" | "start";
export class HolFehler extends Error {
  readonly grund: HolGrund;
  constructor(grund: HolGrund, ursache?: unknown) {
    super(`Claude Code holen: ${grund}`, { cause: ursache });
    this.grund = grund;
  }
}

/**
 * Prüft eine abgetrennte OpenPGP-Unterschrift (RFC 4880, Fassung 4, RSA) mit einem festen Schlüssel. Bewusst eng: genau ein
 * Paket in der Form, in der Anthropic unterschreibt, alles andere gilt als falsch.
 */
export function unterschriftGilt(daten: Buffer, unterschrift: string, schluessel: KeyObject = ANTHROPIC_SCHLUESSEL): boolean {
  const huelle = /^-----BEGIN PGP SIGNATURE-----\r?\n(?:[^\r\n]+\r?\n)*\r?\n([A-Za-z0-9+/=\r\n]+?)\r?\n=[A-Za-z0-9+/]{4}\r?\n-----END PGP SIGNATURE-----\s*$/.exec(unterschrift);
  if (!huelle?.[1]) return false;
  const paket = Buffer.from(huelle[1], "base64");
  try {
    // Kopf des Pakets: Art 2 (Unterschrift), Länge in zwei Bytes, nichts dahinter.
    if (paket.readUInt8(0) !== 0x89 || paket.readUInt16BE(1) !== paket.length - 3) return false;
    const p = paket.subarray(3);
    // Fassung 4, Unterschrift über eine Datei, RSA, SHA-256 oder SHA-512.
    if (p.readUInt8(0) !== 4 || p.readUInt8(1) !== 0 || p.readUInt8(2) !== 1) return false;
    const verfahren = { 8: "sha256", 10: "sha512" }[p.readUInt8(3)];
    if (!verfahren) return false;
    const unterschrieben = 6 + p.readUInt16BE(4);
    // Danach die nicht unterschriebenen Angaben, zwei Bytes der Prüfsumme und die Unterschrift als Zahl.
    const zahl = unterschrieben + 2 + p.readUInt16BE(unterschrieben) + 2;
    const wert = p.subarray(zahl + 2);
    const laenge = (schluessel.asymmetricKeyDetails?.modulusLength ?? 0) / 8;
    if (wert.length !== Math.ceil(p.readUInt16BE(zahl) / 8) || wert.length > laenge) return false;
    const schluss = Buffer.from([4, 0xff, 0, 0, 0, 0]);
    schluss.writeUInt32BE(unterschrieben, 2);
    return verify(verfahren, Buffer.concat([daten, p.subarray(0, unterschrieben), schluss]), schluessel, Buffer.concat([Buffer.alloc(laenge - wert.length), wert]));
  } catch {
    return false;
  }
}

const manifestSchema = z.object({
  version: z.string(),
  platforms: z.record(z.string(), z.object({ checksum: z.string().regex(/^[a-f0-9]{64}$/), size: z.int().positive() })),
});

const FASSUNG = /^\d+\.\d+\.\d+$/;
const VORLAEUFIG = ".holen-";
const programmname = (p: string) => (p.startsWith("win32") ? "claude.exe" : "claude");

/** Die Fassungen im Ordner der App, neueste zuerst. */
export async function eigeneFassungen(ordner: string): Promise<string[]> {
  const namen = await readdir(ordner).catch(() => []);
  return namen.filter((n) => FASSUNG.test(n)).sort((a, b) => (neuer(a, b) ? -1 : 1));
}
export const eigenesProgramm = (ordner: string, version: string): string => path.join(ordner, version, programmname(process.platform));

/** Beim Start der App: löscht Reste eines abgebrochenen Downloads und ältere Fassungen. Was gerade gesperrt ist, bleibt. */
export async function aufraeumen(ordner: string): Promise<void> {
  const reste = (await readdir(ordner).catch(() => [])).filter((n) => n.startsWith(VORLAEUFIG));
  for (const name of [...reste, ...(await eigeneFassungen(ordner)).slice(1)]) await rm(path.join(ordner, name), { recursive: true, force: true }).catch(() => undefined);
}

export interface HolAuftrag {
  ordner: string;
  plattform: Plattform;
  signal: AbortSignal;
  /** Bytes des Downloads. */
  fortschritt?: (geladen: number, groesse: number | null) => void;
  /** Der Download ist da, Turned prüft und probiert das Programm. */
  pruefen?: () => void;
  /** Für Tests. */
  fetch?: typeof globalThis.fetch;
  schluessel?: KeyObject;
  frei?: (ordner: string) => Promise<number>;
  wartezeit?: number;
}

const freierPlatz = async (ordner: string) => {
  const { bavail, bsize } = await statfs(ordner);
  return bavail * bsize;
};

/** Kommt so lange nichts mehr an, gilt die Verbindung als abgebrochen. */
const STILLE_MS = 60_000;

/**
 * Holt die stabile Fassung, prüft sie und legt sie unter `<ordner>/<version>` ab. Alles davor liegt in einem vorläufigen
 * Ordner, der bei jedem Fehler und beim Abbrechen verschwindet. Tut nichts, wenn die neueste eigene Fassung schon so neu ist.
 */
export async function fassungHolen({ ordner, plattform: p, signal, fortschritt, pruefen, fetch = globalThis.fetch, schluessel, frei = freierPlatz, wartezeit = STILLE_MS }: HolAuftrag): Promise<void> {
  const stille = new AbortController();
  let uhr = setTimeout(() => undefined, 0);
  const lebt = () => {
    clearTimeout(uhr);
    uhr = setTimeout(() => { stille.abort(); }, wartezeit);
  };
  const ende = AbortSignal.any([signal, stille.signal]);
  const laden = async (adresse: string): Promise<Response> => {
    lebt();
    return fetch(`${QUELLE}/${adresse}`, { signal: ende, redirect: "error" });
  };
  const datei = async (adresse: string): Promise<Buffer> => {
    const antwort = await laden(adresse);
    if (!antwort.ok) throw new HolFehler("netz", `Status ${String(antwort.status)}`);
    return Buffer.from(await antwort.arrayBuffer());
  };

  let vorlaeufig: string | null = null;
  try {
    const version = (await datei("stable")).toString("utf8").trim();
    if (!FASSUNG.test(version)) throw new HolFehler("netz", "Keine Version erhalten");
    const [eigene] = await eigeneFassungen(ordner);
    if (eigene !== undefined && !neuer(version, eigene)) return;

    const manifest = await datei(`${version}/manifest.json`);
    const unterschrift = (await datei(`${version}/manifest.json.sig`)).toString("utf8");
    if (!unterschriftGilt(manifest, unterschrift, schluessel)) throw new HolFehler("signatur");
    const { version: genannt, platforms } = manifestSchema.parse(JSON.parse(manifest.toString("utf8")));
    const soll = platforms[p];
    // Ein echtes, aber altes Manifest unter dem Namen einer neuen Fassung fällt hier auf.
    if (genannt !== version || !soll) throw new HolFehler("signatur");

    await mkdir(ordner, { recursive: true });
    if ((await frei(ordner)) < soll.size * 1.1) throw new HolFehler("platz");
    vorlaeufig = await mkdtemp(path.join(ordner, VORLAEUFIG));
    const programm = path.join(vorlaeufig, programmname(p));

    // Anthropic bietet dieselbe Datei auch gepackt an, sein eigenes Installationsskript nutzt sie. Die Prüfsumme gilt der
    // entpackten Datei. Fehlt die gepackte, lädt Turned die ungepackte.
    const adresse = `${version}/${p}/${programmname(p)}`;
    let antwort = await laden(`${adresse}.zst`);
    const gepackt = antwort.ok;
    if (!gepackt) {
      await antwort.body?.cancel();
      antwort = await laden(adresse);
    }
    if (!antwort.ok || !antwort.body) throw new HolFehler("netz", `Status ${String(antwort.status)}`);
    const groesse = Number(antwort.headers.get("content-length")) || (gepackt ? null : soll.size);
    let geladen = 0;
    const zaehlen = new Transform({
      transform(stueck: Buffer, _, weiter) {
        lebt();
        geladen += stueck.length;
        fortschritt?.(geladen, groesse);
        weiter(null, stueck);
      },
    });
    const summe = createHash("sha256");
    let geschrieben = 0;
    const messen = new Transform({
      transform(stueck: Buffer, _, weiter) {
        geschrieben += stueck.length;
        if (geschrieben > soll.size) {
          weiter(new HolFehler("pruefsumme"));
          return;
        }
        summe.update(stueck);
        weiter(null, stueck);
      },
    });
    const quelle = Readable.fromWeb(antwort.body as Parameters<typeof Readable.fromWeb>[0]);
    const ziel = createWriteStream(programm, { mode: 0o600 });
    if (gepackt) await pipeline(quelle, zaehlen, createZstdDecompress(), messen, ziel, { signal: ende });
    else await pipeline(quelle, zaehlen, messen, ziel, { signal: ende });
    clearTimeout(uhr);
    pruefen?.();
    if (geschrieben !== soll.size || summe.digest("hex") !== soll.checksum) throw new HolFehler("pruefsumme");

    // Ab hier ist das Programm echt. Startet es nicht, bleibt die alte Fassung.
    await chmod(programm, 0o755);
    if ((await versionFragen(programm, ERSTER_START_MS, signal)) !== version) throw new HolFehler("start");
    signal.throwIfAborted();
    await umbenennen(vorlaeufig, path.join(ordner, version));
    vorlaeufig = null;
  } catch (fehler) {
    // Hat die Person abgebrochen, ist jeder Fehler nur dessen Folge.
    signal.throwIfAborted();
    throw fehler instanceof HolFehler ? fehler : new HolFehler(grundAus(fehler), fehler);
  } finally {
    clearTimeout(uhr);
    if (vorlaeufig !== null) await rm(vorlaeufig, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  }
}

/** Beim ersten Start prüft Windows ein neues Programm auf Viren, das kann dauern. */
const ERSTER_START_MS = 60_000;

/** Ein Virenscanner kann die neue Datei kurz festhalten. */
async function umbenennen(von: string, nach: string): Promise<void> {
  for (let versuch = 1; ; versuch++) {
    try {
      await rename(von, nach);
      return;
    } catch (fehler) {
      if (versuch === 10) throw new HolFehler("start", fehler);
      await new Promise((weiter) => setTimeout(weiter, 300));
    }
  }
}

function grundAus(fehler: unknown): HolGrund {
  const code = fehler instanceof Error && "code" in fehler ? String(fehler.code) : "";
  if (code === "ENOSPC" || code === "EDQUOT") return "platz";
  if (code.startsWith("ZSTD_") || code === "Z_BUF_ERROR") return "pruefsumme";
  if (fehler instanceof z.ZodError || fehler instanceof SyntaxError) return "signatur";
  // Kein Schreibrecht und Ähnliches.
  if (/^E(ACCES|PERM|ROFS|NOENT|IO|MFILE)$/.test(code)) return "start";
  return "netz";
}
