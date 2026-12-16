import { defineConfig } from "vitest/config";
import { arbeiterJeLauf } from "./scripts/prueflauf";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    // Feste Obergrenze statt der Vorgabe von Vitest, änderbar mit TURNED_ARBEITER. Begründung in scripts/prueflauf.ts (Ticket 128).
    maxWorkers: arbeiterJeLauf(),
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
