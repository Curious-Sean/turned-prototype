// Wandelt ein SVG in ein PNG, in einem eigenen Worker-Thread (Ticket 113). svg-png.ts startet ihn pro Bild und beendet
// ihn nach einer Frist, so hält ein aufwendiges SVG den Server nicht an. Als JavaScript, weil Node den Worker ohne tsx
// lädt, im Server wie in Vitest.
//
// resvg läuft hier als WebAssembly. Es kennt weder Skripte noch Netz, und als WebAssembly kommt es auch nicht an
// Dateien des Servers: Ein <image href="/pfad"> bleibt leer. Schriften bekommt es als Bytes, nicht vom System und nicht
// aus dem Netz.
import { parentPort, workerData } from "node:worker_threads";
import { Resvg, initWasm } from "@resvg/resvg-wasm";

const SCHRIFT = "Liberation Sans";
// Das kompilierte WebAssembly-Modul und die Schriften bringt svg-png.ts mit, einmal geladen für alle Worker.
const { svg, breite, laengsteSeite, wasm, schriften } = workerData;

try {
  await initWasm(wasm);
  const font = {
    fontBuffers: schriften,
    defaultFontFamily: SCHRIFT,
    sansSerifFamily: SCHRIFT,
    serifFamily: SCHRIFT,
    monospaceFamily: SCHRIFT,
    cursiveFamily: SCHRIFT,
    fantasyFamily: SCHRIFT,
  };
  // Erst die eigene Grösse des SVG lesen, dann so rendern, dass die Breite stimmt und keine Seite die Grenze überschreitet.
  const vorlage = new Resvg(svg, { font: { fontBuffers: [] } });
  const seitenverhaeltnis = vorlage.height / vorlage.width;
  vorlage.free();
  if (!(seitenverhaeltnis > 0 && Number.isFinite(seitenverhaeltnis))) throw new Error("SVG ohne Fläche");
  const fitTo =
    breite * seitenverhaeltnis > laengsteSeite ? { mode: "height", value: laengsteSeite } : { mode: "width", value: breite };
  const resvg = new Resvg(svg, { font, fitTo });
  const png = resvg.render().asPng();
  parentPort.postMessage({ ok: true, png }, [png.buffer]);
} catch (fehler) {
  parentPort.postMessage({ ok: false, grund: String(fehler) });
}
