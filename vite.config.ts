import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Liefert Hilfsdateien eines Pakets unter `/<praefix>/` von turned selbst aus, im Entwicklungsserver direkt aus
 * node_modules, im Bau als Kopie in dist/web/<praefix>/. So geht keine Anfrage an einen fremden Server, und die Dateien
 * passen immer zur installierten Version des Pakets.
 */
function hilfsdateien(praefix: string, quelle: string, ordner: string[]): Plugin {
  const wurzel = resolve(quelle);
  return {
    name: `hilfsdateien-${praefix}`,
    configureServer(server) {
      server.middlewares.use(`/${praefix}`, (anfrage, antwort, weiter) => {
        const pfad = normalize(join(wurzel, decodeURIComponent((anfrage.url ?? "").split("?")[0] ?? "")));
        const erlaubt = ordner.some((o) => pfad.startsWith(join(wurzel, o, "/")));
        if (!erlaubt || !existsSync(pfad) || !statSync(pfad).isFile()) {
          weiter();
          return;
        }
        if (extname(pfad) === ".wasm") antwort.setHeader("content-type", "application/wasm");
        createReadStream(pfad).pipe(antwort);
      });
    },
    writeBundle(optionen) {
      const ziel = optionen.dir;
      if (!ziel) return;
      for (const o of ordner) cpSync(join(wurzel, o), join(ziel, praefix, o), { recursive: true });
    },
  };
}

export default defineConfig({
  root: "src/web",
  plugins: [
    react(),
    // PDF.js: Schriften, Zeichentabellen, Decoder, Farbprofile, die Lector sonst von jsDelivr lädt.
    hilfsdateien("pdfjs", "node_modules/pdfjs-dist", ["cmaps", "standard_fonts", "wasm", "iccs"]),
    // Excalidraw (Ticket 24): die Schriften der Zeichenfläche, die es sonst von esm.sh lädt.
    hilfsdateien("excalidraw", "node_modules/@excalidraw/excalidraw/dist/prod", ["fonts"]),
  ],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    // "/api/" mit Schrägstrich: "/api" allein erfasst auch die Datei /api.ts der Oberfläche,
    // der Server liefert dann HTML statt Skript und die Seite bleibt weiss.
    proxy: { "/api/": "http://127.0.0.1:3000" },
  },
});
