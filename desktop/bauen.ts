// Baut die Desktop-App (Ticket 585, 613), in diesem Ordner, nach `npm ci` hier und im Hauptordner.
//
// `npm run bauen`: für Windows.
// Ergebnis: desktop/ergebnis/Turned-Setup-<Version>.exe. Läuft unter Linux wie unter Windows.
// Den Helfer der Installation beschreibt desktop/windows/helfer.nsh.
//
// `npm run bauen:mac`: für den Mac, eine Datei für Apple-Chips und eine für Intel, docs/mac.md nennt das Werkzeug dafür.
// Ergebnis: desktop/ergebnis/Turned-<Version>-Mac-<Chip>.zip. Läuft unter Linux.
//
// `npm run bauen:linux`: ein Paket für Debian, Ubuntu und verwandte Systeme (Ticket 718).
// Ergebnis: desktop/ergebnis/Turned-<Version>-Linux.deb. Läuft unter Linux.
//
// Eine Installationsdatei entsteht nur, wenn der öffentliche Hauptschlüssel im Code steht. Danach unterschreibt der Gründer die
// Angaben zur Version mit unterschreiben.ts, erst dann nimmt Turned sie an (Ticket 659, docs/release.md).
//
// `--schnell` nutzt die Pakete vom letzten Bau weiter.
// Der gepackte Ordner desktop/ergebnis/linux/linux-unpacked startet auch ohne Installieren, um Start und Ende zu prüfen.
import { Arch, build as packen, Platform, type Configuration } from "electron-builder";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, join, relative, resolve } from "node:path";
import { build, type Plugin } from "vite";
import { cloudflaredBeilegen, type DATEIEN } from "./cloudflared.ts";
import { angabenDatei, OEFFENTLICHE, schluesselVerlangen, systemName, unsignierteDatei, type Angaben } from "./fenster/unterschrift.ts";
import { architekturBehalten, programmLesen } from "./mac/macho.ts";
import { paketPruefen, signieren } from "./mac/signieren.ts";
import { pruefsummeVon } from "./version-unterschreiben.ts";

const system = process.argv[2] === "linux" || process.argv[2] === "mac" ? process.argv[2] : "windows";
const windows = system === "windows";
const mac = system === "mac";
/** Nur den Mac gibt es in zwei Arten, `node bauen.ts mac arm64` und `node bauen.ts mac x64`. */
const prozessor = mac && process.argv[3] === "arm64" ? "arm64" : "x64";
const HIER = import.meta.dirname;
const WURZEL = dirname(HIER);
const BAU = join(HIER, "bau", mac ? `mac-${prozessor}` : system);
const KLEINSTES_MACOS = "13.0";
/** Der Teil im Installationsordner unter resources/turned, gleich aufgebaut wie das Repository. */
const TURNED = join(BAU, "turned");
const FENSTER = join(BAU, "fenster");
const LIZENZEN = join(BAU, "lizenzen");
const PAKETE = join(BAU, "pakete");
const HELFER = join(BAU, "helfer.nsh");

interface Paket {
  name: string;
  version: string;
  license?: string | { type?: string };
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}
const paketLesen = (ordner: string) => JSON.parse(readFileSync(join(ordner, "package.json"), "utf8")) as Paket;
const paket = paketLesen(WURZEL);

/** Installiert die Pakete der Zielplattform nach package-lock.json in einen eigenen Ordner, ohne Skripte auszuführen. */
function paketeHolen(): void {
  mkdirSync(PAKETE, { recursive: true });
  for (const datei of ["package.json", "package-lock.json"]) cpSync(join(WURZEL, datei), join(PAKETE, datei));
  const argumente = ["ci", "--ignore-scripts", "--no-audit", "--no-fund", `--os=${{ windows: "win32", linux: "linux", mac: "darwin" }[system]}`, `--cpu=${prozessor}`, ...(system === "linux" ? ["--libc=glibc"] : [])];
  execFileSync("npm", argumente, { cwd: PAKETE, stdio: "inherit", shell: process.platform === "win32" });
}

