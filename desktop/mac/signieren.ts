// Ticket 613: signiert die Mac-App ohne Zertifikat (ad hoc) und prüft das fertige Paket. Macs mit Apple-Chip starten nur
// signierte Programme. Apples `codesign` läuft nur auf einem Mac, darum signiert `rcodesign` (docs/mac.md).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, readSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { haertungEntfernen, programmLesen, type Architektur, type Programm } from "./macho.ts";

/** Alle Dateien und Verknüpfungen unter `ordner`. */
function dateien(ordner: string): string[] {
  return readdirSync(ordner, { withFileTypes: true }).flatMap((eintrag) => {
    const pfad = join(ordner, eintrag.name);
    return eintrag.isDirectory() ? dateien(pfad) : [pfad];
  });
}
const echteDateien = (ordner: string) => dateien(ordner).filter((pfad) => lstatSync(pfad).isFile());

/** Signiert jedes Programm in `app` und zuletzt das Ganze. */
export function signieren(app: string): void {
  const rcodesign = process.env.RCODESIGN;
  if (!rcodesign) throw new Error("RCODESIGN fehlt: der Pfad zu rcodesign, siehe docs/mac.md, \"Building the files\"");
  // rcodesign übernimmt Merkmale einer alten Signatur. Postgres kommt mit "Hardened Runtime" von EnterpriseDB und lüde
  // danach seine eigenen Bibliotheken nicht mehr, weil einer Signatur ohne Zertifikat die Team-Nummer fehlt.
  for (const pfad of echteDateien(app)) haertungEntfernen(pfad);
  execFileSync(rcodesign, ["sign", app], { stdio: ["ignore", "ignore", "inherit"] });
}

const summe = (inhalt: Uint8Array) => createHash("sha256").update(inhalt).digest("hex");
const kopf = (pfad: string) => {
  const anfang = Buffer.alloc(4);
  const datei = openSync(pfad, "r");
  readSync(datei, anfang, 0, 4, 0);
  closeSync(datei);
  return anfang.toString("latin1");
};

/** Prüft das Verzeichnis `_CodeSignature/CodeResources`: Es nennt jede Datei neben dem Hauptprogramm, und jede Prüfsumme stimmt. */
function verzeichnisPruefen(inhalt: string, hauptprogramm: string, fehler: string[]): void {
  const verzeichnis = readFileSync(join(inhalt, "_CodeSignature", "CodeResources"), "utf8");
  const zweites = /<key>files2<\/key>\s*<dict>([\s\S]*?)\n\t<\/dict>/.exec(verzeichnis)?.[1] ?? "";
  const eintraege = new Map([...zweites.matchAll(/\n\t\t<key>(.*?)<\/key>\s*<dict>([\s\S]*?)\n\t\t<\/dict>/g)].map((t) => [(t[1] ?? "").replaceAll("&amp;", "&"), t[2] ?? ""]));
  // Ein Bündel im Bündel hat eine eigene Signatur und ein eigenes Verzeichnis.
  const eigene = [...eintraege].filter(([, e]) => e.includes("<key>cdhash</key>")).map(([name]) => join(inhalt, name));
  for (const pfad of dateien(inhalt)) {
    const name = relative(inhalt, pfad);
    if (pfad === hauptprogramm || name.startsWith("_CodeSignature/") || name === "Info.plist" || name === "PkgInfo" || name === "Resources/Info.plist") continue;
    if (eigene.some((e) => pfad === e || pfad.startsWith(`${e}/`))) continue;
    const eintrag = eintraege.get(name);
    if (eintrag === undefined) fehler.push(`${pfad}: fehlt im Verzeichnis der Signatur`);
    else if (lstatSync(pfad).isSymbolicLink()) {
      if (!eintrag.includes(`<string>${readlinkSync(pfad)}</string>`)) fehler.push(`${pfad}: Verknüpfung weicht vom Verzeichnis ab`);
    } else {
      const erwartet = /<key>hash2<\/key>\s*<data>\s*([\s\S]*?)\s*<\/data>/.exec(eintrag)?.[1];
      if (!erwartet || Buffer.from(erwartet, "base64").toString("hex") !== summe(readFileSync(pfad))) fehler.push(`${pfad}: Prüfsumme weicht vom Verzeichnis ab`);
    }
  }
  for (const name of eintraege.keys()) if (!existsSync(join(inhalt, name)) && !lstatSync(join(inhalt, name), { throwIfNoEntry: false })) fehler.push(`${name}: steht im Verzeichnis der Signatur, fehlt aber`);
}

/**
 * Ticket 694: Cloudflare baut `cloudflared` seit 2025 mit der Angabe macOS 15. Sie hält ein eigenständiges Programm nicht
 * auf. Alles, was die Fassung 2026.12.2 aus macOS lädt, gibt es schon in 13, auf einem echten Mac mit 13 ist das ungeprüft.
 */
