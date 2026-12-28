// Ticket 613: liest Programme von macOS (Format Mach-O), ohne Werkzeuge von Apple. Aufbau nach den Headern
// `mach-o/loader.h` und `kern/cs_blobs.h` in github.com/apple-oss-distributions (xnu).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export type Architektur = "arm64" | "x64";

/** Eine eingebettete Signatur, soweit die Prüfung sie braucht. */
export interface Signatur {
  kennung: string;
  /** Ohne Zertifikat, also ohne Konto bei Apple. */
  adhoc: boolean;
  /** Vom Linker statt von einem Signierwerkzeug. Sie deckt nur das Programm selbst ab, keine Dateien daneben. */
  vomLinker: boolean;
  /** "Hardened Runtime": Das Programm lädt nur Bibliotheken mit derselben Team-Nummer von Apple. */
  gehaertet: boolean;
  /** Die Prüfsummen über das Programm stimmen, Seite für Seite. */
  stimmt: boolean;
  /** SHA-256 von Info.plist und `_CodeSignature/CodeResources`, wie die Signatur sie festhält, sonst null. */
  infoPlist: string | null;
  codeResources: string | null;
}

export interface Programm {
  /** "andere" auch für eine Datei mit mehreren Architekturen. */
  architektur: Architektur | "andere";
  /** Kleinste Fassung von macOS, etwa "11.0". */
  macos: string | null;
  bibliotheken: string[];
  suchpfade: string[];
  signatur: Signatur | null;
}

const MAGIE_64 = 0xfeedfacf;
const MAGIE_MEHRERE = 0xcafebabe;
const ARCHITEKTUR: Record<number, Architektur> = { 0x0100000c: "arm64", 0x01000007: "x64" };
const LC = { rpath: 0x8000001c, version: 0x24, build: 0x32, signatur: 0x1d };
/** LC_LOAD_DYLIB, LC_LOAD_WEAK_DYLIB, LC_REEXPORT_DYLIB, LC_LOAD_UPWARD_DYLIB, LC_LAZY_LOAD_DYLIB */
const LC_BIBLIOTHEK = new Set([0xc, 0x80000018, 0x8000001f, 0x80000023, 0x20]);
const CS = { huelle: 0xfade0cc0, verzeichnis: 0xfade0c02, adhoc: 0x2, vomLinker: 0x20000, gehaertet: 0x10000, sha256: 2 };

const sha256 = (daten: Uint8Array) => createHash("sha256").update(daten).digest("hex");
const text = (daten: Buffer, von: number) => daten.toString("utf8", von, daten.indexOf(0, von));

function signaturLesen(datei: Buffer, von: number): Signatur | null {
  if (datei.readUInt32BE(von) !== CS.huelle) return null;
  // Eine Signatur kann mehrere Verzeichnisse enthalten, für alte Systeme eines mit SHA-1. Es zählt jenes mit SHA-256.
  for (let i = 0; i < datei.readUInt32BE(von + 8); i++) {
    const v = von + datei.readUInt32BE(von + 16 + 8 * i);
    if (datei.readUInt32BE(v) !== CS.verzeichnis || datei[v + 37] !== CS.sha256) continue;
    const merkmale = datei.readUInt32BE(v + 12);
    const summen = v + datei.readUInt32BE(v + 16);
    const besondere = datei.readUInt32BE(v + 24);
    const anzahl = datei.readUInt32BE(v + 28);
    const ende = datei.readUInt32BE(v + 32);
    const seite = 2 ** (datei[v + 39] ?? 0);
    const summe = (nr: number) => datei.toString("hex", summen + 32 * nr, summen + 32 * (nr + 1));
    const besonders = (nr: number) => (nr <= besondere && !/^0+$/.test(summe(-nr)) ? summe(-nr) : null);
    let stimmt = ende === von && anzahl === Math.ceil(ende / seite);
    for (let s = 0; stimmt && s < anzahl; s++) stimmt = sha256(datei.subarray(s * seite, Math.min((s + 1) * seite, ende))) === summe(s);
    return {
      kennung: text(datei, v + datei.readUInt32BE(v + 20)),
      adhoc: (merkmale & CS.adhoc) !== 0,
      vomLinker: (merkmale & CS.vomLinker) !== 0,
      gehaertet: (merkmale & CS.gehaertet) !== 0,
      stimmt,
      infoPlist: besonders(1),
      codeResources: besonders(3),
    };
  }
  return null;
}

