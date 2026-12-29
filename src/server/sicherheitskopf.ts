import type { MiddlewareHandler } from "hono";

// Ticket 518: Köpfe, die der Browser bei jeder Antwort durchsetzt. Der Server, der Server hinter dem Handy-Tunnel und
// der Entwicklungsserver von Vite (vite.config.ts) nutzen dieselben, denn `npm run dev` ist der Weg aus docs/development.md.

/**
 * Content Security Policy: was eine Seite von turned laden und ausführen darf. Skripte kommen nur vom eigenen Server.
 * Gerät fremdes HTML in die Seite, etwa aus einem PDF oder einer Antwort des Modells, führt der Browser darin nichts aus.
 * `skriptquelle` erlaubt dem Entwicklungsserver zusätzlich sein eigenes Skript in der Seite.
 */
function richtlinie(skriptquelle = ""): string {
  return [
    "default-src 'self'",
    // WebAssembly brauchen die Decoder von PDF.js. Es erlaubt kein JavaScript aus Text.
    `script-src 'self' 'wasm-unsafe-eval'${skriptquelle}`,
    // React, BlockNote, Excalidraw und die Diagramme setzen Stile direkt am Element.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

/** Die Köpfe jeder Antwort. `nonce` nur für den Entwicklungsserver, dessen Skript in der Seite diesen Wert trägt. */
export function sicherheitskoepfe(nonce?: string): Record<string, string> {
  return {
    "content-security-policy": richtlinie(nonce === undefined ? "" : ` 'nonce-${nonce}'`),
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
  };
}

/** Setzt die Köpfe auf jede Antwort, auch auf Fehler. Hat ein Weg einen davon schon selbst gesetzt, gilt seiner. */
export const mitSicherheitskopf: MiddlewareHandler = async (c, next) => {
  await next();
  for (const [name, wert] of Object.entries(sicherheitskoepfe())) {
    if (!c.res.headers.has(name)) c.header(name, wert);
  }
};
