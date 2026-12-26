import { defineConfig, devices } from "@playwright/test";
import { browserJeLauf } from "./scripts/prueflauf";

/**
 * Tests im Browser, Aufruf `npm run browser`. Läuft nur in der Image-Variante mit Browser, darum nicht in `npm run pruefen`.
 * `browser/global-setup.ts` startet pro Lauf eine eigene Datenbank und den Webserver mit der gebauten Oberfläche.
 * Ausgabe kurz: ein Punkt je Test, Fehlermeldungen nur bei Fehlern. Bildschirmfotos und Traces nur bei Fehlern,
 * abgelegt in `browser/ergebnisse/` (gitignored).
 */
export default defineConfig({
  testDir: "browser",
  testMatch: "*.spec.ts",
  outputDir: "browser/ergebnisse",
  globalSetup: "./browser/global-setup.ts",
  fullyParallel: true,
  // Feste Obergrenze statt der Vorgabe von Playwright, änderbar mit TURNED_ARBEITER. Begründung in scripts/prueflauf.ts (Ticket 128).
  workers: browserJeLauf(),
  forbidOnly: true,
  // Kein Wiederholen bei Fehlern: Ein wackelnder Test ist ein kaputter Test (01-architektur.md).
  retries: 0,
  reporter: "dot",
  use: {
    ...devices["Desktop Chrome"],
    locale: "de-CH",
    // Ticket 235: Mit "weniger Bewegung" wartet keine Seite auf Turnys Tanz beim Laden. browser/laden.spec.ts prüft beides.
    contextOptions: { reducedMotion: "reduce" },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
