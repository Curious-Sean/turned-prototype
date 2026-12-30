/**
 * Ticket 41: die Open-Source-Software, die turned ausliefert, für das Impressum. Das sind die Pakete unter "dependencies"
 * in package.json, je mit der Lizenz aus der package.json des installierten Pakets, nachgelesen am 14.12.2026.
 * `test/software.test.ts` scheitert, sobald ein Paket dazukommt, wegfällt oder seine Lizenz wechselt.
 */
export const SOFTWARE = [
  { paket: "@ai-sdk/anthropic", lizenz: "Apache-2.0" },
  { paket: "@ai-sdk/google", lizenz: "Apache-2.0" },
  { paket: "@ai-sdk/mistral", lizenz: "Apache-2.0" },
  { paket: "@ai-sdk/openai", lizenz: "Apache-2.0" },
  { paket: "@anaralabs/lector", lizenz: "MIT" },
  { paket: "@blocknote/core", lizenz: "MPL-2.0" },
  { paket: "@blocknote/mantine", lizenz: "MPL-2.0" },
  { paket: "@blocknote/react", lizenz: "MPL-2.0" },
  { paket: "@excalidraw/excalidraw", lizenz: "MIT" },
  { paket: "@handy-computer/models", lizenz: "MIT" },
  { paket: "@hono/node-server", lizenz: "MIT" },
  { paket: "@llamaindex/liteparse", lizenz: "Apache-2.0" },
  { paket: "@mantine/core", lizenz: "MIT" },
  { paket: "@mantine/hooks", lizenz: "MIT" },
  { paket: "@noble/ciphers", lizenz: "MIT" },
  { paket: "@openrouter/ai-sdk-provider", lizenz: "Apache-2.0" },
  { paket: "@resvg/resvg-wasm", lizenz: "MPL-2.0" },
  { paket: "abcjs", lizenz: "MIT" },
  { paket: "ai", lizenz: "Apache-2.0" },
  { paket: "chess.js", lizenz: "BSD-2-Clause" },
  { paket: "drizzle-orm", lizenz: "Apache-2.0" },
  { paket: "hono", lizenz: "MIT" },
  { paket: "jose", lizenz: "MIT" },
  { paket: "katex", lizenz: "MIT" },
  { paket: "node-tikzjax", lizenz: "LPPL-1.3c" },
  { paket: "parse5", lizenz: "MIT" },
  { paket: "pdfjs-dist", lizenz: "Apache-2.0" },
  { paket: "pele", lizenz: "MIT" },
  { paket: "pg", lizenz: "MIT" },
  { paket: "pg-boss", lizenz: "MIT" },
  { paket: "qrcode-generator", lizenz: "MIT" },
  { paket: "react", lizenz: "MIT" },
  { paket: "react-dom", lizenz: "MIT" },
  { paket: "smiles-drawer", lizenz: "MIT" },
  { paket: "transcribe-cpp", lizenz: "MIT" },
  { paket: "ts-fsrs", lizenz: "MIT" },
  { paket: "zod", lizenz: "MIT" },
] as const satisfies readonly { paket: string; lizenz: Lizenz }[];

/**
 * Ticket 602: was turned mitliefert, ohne dass es ein Paket ist. `diagram-design`: die Zeichenregeln in diagramm-anleitung.ts.
 * `cloudflared`: das Programm für "Foto vom Handy" in der Desktop-App (Ticket 694).
 */
export const VORLAGEN = [{ paket: "diagram-design", lizenz: "MIT" }, { paket: "cloudflared", lizenz: "Apache-2.0" }] as const satisfies readonly { paket: string; lizenz: Lizenz }[];

export type Lizenz = "MIT" | "Apache-2.0" | "MPL-2.0" | "LPPL-1.3c" | "BSD-2-Clause";

/** Reihenfolge der Lizenzen im Impressum, wie im Mockup zuerst MIT, dann Apache. */
export const LIZENZEN = ["MIT", "Apache-2.0", "MPL-2.0", "LPPL-1.3c", "BSD-2-Clause"] as const satisfies readonly Lizenz[];