/** Liest ein Programm oder eine Bibliothek. Null heisst: Die Datei ist kein Programm von macOS. */
export function programmLesen(pfad: string): Programm | null {
  const datei = readFileSync(pfad);
  if (datei.length < 32) return null;
  const ergebnis: Programm = { architektur: "andere", macos: null, bibliotheken: [], suchpfade: [], signatur: null };
  if (datei.readUInt32BE(0) === MAGIE_MEHRERE) return ergebnis;
  if (datei.readUInt32LE(0) !== MAGIE_64) return null;
  ergebnis.architektur = ARCHITEKTUR[datei.readUInt32LE(4)] ?? "andere";
  const fassung = (n: number) => `${n >>> 16}.${(n >>> 8) & 255}`;
  for (let i = 0, p = 32; i < datei.readUInt32LE(16); i++, p += datei.readUInt32LE(p + 4)) {
    const art = datei.readUInt32LE(p);
    if (LC_BIBLIOTHEK.has(art)) ergebnis.bibliotheken.push(text(datei, p + datei.readUInt32LE(p + 8)));
    else if (art === LC.rpath) ergebnis.suchpfade.push(text(datei, p + datei.readUInt32LE(p + 8)));
    else if (art === LC.build) ergebnis.macos = fassung(datei.readUInt32LE(p + 12));
    else if (art === LC.version) ergebnis.macos = fassung(datei.readUInt32LE(p + 8));
    else if (art === LC.signatur) ergebnis.signatur = signaturLesen(datei, datei.readUInt32LE(p + 8));
  }
  return ergebnis;
}

/** Behält von einer Datei für mehrere Architekturen nur den Teil für `architektur`, wie `lipo -thin` von Apple. */
export function architekturBehalten(pfad: string, architektur: Architektur): void {
  const datei = readFileSync(pfad);
  if (datei.length < 8 || datei.readUInt32BE(0) !== MAGIE_MEHRERE) return;
  for (let i = 0; i < datei.readUInt32BE(4); i++) {
    const [art, , von, laenge] = [0, 4, 8, 12].map((n) => datei.readUInt32BE(8 + 20 * i + n)) as [number, number, number, number];
    if (ARCHITEKTUR[art] === architektur) {
      writeFileSync(pfad, datei.subarray(von, von + laenge));
      return;
    }
  }
  throw new Error(`${pfad} enthält kein Programm für ${architektur}`);
}

/** Löscht das Merkmal "Hardened Runtime" aus allen Verzeichnissen der Signatur. Danach stimmt sie nicht mehr, die Datei muss neu signiert werden. */
export function haertungEntfernen(pfad: string): void {
  if (programmLesen(pfad)?.signatur?.gehaertet !== true) return;
  const datei = readFileSync(pfad);
  for (let i = 0, p = 32; i < datei.readUInt32LE(16); i++, p += datei.readUInt32LE(p + 4)) {
    if (datei.readUInt32LE(p) !== LC.signatur) continue;
    const von = datei.readUInt32LE(p + 8);
    for (let j = 0; j < datei.readUInt32BE(von + 8); j++) {
      const v = von + datei.readUInt32BE(von + 16 + 8 * j);
      if (datei.readUInt32BE(v) === CS.verzeichnis) datei.writeUInt32BE((datei.readUInt32BE(v + 12) & ~CS.gehaertet) >>> 0, v + 12);
    }
  }
  writeFileSync(pfad, datei);
}