/** Der Ordner von `name`, wie ihn Node von `von` aus fände, oder null. */
function paketFinden(name: string, von: string): string | null {
  for (let ordner = von; ordner.startsWith(PAKETE); ordner = dirname(ordner)) {
    const pfad = join(ordner, "node_modules", name);
    if (existsSync(join(pfad, "package.json"))) return pfad;
  }
  return null;
}

/** Alle Pakete, die `namen` zur Laufzeit brauchen, als Ordner. */
function mitAbhaengigkeiten(namen: Iterable<string>): Set<string> {
  const gefunden = new Set<string>();
  const besuchen = (name: string, von: string, noetig: boolean) => {
    const ordner = paketFinden(name, von);
    if (!ordner) {
      if (noetig) throw new Error(`Paket ${name} fehlt, gebraucht von ${von}`);
      return;
    }
    if (gefunden.has(ordner)) return;
    gefunden.add(ordner);
    const p = paketLesen(ordner);
    for (const n of Object.keys(p.dependencies ?? {})) besuchen(n, ordner, p.optionalDependencies?.[n] === undefined);
    for (const n of Object.keys(p.optionalDependencies ?? {})) besuchen(n, ordner, false);
    for (const n of Object.keys(p.peerDependencies ?? {})) if (!p.peerDependenciesMeta?.[n]?.optional) besuchen(n, ordner, false);
  };
  for (const name of namen) besuchen(name, PAKETE, true);
  return gefunden;
}

/** Diese Pakete lesen eigene Dateien, etwa Programme, WebAssembly und Schriften. Sie bleiben, wie npm sie liefert. */
const EINZELN = ["@llamaindex/liteparse", "@resvg/resvg-wasm", "node-tikzjax", "pdfjs-dist", "transcribe-cpp"];

/**
 * Im Bündel liegt der Code nicht mehr dort, wo er im Repository liegt. Damit `import.meta.url` weiter auf den alten Ort
 * zeigt, rechnet dieses Plugin ihn aus. Jede Datei des Ergebnisses liegt dafür zwei Ordner tief.
 */
const orteBehalten: Plugin = {
  name: "orte-behalten",
  transform(code, id) {
    const pfad = relative(WURZEL, id).replaceAll("\\", "/");
    if (!/^(src|desktop)\/.+\.ts$/.test(pfad) || !code.includes("import.meta.url")) return null;
    return { code: code.replaceAll("import.meta.url", `new URL("../../${pfad.replace(/\.ts$/, ".js")}", import.meta.url).href`), map: null };
  },
};

/**
 * Übersetzt den Dienst mit dem ganzen Server und seinen Paketen in wenige Dateien. Einzeln lüde Node beim Start über 700
 * (Ticket 744). Gibt die Pakete zurück, die er trotzdem einzeln lädt.
 */
async function dienstBauen(): Promise<string[]> {
  await build({
    configFile: false,
    root: WURZEL,
    logLevel: "warn",
    plugins: [orteBehalten],
    // `pg` lädt `pg-native` nur, wenn es jemand installiert hat.
    ssr: { noExternal: true, external: [...EINZELN, "pg-native"], target: "node" },
    build: {
      ssr: true,
      target: "node22",
      outDir: TURNED,
      emptyOutDir: true,
      minify: false,
      copyPublicDir: false,
      rolldownOptions: {
        input: [join(HIER, "dienst", "dienst.ts"), join(HIER, "dienst", "sicherung-prozess.ts"), join(WURZEL, "src", "server", "schaltplan-programm.ts"), join(WURZEL, "src", "server", "umschrift-prozess.ts"), join(WURZEL, "src", "server", "tunnel-prozess.ts")],
        output: { format: "es", entryFileNames: ({ facadeModuleId }) => relative(WURZEL, facadeModuleId ?? "").replaceAll("\\", "/").replace(/\.ts$/, ".js"), chunkFileNames: "src/server/[name]-[hash].js" },
      },
    },
  });
  for (const pfad of ["drizzle", "src/server/probe-pdfs", "src/server/gateway/katalog-kopie.json", "src/server/svg-png-arbeiter.js", "dist/web"]) {
    // Die Zwischenstände des Schemas braucht nur, wer neue Migrationen erzeugt.
    cpSync(join(WURZEL, pfad), join(TURNED, pfad), { recursive: true, filter: (datei) => !datei.endsWith("_snapshot.json") });
  }
  writeFileSync(join(TURNED, "package.json"), JSON.stringify({ name: "turned", version: paket.version, type: "module" }));
  return EINZELN;
}

