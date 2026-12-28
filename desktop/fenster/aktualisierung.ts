// Ticket 633: sucht auf GitHub nach einer neuen Version, lädt sie unter Windows und prüft ihre Prüfsumme. Ohne Electron,
// das Installieren selbst startet haupt.ts. Die Angaben zur neusten Version schreibt bauen.ts.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Aktualisierung, Aktualisierungsstand } from "../../src/shared/aktualisierung";

/** Die Dateien der neusten Veröffentlichung. GitHub lässt Entwürfe und "Pre-release" hier aus. */
export const QUELLE = "https://github.com/Curious-Sean/turned-prototype/releases/latest/download/";
/** Name der Datei mit den Angaben, je Installationsdatei eine. */
export const angabenDatei = (system: "windows" | "mac", prozessor: string) => (system === "windows" ? "turned-windows.json" : `turned-mac-${prozessor}.json`);

export interface Angaben {
  version: string;
  datei: string;
  bytes: number;
  sha512: string;
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const DATEI = /^Turned-[A-Za-z0-9.-]+\.(exe|zip)$/;
/** Mehr nimmt Turned nie an, die Installationsdatei hat rund 160 MB. */
const BYTES_MAX = 1024 ** 3;

function angabenLesen(wert: unknown): Angaben {
  const { version, datei, bytes, sha512 } = (typeof wert === "object" && wert !== null ? wert : {}) as Record<string, unknown>;
  if (typeof version !== "string" || !VERSION.test(version) || typeof datei !== "string" || !DATEI.test(datei) || typeof bytes !== "number" || !(bytes > 0 && bytes <= BYTES_MAX) || typeof sha512 !== "string" || !/^[0-9a-f]{128}$/.test(sha512))
    throw new Error("Die Angaben zur neusten Version sind unlesbar.");
  return { version, datei, bytes, sha512 };
}

/** Ob `a` neuer ist als `b`. */
export function neuerAls(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number)) as [number[], number[]];
  const i = [0, 1, 2].find((n) => x[n] !== y[n]);
  return i !== undefined && (x[i] ?? 0) > (y[i] ?? 0);
}

async function pruefsumme(pfad: string): Promise<string | null> {
  const hash = createHash("sha512");
  try {
    await pipeline(createReadStream(pfad), hash);
    return hash.digest("hex");
  } catch {
    return null;
  }
}

export interface Aktualisierer {
  lesen: () => Aktualisierung;
  setzen: (an: boolean) => void;
  /** Wirft nie, der Stand sagt, was herauskam. `vonSelbst`: Scheitert die Suche, bleibt sie still. */
  suchen: (vonSelbst?: boolean) => Promise<void>;
  /** Die Datei zum Installieren, frisch geprüft. null: Es gibt keine. */
  installationsdatei: () => Promise<string | null>;
  /** Wo es die neue Version zu laden gibt. null: Es gibt keine. */
  adresse: () => string | null;
}

export function aktualisierer(u: {
  daten: string;
  version: string;
  system: "windows" | "mac";
  prozessor: string;
  quelle: string;
  holen: (url: string) => Promise<Response>;
  melden: (neu: Aktualisierung) => void;
}): Aktualisierer {
  const ordner = join(u.daten, "aktualisierung");
  const merkzettel = join(u.daten, "aktualisierung.json");
  let stand: Aktualisierungsstand = { art: "ruhe" };
  let neuste: Angaben | null = null;
  let suche: Promise<void> | null = null;

  const an = () => {
    try {
      return (JSON.parse(readFileSync(merkzettel, "utf8")) as { an?: unknown } | null)?.an !== false;
    } catch {
      return true;
    }
  };
  const lesen = () => ({ an: an(), stand });
  const setzeStand = (neu: Aktualisierungsstand) => {
    stand = neu;
    u.melden(lesen());
  };
  const holen = async (datei: string) => {
    const antwort = await u.holen(u.quelle + datei);
    if (!antwort.ok || !antwort.body) throw new Error(`${datei}: Status ${String(antwort.status)}`);
    return antwort;
  };

  async function laden(a: Angaben): Promise<void> {
    const ziel = join(ordner, a.datei);
    if ((await pruefsumme(ziel)) === a.sha512) return;
    rmSync(ordner, { recursive: true, force: true });
    mkdirSync(ordner, { recursive: true });
    setzeStand({ art: "laedt", version: a.version });
    const hash = createHash("sha512");
    let bytes = 0;
    const mitlesen = new Transform({
      transform(stueck: Buffer, _art, weiter) {
        bytes += stueck.length;
        hash.update(stueck);
        weiter(bytes > a.bytes ? new Error("Die Datei ist grösser als angegeben.") : null, stueck);
      },
    });
    const teil = `${ziel}.teil`;
    const { body } = await holen(a.datei);
    await pipeline(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]), mitlesen, createWriteStream(teil));
    if (hash.digest("hex") !== a.sha512) {
      rmSync(teil, { force: true });
      throw new Error("Die Prüfsumme der neuen Version stimmt nicht.");
    }
    renameSync(teil, ziel);
  }

  async function einmalSuchen(vonSelbst: boolean): Promise<void> {
    const vorher = stand;
    // Ein Angebot, das schon dasteht, bleibt während der Suche stehen.
    const angebot = vorher.art === "geladen" || vorher.art === "neu";
    if (!angebot) setzeStand({ art: "sucht" });
    try {
      const a = angabenLesen(await (await holen(angabenDatei(u.system, u.prozessor))).json());
      if (!neuerAls(a.version, u.version)) {
        neuste = null;
        rmSync(ordner, { recursive: true, force: true });
        setzeStand({ art: "aktuell" });
        return;
      }
      if (u.system === "windows") await laden(a);
      neuste = a;
      setzeStand({ art: u.system === "windows" ? "geladen" : "neu", version: a.version });
    } catch (fehler) {
      console.error(fehler);
      // Scheitert nach einem Angebot der Download einer noch neueren Version, ist dessen Datei schon weg.
      if (angebot && stand === vorher) setzeStand(vorher);
      else {
        neuste = null;
        setzeStand({ art: vonSelbst ? "ruhe" : "fehler" });
      }
    }
  }

  return {
    lesen,
    setzen: (neu) => {
      writeFileSync(`${merkzettel}.neu`, JSON.stringify({ an: neu }));
      renameSync(`${merkzettel}.neu`, merkzettel);
      u.melden(lesen());
    },
    suchen: (vonSelbst = false) => (suche ??= einmalSuchen(vonSelbst).finally(() => (suche = null))),
    installationsdatei: async () => {
      if (!neuste || stand.art !== "geladen") return null;
      const pfad = join(ordner, neuste.datei);
      return (await pruefsumme(pfad)) === neuste.sha512 ? pfad : null;
    },
    adresse: () => (neuste ? u.quelle + neuste.datei : null),
  };
}
