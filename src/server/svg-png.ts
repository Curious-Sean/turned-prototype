import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";

/**
 * Breite des PNG aus einem SVG in Pixeln. Die Notiz ist höchstens etwa 1000 CSS-Pixel breit (`main.notiz` in stil.css),
 * auf Bildschirmen mit doppelter Pixeldichte braucht ein Bild in voller Breite also 2000 Pixel (Ticket 113).
 */
export const SVG_PNG_BREITE = 2000;
/** Längste Seite des PNG. Ein sehr hohes SVG wird kleiner, damit Speicher und Rechenzeit begrenzt bleiben. */
export const SVG_PNG_LAENGSTE_SEITE = 4000;
/** So lange darf das Umwandeln dauern, dann bricht der Server ab. Startwert ohne Evidenz. */
export const SVG_ZEITLIMIT_MS = 10_000;

/** Schriften für Beschriftungen: Liberation Sans, die pdfjs-dist mitbringt (SIL Open Font License 1.1). */
const SCHRIFTSCHNITTE = ["Regular", "Bold", "Italic", "BoldItalic"];

/** WebAssembly von resvg und die Schriften, einmal pro Prozess geladen. Jeder Worker bekommt sie mit. */
let werkzeug: Promise<{ wasm: WebAssembly.Module; schriften: Uint8Array[] }> | undefined;
function werkzeugLaden() {
  werkzeug ??= (async () => {
    const require = createRequire(import.meta.url);
    const schriftordner = join(dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts");
    const [wasm, ...schriften] = await Promise.all([
      readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm")).then((bytes) => WebAssembly.compile(bytes)),
      ...SCHRIFTSCHNITTE.map(async (schnitt) => new Uint8Array(await readFile(join(schriftordner, `LiberationSans-${schnitt}.ttf`)))),
    ]);
    return { wasm, schriften };
  })();
  return werkzeug;
}

export type SvgUmwandlung = { ok: true; png: Uint8Array } | { ok: false };

/** Erkennt ein SVG am Anfang der Datei: Text, der mit "<" beginnt und früh ein <svg-Element hat. */
export function istSvg(daten: Uint8Array): boolean {
  const anfang = new TextDecoder("utf-8", { fatal: false }).decode(daten.subarray(0, 4096)).replace(/^\uFEFF/, "").trimStart();
  return anfang.startsWith("<") && /<svg[\s>]/.test(anfang);
}

/**
 * Wandelt ein SVG in ein PNG mit `breite` Pixeln Breite, die längste Seite höchstens `laengsteSeite`.
 * Jedes Bild bekommt einen eigenen Worker. Er rechnet neben dem Server her und endet spätestens nach `zeitLimitMs`.
 * Kaputte, leere oder zu aufwendige SVGs ergeben `{ ok: false }`, nie einen Absturz.
 */
export async function svgAlsPng(
  svg: Uint8Array,
  { zeitLimitMs = SVG_ZEITLIMIT_MS, breite = SVG_PNG_BREITE, laengsteSeite = SVG_PNG_LAENGSTE_SEITE } = {},
): Promise<SvgUmwandlung> {
  const { wasm, schriften } = await werkzeugLaden();
  return new Promise((fertig) => {
    const arbeiter = new Worker(new URL("./svg-png-arbeiter.js", import.meta.url), {
      workerData: { svg, breite, laengsteSeite, wasm, schriften },
    });
    let erledigt = false;
    const ende = (ergebnis: SvgUmwandlung) => {
      if (erledigt) return;
      erledigt = true;
      clearTimeout(uhr);
      void arbeiter.terminate();
      fertig(ergebnis);
    };
    const uhr = setTimeout(() => {
      ende({ ok: false });
    }, zeitLimitMs);
    arbeiter.once("message", (antwort: { ok: true; png: Uint8Array } | { ok: false }) => {
      ende(antwort.ok ? { ok: true, png: new Uint8Array(antwort.png) } : { ok: false });
    });
    arbeiter.once("error", () => {
      ende({ ok: false });
    });
    arbeiter.once("exit", () => {
      ende({ ok: false });
    });
  });
}
