import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import paket from "./package.json" with { type: "json" };
import { sicherheitskoepfe } from "./src/server/sicherheitskopf";
import { MERKMAL_KOPF } from "./src/server/zugang";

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

/** Ticket 316: die Fassung der App für Meldungen zu Fehlern, der kurze Commit des Baus. Ohne git "unbekannt". */
function appFassung(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unbekannt";
  }
}

/**
 * Ticket 513: die kleine Seite für das Handy unter `/foto`. Sie entsteht nach der App in einem eigenen Bau und in einem
 * eigenen Ordner. Als zweiter Einstieg der App teilte Vite das CSS auf, und `stil.css` käme vor dem CSS der Bibliotheken.
 */
function handyseite(): Plugin {
  return {
    name: "handyseite",
    configureServer(server) {
      server.middlewares.use((anfrage, _antwort, weiter) => {
        if (anfrage.url === "/foto") anfrage.url = "/handy.html";
        weiter();
      });
    },
    async closeBundle() {
      await build({
        configFile: false,
        root: "src/web",
        logLevel: "error",
        plugins: [react()],
        build: { outDir: "../../dist/web", emptyOutDir: false, copyPublicDir: false, assetsDir: "handy", rolldownOptions: { input: "src/web/handy.html" } },
      });
    },
  };
}

/**
 * Ticket 518: Der Entwicklungsserver schreibt ein eigenes Skript in die Seite. Es trägt diesen Zufallswert, neu bei jedem
 * Start, und nur Skripte mit ihm laufen. Der Bau braucht keinen, er hat kein Skript in der Seite.
 */
const nonce = randomBytes(16).toString("base64");

export default defineConfig(({ command }) => ({
  root: "src/web",
  ...(command === "serve" ? { html: { cspNonce: nonce } } : {}),
  define: {
    "import.meta.env.VITE_APP_FASSUNG": JSON.stringify(appFassung()),
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(paket.version),
  },
  plugins: [
    react(),
    handyseite(),
    // PDF.js: Schriften, Zeichentabellen, Decoder, Farbprofile, die Lector sonst von jsDelivr lädt.
    hilfsdateien("pdfjs", "node_modules/pdfjs-dist", ["cmaps", "standard_fonts", "wasm", "iccs"]),
    // Excalidraw (Ticket 24): die Schriften der Zeichenfläche, die es sonst von esm.sh lädt.
    hilfsdateien("excalidraw", "node_modules/@excalidraw/excalidraw/dist/prod", ["fonts"]),
  ],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    headers: sicherheitskoepfe(nonce),
    // "/api/" mit Schrägstrich: "/api" allein erfasst auch die Datei /api.ts der Oberfläche,
    // der Server liefert dann HTML statt Skript und die Seite bleibt weiss.
    // Ticket 696: das Merkmal der App, `npm run dev` erzeugt es für Server und Oberfläche.
    proxy: { "/api/": { target: "http://127.0.0.1:3000", headers: { [MERKMAL_KOPF]: process.env.APP_MERKMAL ?? "" } } },
  },
}));
