import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import react from "@vitejs/plugin-react";
import { build, type Plugin } from "vite";

/**
 * Ticket 497: baut Landingpage und Schaufenster nach dist/schaufenster/. Aufruf: npm run schaufenster:bauen.
 * Der Ordner läuft per Doppelklick und auf jedem Webhosting, das Dateien ausliefert. Anleitung: docs/schaufenster.md.
 */

const ZIEL = resolve("dist/schaufenster");
const DATEIEN = resolve(ZIEL, "dateien");
const QUELLE = resolve("src/schaufenster");

/** Was in der App eine feste Adresse auf dem Server hat oder im Schaufenster nicht vorkommt. */
const anpassungen: Plugin = {
  name: "schaufenster",
  enforce: "pre",
  resolveId(id, von) {
    // PDF.js läuft im selben Skript (src/schaufenster/main.ts), die Datei für den Arbeiter bräuchte niemand.
    if (id.endsWith("pdf.worker.min.mjs?url")) return "\0kein-arbeiter";
    // Die Skizze sieht nur Turny, und Turny antwortet hier aus der Aufnahme.
    if (id === "./Zeichenflaeche" && von?.endsWith("Skizzeneditor.tsx")) return resolve(QUELLE, "KeineSkizze.tsx");
    // Ticket 563: Den Erklärfilm gibt es vorerst nur in der App.
    if (id === "./Erklaerfilm") return resolve(QUELLE, "KeinErklaerfilm.tsx");
    // Ticket 580: Auch die Abläufe gibt es nur in der App.
    if (id === "./Ablaeufe") return resolve(QUELLE, "KeineAblaeufe.tsx");
    // Ticket 556: "Zum Nachbearbeiten" braucht einen Server und würde Excalidraw ins Bündel holen.
    if (id === "./zeichnungAlsSkizze") return "\0keine-zeichnung";
    return null;
  },
  load(id) {
    if (id === "\0keine-zeichnung") return 'export const alsSkizze = () => Promise.reject(new Error("Nicht im Schaufenster"));';
    return id === "\0kein-arbeiter" ? 'export default "";' : null;
  },
  transform(code, id) {
    if (!id.startsWith(resolve("src/web"))) return null;
    return code.replaceAll('"/logo.png"', '"logo.png"').replaceAll('"/impressum/', '"impressum/').replaceAll('"/pdfjs/', '"pdfjs/');
  },
};

rmSync(ZIEL, { recursive: true, force: true });
mkdirSync(DATEIEN, { recursive: true });
await build({
  configFile: false,
  logLevel: "warn",
  publicDir: false,
  define: { "import.meta.env.VITE_APP_FASSUNG": JSON.stringify("Schaufenster"), "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [anpassungen, react()],
  build: {
    outDir: DATEIEN,
    emptyOutDir: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    sourcemap: false,
    chunkSizeWarningLimit: Number.MAX_SAFE_INTEGER,
    rolldownOptions: {
      input: resolve(QUELLE, "main.ts"),
      checks: { emptyImportMeta: false },
      output: { format: "iife", codeSplitting: false, entryFileNames: "schaufenster.js", assetFileNames: "schaufenster[extname]" },
    },
  },
});
cpSync("src/web/public", DATEIEN, { recursive: true });
cpSync(resolve(QUELLE, "app.html"), resolve(DATEIEN, "app.html"));
cpSync(resolve(QUELLE, "schaufenster.html"), resolve(ZIEL, "schaufenster.html"));
cpSync(resolve(QUELLE, "landingpage"), ZIEL, { recursive: true });
// Ticket 532: Die deutschen Texte stehen schon im Quelltext, damit Suchmaschinen sie ohne Skript lesen.
interface Landingtexte {
  titel: string;
  beschreibung: string;
}
const fenster = {} as { TEXTE: { de: Landingtexte }; TEXTFASSUNG: (texte: Landingtexte) => string };
runInNewContext(readFileSync(resolve(ZIEL, "texte.js"), "utf8"), { window: fenster });
const einsetzen = (seite: string, leer: string, voll: string) => {
  if (!seite.includes(leer)) throw new Error(`In index.html fehlt ${leer}`);
  return seite.replace(leer, () => voll);
};
let seite = readFileSync(resolve(ZIEL, "index.html"), "utf8");
seite = einsetzen(seite, '<meta name="description" content="">', `<meta name="description" content="${fenster.TEXTE.de.beschreibung}">`);
seite = einsetzen(seite, '<main id="textfassung"></main>', `<main id="textfassung">${fenster.TEXTFASSUNG(fenster.TEXTE.de)}</main>`);
writeFileSync(resolve(ZIEL, "index.html"), seite);
for (const bild of ["session.png", "startseite.png"]) cpSync(resolve("docs", bild), resolve(ZIEL, "bilder", bild));
for (const schrift of ["plus-jakarta-sans-latin-wght-normal.woff2", "jetbrains-mono-latin-wght-normal.woff2"]) {
  cpSync(resolve("src/web/schriften", schrift), resolve(DATEIEN, "schriften", schrift));
}
const mb = (datei: string) => (statSync(resolve(DATEIEN, datei)).size / 1e6).toFixed(1);
console.log(`Fertig: ${ZIEL} (Schaufenster ${mb("schaufenster.js")} MB). Zum Ansehen index.html doppelklicken.`);
