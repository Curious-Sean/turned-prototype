import { existsSync } from "node:fs";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import texteAusWoerterbuch from "./eslint-regeln/texte-aus-woerterbuch.js";

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", ".db/", "drizzle/meta/", "browser/ergebnisse/", "desktop/node_modules/", "desktop/bau/", "desktop/ergebnis/"] },
  // Electron installiert nur, wer die Desktop-App baut (Ticket 585). Ohne seine Typen meldet ESLint dort falsche Fehler.
  { ignores: existsSync(new URL("desktop/node_modules/electron", import.meta.url)) ? [] : ["desktop/fenster/", "desktop/bauen.ts"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    // Turned schickt während einer Session keine eigenen Mitteilungen (03-lernablauf.md, "Session starten", Ticket 61).
    files: ["src/web/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "Notification", message: "Turned schickt keine Mitteilungen des Betriebssystems (Ticket 61)." },
        { name: "PushManager", message: "Turned schickt keine Mitteilungen des Betriebssystems (Ticket 61)." },
      ],
      "no-restricted-properties": [
        "error",
        { property: "showNotification", message: "Turned schickt keine Mitteilungen des Betriebssystems (Ticket 61)." },
        { property: "pushManager", message: "Turned schickt keine Mitteilungen des Betriebssystems (Ticket 61)." },
        { property: "Notification", message: "Turned schickt keine Mitteilungen des Betriebssystems (Ticket 61)." },
      ],
    },
  },
  {
    files: ["src/web/**/*.tsx"],
    plugins: { turned: { rules: { "texte-aus-woerterbuch": texteAusWoerterbuch } } },
    rules: { "turned/texte-aus-woerterbuch": "error" },
  },
  {
    // Playwright liest die Fixtures aus dem ersten Parameter und verlangt dort eine Destrukturierung, auch leer.
    files: ["browser/**/*.ts"],
    rules: { "no-empty-pattern": "off" },
  },
  {
    files: ["**/*.js", "desktop/fenster/*.cjs"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Die Preload-Skripte von Fenstern mit Sandbox laden Electron nur als CommonJS.
    files: ["desktop/fenster/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