/** Postgres ohne die Teile, die Turned nicht nutzt, etwa Perl, Python und die Oberfläche von StackBuilder. */
function postgresKopieren(): void {
  const quelle = join(PAKETE, "node_modules", "@embedded-postgres", `${mac ? "darwin" : system}-${prozessor}`, "native");
  const ziel = join(TURNED, "postgres");
  const unnoetig = /^(wx|testplug|libcurl|libecpg|libpgtypes|libxslt|icuio|icutu)/;
  const bibliotheken = /^(dict_snowball|plpgsql|pg_trgm|.+_and_.+|lib.+|postgresql)/;
  const erweiterungen = /^(plpgsql|pg_trgm)/;
  cpSync(quelle, ziel, {
    recursive: true,
    dereference: true,
    filter: (pfad) => {
      const name = basename(pfad);
      const ordner = basename(dirname(pfad));
      if (pfad === quelle || dirname(pfad) === quelle) return true;
      if (ordner === "bin") return !unnoetig.test(name);
      if (name.endsWith(".lib")) return false;
      if (ordner === "lib" || dirname(pfad).endsWith(join("lib", "postgresql"))) return bibliotheken.test(name);
      if (ordner === "extension") return erweiterungen.test(name);
      return !(/^(share|postgresql)$/.test(ordner) && (name === "locale" || name === "doc"));
    },
  });
  if (windows) return;
  if (mac) {
    macAufraeumen(ziel);
    return;
  }
  const verweise = JSON.parse(readFileSync(join(quelle, "pg-symlinks.json"), "utf8")) as { source: string; target: string }[];
  for (const { source, target } of verweise) cpSync(join(dirname(quelle), source), join(TURNED, "postgres", target.replace(/^native\//, "")), { dereference: true });
}

/**
 * Die Programme für den Mac enthalten beide Architekturen, und dieselbe Bibliothek liegt unter bis zu drei Namen da. Behält
 * die passende Architektur und nur die Namen, die ein Programm lädt.
 */
function macAufraeumen(postgres: string): void {
  const dateien = readdirSync(postgres, { recursive: true, encoding: "utf8" }).map((name) => join(postgres, name));
  const programme = dateien.filter((pfad) => statSync(pfad).isFile() && programmLesen(pfad) !== null);
  for (const pfad of programme) architekturBehalten(pfad, prozessor);
  const gebraucht = new Set<string>();
  const besuchen = (pfad: string) => {
    if (gebraucht.has(pfad)) return;
    gebraucht.add(pfad);
    for (const name of programmLesen(pfad)?.bibliotheken ?? []) if (name.startsWith("@rpath/")) besuchen(join(postgres, "lib", basename(name)));
  };
  for (const pfad of programme) if (dirname(pfad) !== join(postgres, "lib")) besuchen(pfad);
  for (const pfad of programme) if (!gebraucht.has(pfad)) rmSync(pfad);
}

/** Der Lizenztext jedes Pakets, das der Server lädt oder das in der Oberfläche steckt. */
function lizenzenSammeln(): void {
  mkdirSync(LIZENZEN, { recursive: true });
  cpSync(join(WURZEL, "LICENSE"), join(LIZENZEN, "Turned-LICENSE.txt"));
  cpSync(join(WURZEL, "LICENSE-EXCEPTION.md"), join(LIZENZEN, "Turned-LICENSE-EXCEPTION.txt"));
  cpSync(join(HIER, "lizenzen"), join(LIZENZEN, "programme"), { recursive: true });
  const texte = [...mitAbhaengigkeiten(Object.keys(paket.dependencies ?? {}))].sort().map((ordner) => {
    const p = paketLesen(ordner);
    const lizenz = typeof p.license === "string" ? p.license : (p.license?.type ?? "siehe Text");
    const dateien = readdirSync(ordner).filter((d) => /^(licen[sc]e|copying|notice|copyright)/i.test(d) && !/\.(js|ts|json)$/i.test(d));
    // Manche Pakete legen die Texte in einen Ordner "licenses".
    const pfade = dateien.flatMap((d) => (statSync(join(ordner, d)).isDirectory() ? readdirSync(join(ordner, d), { recursive: true, encoding: "utf8" }).map((n) => join(d, n)).filter((n) => statSync(join(ordner, n)).isFile()) : [d]));
    const text = pfade.map((d) => readFileSync(join(ordner, d), "utf8").trim()).join("\n\n");
    return `${"=".repeat(80)}\n${p.name} ${p.version} (${lizenz})\n${"=".repeat(80)}\n\n${text || `The package contains no licence text. It names this licence: ${lizenz}.`}\n`;
  });
  writeFileSync(join(LIZENZEN, "npm-packages.txt"), texte.join("\n"));
  writeFileSync(
    join(LIZENZEN, "README.txt"),
    [
      `Turned ${paket.version} is free software under the GNU AGPL 3.0, see Turned-LICENSE.txt and Turned-LICENSE-EXCEPTION.txt.`,
      "Source code: https://github.com/Curious-Sean/turned-prototype",
      "",
      "npm-packages.txt: libraries used by the server and the interface.",
      "programme: PostgreSQL, its libraries, the PDF reader and cloudflared.",
      `Electron and Chromium: LICENSE.electron.txt and LICENSES.chromium.html in ${mac ? "the folder above this one" : "the installation folder"}.`,
      "",
    ].join("\r\n"),
  );
}

async function fensterBauen(): Promise<void> {
  await build({
    configFile: false,
    root: HIER,
    logLevel: "warn",
    ssr: { external: true, target: "node" },
    build: { ssr: true, target: "node22", outDir: FENSTER, emptyOutDir: true, minify: false, rolldownOptions: { input: join(HIER, "fenster", "haupt.ts"), external: ["electron"], output: { entryFileNames: "haupt.js" } } },
  });
  for (const datei of ["start.html", "start.css", "start.js", "preload.cjs", "preload-turned.cjs"]) cpSync(join(HIER, "fenster", datei), join(FENSTER, datei));
  writeFileSync(
    join(FENSTER, "package.json"),
    JSON.stringify({ name: "turned", productName: "Turned", version: paket.version, description: "Turned", author: "Turned", license: paket.license, type: "module", main: "haupt.js", homepage: "https://turned.ch/", desktopName: "turned.desktop" }),
  );
}

/**
 * Schreibt für die Installationsdatei auf, was Turned in den Programmordner legt (Ticket 617). Das Deinstallieren löscht
 * nur diese Einträge, eigene Dateien der Person bleiben. `gepackt` ist der fertige Programmordner.
 */
function helferSchreiben(gepackt: string): void {
  const dateien = readdirSync(gepackt, { recursive: true, encoding: "utf8" });
  const megabytes = dateien.reduce((summe, name) => summe + statSync(join(gepackt, name)).size, 0) / 1024 ** 2;
  // Windows erlaubt 259 Zeichen. Beim Aktualisieren liegt die alte Version kurz im Unterordner "turned-alt".
  const pfadMax = 259 - "\\turned-alt\\".length - Math.max(...dateien.map((name) => name.length));
  // Das Deinstallieren selbst kommt erst beim Installieren dazu. In debug.log schreibt Chromium, wenn es Fehler meldet.
  const eintraege = [...readdirSync(gepackt), "Uninstall Turned.exe", "debug.log"];
  writeFileSync(
    HELFER,
    [
      // Einmal ausgepackt für temporäre Dateien, einmal am Ziel, dazu die gepackten Dateien.
      `!define TURNED_PLATZ_MB ${Math.ceil((megabytes * 2.5) / 100) * 100}`,
      `!define TURNED_PFAD_MAX ${pfadMax}`,
      "!macro turnedEintraege MAKRO",
      ...eintraege.map((name) => `  !insertmacro \${MAKRO} "${name}"`),
      "!macroend",
      ...["deinstallieren.nsh", "helfer.nsh", "texte.nsh"].map((name) => `!include "${join(HIER, "windows", name)}"`),
      "",
    ].join("\n"),
  );
}

let hinweis: string | null = null;
try {
  hinweis = schluesselVerlangen(OEFFENTLICHE);
} catch (fehler) {
  console.error((fehler as Error).message);
  process.exit(1);
}
for (const ordner of [TURNED, FENSTER, LIZENZEN]) rmSync(ordner, { recursive: true, force: true });
if (!process.argv.includes("--schnell")) paketeHolen();
execFileSync(process.execPath, [join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--logLevel", "error"], { cwd: WURZEL, stdio: "inherit" });
const pakete = await dienstBauen();
/** Programme für andere Systeme, die liteparse in jedes Paket legt. `.bare` lädt nur die Laufzeit Bare, nie Node. */
const fremd = { windows: /\.(so|dylib)$|\.(linux|darwin)-[^/\\]+\.node$/, mac: /\.(so|dll|bare)$|\.(linux|win32)-[^/\\]+\.node$/, linux: /\.bare$/ }[system];
for (const ordner of mitAbhaengigkeiten(pakete)) {
  // Trotz `--libc=glibc` kommen Pakete für die C-Bibliothek musl mit. Debian und Ubuntu nutzen glibc.
  if (ordner.endsWith("-musl")) continue;
  cpSync(ordner, join(TURNED, ordner.slice(PAKETE.length + 1)), {
    recursive: true,
    // Ein Paket im Paket kopiert die Schleife selbst, falls der Server es braucht. Typen und Quellkarten liest niemand.
    filter: (pfad) => pfad === ordner || (basename(pfad) !== "node_modules" && !/\.(map|d\.[cm]?ts)$/.test(pfad) && !fremd.test(pfad)),
  });
}
postgresKopieren();
await cloudflaredBeilegen(`${system}-${prozessor}` as keyof typeof DATEIEN, { ziel: join(TURNED, "cloudflared"), zwischenlager: join(HIER, "bau", "cloudflared") });
lizenzenSammeln();
await fensterBauen();

const einstellungen: Configuration = {
  appId: "ch.turned.app",
  productName: "Turned",
  copyright: "GNU AGPL 3.0",
  electronVersion: paketLesen(join(HIER, "node_modules", "electron")).version,
  directories: { app: FENSTER, output: join(HIER, "ergebnis", ...(windows ? [] : [mac ? `mac-${prozessor}` : system])), buildResources: join(HIER, "fenster") },
  extraResources: [
    { from: LIZENZEN, to: "lizenzen", filter: ["**/*"] },
    { from: TURNED, to: "turned", filter: ["**/*"] },
    // Ohne diese Zeile lässt electron-builder den Ordner node_modules aus.
    { from: join(TURNED, "node_modules"), to: "turned/node_modules", filter: ["**/*"] },
  ],
  npmRebuild: false,
  publish: null,
  toolsets: { wine: "1.0.1" },
  electronLanguages: ["de", "en-US"],
  // Der Dienst läuft mit dem Node aus Electron, darum bleibt `runAsNode` an. Fremde Schalter für Node bleiben aus.
  electronFuses: {
    runAsNode: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableCookieEncryption: true,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  win: { target: "nsis", icon: join(HIER, "fenster", "logo.png") },
  mac: {
    target: "dir",
    icon: join(HIER, "mac", "icon.svg"),
    category: "public.app-category.education",
    // So viel verlangen Electron und der PDF-Leser. Die Prüfung des Pakets vergleicht es mit jedem Programm.
    minimumSystemVersion: KLEINSTES_MACOS,
    artifactName: `Turned-\${version}-Mac-${prozessor === "arm64" ? "Apple-Chip" : "Intel"}.\${ext}`,
    extraResources: [{ from: join(HIER, "mac", "InfoPlist.strings"), to: "de.lproj/InfoPlist.strings" }],
    // Null streicht die Texte, die electron-builder für Kamera und Bluetooth vorgibt: Turned fragt nur nach dem Mikrofon.
    extendInfo: {
      NSMicrophoneUsageDescription: "Turned only records you when you speak an answer, and turns it into text.",
      NSCameraUsageDescription: null,
      NSBluetoothAlwaysUsageDescription: null,
      NSBluetoothPeripheralUsageDescription: null,
      NSAudioCaptureUsageDescription: null,
    },
  },
  linux: {
    target: "dir",
    icon: join(HIER, "fenster", "logo.png"),
    category: "Education",
    synopsis: "Learning platform with an AI tutor",
    maintainer: "Turned <info@turned.ch>",
    vendor: "Turned",
    // Mit `desktopName` oben ordnet Linux das Fenster dem Eintrag im Menü zu.
    syncDesktopName: true,
    artifactName: "Turned-${version}-Linux.${ext}",
  },
  // Die Vorgabe xz bräuchte beim Bauen ein Programm, das oft fehlt.
  deb: { compression: "gz" },
  afterPack: ({ appOutDir }) => {
    if (windows) helferSchreiben(appOutDir);
    return Promise.resolve();
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    packElevateHelper: false,
    createDesktopShortcut: false,
    installerLanguages: ["en_US", "de_DE"],
    artifactName: "Turned-Setup-${version}.${ext}",
    deleteAppDataOnUninstall: false,
    include: HELFER,
    differentialPackage: false,
  },
};
if (process.platform === "linux") process.env.ELECTRON_BUILDER_WINE_TOOLSET_DIR = join(HIER, "wine-ersatz");
if (system === "linux") process.env.PATH = [process.env.PATH, join(HIER, "linux")].join(delimiter);
const fertigPacken = (ziel: "zip" | "deb", prepackaged: string) =>
  packen({ targets: plattform.createTarget(ziel, Arch[prozessor]), prepackaged, publish: "never", config: { ...einstellungen, directories: { ...einstellungen.directories, output: join(HIER, "ergebnis") } } });
const plattform = { windows: Platform.WINDOWS, linux: Platform.LINUX, mac: Platform.MAC }[system];
let ergebnis = await packen({ targets: plattform.createTarget(null, Arch[prozessor]), publish: "never", config: einstellungen });
if (mac) {
  const app = join(HIER, "ergebnis", `mac-${prozessor}`, prozessor === "arm64" ? "mac-arm64" : "mac", "Turned.app");
  signieren(app);
  console.log(`${paketPruefen(app, prozessor, KLEINSTES_MACOS)} Programme geprüft: Architektur, Bibliotheken und Signatur`);
  ergebnis = await fertigPacken("zip", app);
}
if (system === "linux") ergebnis = await fertigPacken("deb", join(HIER, "ergebnis", "linux", "linux-unpacked"));
// Ticket 633: Damit findet Turned die neue Version. Zu GitHub gehört erst die Datei, die unterschreiben.ts daraus macht.
const installation = ergebnis.find((datei) => /\.(exe|zip|deb)$/.test(datei));
if (!installation) throw new Error("Die Installationsdatei fehlt im Ergebnis.");
const name = systemName(system, prozessor);
const angaben: Angaben = { system: name, version: paket.version, datei: basename(installation), bytes: statSync(installation).size, sha512: await pruefsummeVon(installation) };
// Eine Unterschrift vom letzten Bau gehört nicht zu dieser Datei.
rmSync(join(HIER, "ergebnis", angabenDatei(name)), { force: true });
const ziel = join(HIER, "ergebnis", unsignierteDatei(name));
writeFileSync(ziel, `${JSON.stringify(angaben, null, 2)}\n`);
ergebnis = [...ergebnis, ziel];
for (const datei of ergebnis) console.log(resolve(datei));
console.log("Als Nächstes unterschreibt der Gründer die Version, siehe docs/release.md. Ohne Unterschrift nimmt Turned sie nicht an.");
if (hinweis !== null) console.warn(hinweis);
