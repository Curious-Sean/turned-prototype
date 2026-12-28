// Zeichnet einen Schaltplan aus CircuiTikZ als SVG, in einem eigenen Prozess (Ticket 560). schaltplan.ts startet ihn mit Node, das die Typen beim Laden entfernt, pro
// Bild über eingesperrt.ts. Der Quelltext kommt vom Modell und ist nicht vertrauenswürdig.
//
// TeX läuft hier als WebAssembly aus node-tikzjax (LPPL-1.3c, siehe LICENSE-EXCEPTION.md). Es kennt nur die Dateien aus
// dem Paket, `\input` und `\write` erreichen also keine Datei des Servers.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";

const require = createRequire(import.meta.url);

/** So viel darf TeX schreiben. Seine Dateien liegen im Speicher, ausserhalb der Grenze von Node. Ein Schaltplan braucht unter 1 MB. */
const SCHREIBEN_MAX_BYTES = 20 * 1024 * 1024;
/** Zeichen, die Modelle in Beschriftungen gern direkt schreiben und die TeX hier sonst ablehnt. */
const ZEICHEN: Record<string, string> = { "03A9": "\\Omega", 2126: "\\Omega", "00B5": "\\mu", "03BC": "\\mu", "00B0": "^{\\circ}", "00B7": "\\cdot", 2212: "-" };

/** Der Text ohne Rahmen eines ganzen Dokuments, in einer Umgebung `circuitikz`. */
function zeichnung(quelltext: string): string {
  const inhalt = /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(quelltext)?.[1] ?? quelltext;
  return /\\begin\{(circuitikz|tikzpicture)\}/.test(inhalt) ? inhalt : `\\begin{circuitikz}\n${inhalt}\n\\end{circuitikz}`;
}

/** Die Schriften, die das SVG nennt, als Teil des SVG: In einem Bild lädt der Browser nichts nach. */
function schriftenEinbetten(svg: string): string {
  const ordner = join(dirname(require.resolve("node-tikzjax/package.json")), "css/bakoma/ttf");
  const namen = new Set([...svg.matchAll(/font-family="([a-z0-9]+)"/g)].map((t) => t[1]));
  const regeln = [...namen].map((n) => `@font-face{font-family:${n};src:url("data:font/ttf;base64,${readFileSync(join(ordner, `${n}.ttf`)).toString("base64")}")}`);
  return svg.replace(/^<svg [^>]*>/, (anfang: string) => `${anfang}<style>${regeln.join("")}</style>`);
}

// TeX meldet Fehler in einer Zeile, die mit "! " beginnt, und zeichnet mit \nonstopmode trotzdem weiter.
let gescheitert = false as boolean;
console.log = (zeile: unknown) => {
  if (typeof zeile === "string" && zeile.startsWith("! ")) gescheitert = true;
};
console.warn = console.error = () => undefined;

const quelltext = await text(process.stdin);
const { load, tex, dvi2svg } = require("node-tikzjax") as typeof import("node-tikzjax");
/** Die Ausgabe von TeX. Das Programm ersetzt ihre Funktionen, um das Schreiben zu zählen. */
const ausgabe = require("node-tikzjax/dist/library.js") as Record<string, ((datei: unknown, wert: unknown, laenge: number) => void) | undefined>;
let geschrieben = 0;
for (const name of ["put", "printString", "printChar", "printInteger", "printFloat", "printBoolean", "printNewline"]) {
  const schreiben = ausgabe[name];
  if (!schreiben) throw new Error(`node-tikzjax ohne ${name}`);
  ausgabe[name] = (datei: unknown, wert: unknown, laenge: number) => {
    // Ein Text aus TeX hat höchstens 255 Zeichen.
    geschrieben += name === "put" ? laenge : name === "printString" ? 255 : 16;
    if (geschrieben > SCHREIBEN_MAX_BYTES) process.exit(1);
    schreiben(datei, wert, laenge);
  };
}

await load();
const dvi = await tex(`\\begin{document}\n${zeichnung(quelltext)}\n\\end{document}`, {
  showConsole: true,
  // Rechtecke für Widerstände und Spannungspfeile von Plus nach Minus, wie in Europa üblich.
  texPackages: { circuitikz: "european,EFvoltages" },
  addToPreamble: Object.entries(ZEICHEN).map(([code, befehl]) => `\\DeclareUnicodeCharacter{${code}}{\\ensuremath{${befehl}}}`).join(""),
});
const svg = await dvi2svg(dvi, { disableOptimize: true });
if (gescheitert || !/<(path|text)[\s>]/.test(svg)) process.exit(1);
// Als Bild liest der Browser das SVG als XML, das kennt &nbsp; nicht.
process.stdout.write(schriftenEinbetten(svg.replaceAll("&nbsp;", "&#160;")));