const CLOUDFLARED = join("Contents", "Resources", "turned", "cloudflared", "cloudflared");

/**
 * Prüft ohne Werkzeuge von Apple: Jedes Programm hat die richtige Architektur, eine stimmende Signatur ohne "Hardened
 * Runtime" und findet seine Bibliotheken im Paket oder in macOS. Nichts darin gehört zu Windows oder Linux, und jede Datei
 * steht mit ihrer Prüfsumme in einer Signatur. Wirft mit allen Funden. Gibt die Zahl der Programme zurück.
 */
export function paketPruefen(app: string, architektur: Architektur, kleinstesMacos: string): number {
  const fehler: string[] = [];
  const zahl = (fassung: string) => fassung.split(".").reduce((summe, teil, i) => summe + Number(teil) / 1000 ** i, 0);
  const programme = new Map<string, Programm>();
  for (const pfad of echteDateien(app)) {
    const anfang = kopf(pfad);
    if (anfang.startsWith("\x7fELF") || anfang.startsWith("MZ")) fehler.push(`${pfad}: Programm für Linux oder Windows`);
    const programm = programmLesen(pfad);
    if (!programm) continue;
    programme.set(pfad, programm);
    const { signatur } = programm;
    if (programm.architektur !== architektur) fehler.push(`${pfad}: Architektur ${programm.architektur}`);
    if (!programm.macos || (zahl(programm.macos) > zahl(kleinstesMacos) && relative(app, pfad) !== CLOUDFLARED)) fehler.push(`${pfad}: verlangt macOS ${programm.macos ?? "?"}`);
    if (!signatur?.stimmt) fehler.push(`${pfad}: Signatur fehlt oder stimmt nicht`);
    else if (!signatur.adhoc || signatur.gehaertet || signatur.vomLinker) fehler.push(`${pfad}: Signatur hat falsche Merkmale`);
  }

  // macOS sucht auch dort, wo das Programm sucht, das eine Bibliothek lädt. Die Frameworks lädt das Hauptprogramm.
  const macos = join(app, "Contents", "MacOS");
  const vomHauptprogramm = (programme.get(join(macos, basename(app, ".app")))?.suchpfade ?? []).map((ort) => ort.replace("@executable_path", macos));
  for (const [pfad, { bibliotheken, suchpfade }] of programme) {
    const aufloesen = (ort: string) => ort.replace(/^@(loader|executable)_path/, dirname(pfad));
    for (const name of bibliotheken) {
      if (name.startsWith("/usr/lib/") || name.startsWith("/System/Library/")) continue;
      const orte = name.startsWith("@rpath/") ? [...suchpfade, ...(pfad.startsWith(join(app, "Contents", "Frameworks")) ? vomHauptprogramm : [])].map((s) => join(aufloesen(s), name.slice(7))) : [aufloesen(name)];
      if (!orte.some((ort) => resolve(ort).startsWith(`${app}/`) && existsSync(ort))) fehler.push(`${pfad}: findet ${name} nicht`);
    }
  }

  // Jedes Bündel (Programm oder Framework) hat ein Hauptprogramm, dessen Signatur Info.plist und das Verzeichnis festhält.
  for (const verzeichnis of dateien(app).filter((p) => p.endsWith("/_CodeSignature/CodeResources"))) {
    const inhalt = dirname(dirname(verzeichnis));
    const plist = [join(inhalt, "Info.plist"), join(inhalt, "Resources", "Info.plist")].find((p) => existsSync(p)) ?? "";
    const name = /<key>CFBundleExecutable<\/key>\s*<string>(.*?)<\/string>/.exec(readFileSync(plist, "utf8"))?.[1] ?? "";
    const hauptprogramm = [join(inhalt, "MacOS", name), join(inhalt, name)].find((p) => programme.has(p)) ?? "";
    const signatur = programme.get(hauptprogramm)?.signatur;
    if (signatur?.infoPlist !== summe(readFileSync(plist))) fehler.push(`${plist}: weicht von der Signatur ab`);
    if (signatur?.codeResources !== summe(readFileSync(verzeichnis))) fehler.push(`${verzeichnis}: weicht von der Signatur ab`);
    verzeichnisPruefen(inhalt, hauptprogramm, fehler);
  }
  if (!existsSync(join(app, "Contents", "_CodeSignature", "CodeResources"))) fehler.push(`${basename(app)}: nicht als Ganzes signiert`);
  if (fehler.length > 0) throw new Error(`Das Paket für den Mac ist fehlerhaft:\n${fehler.join("\n")}`);
  return programme.size;
}
