// Ticket 694, ADR 0016: `cloudflared` von Cloudflare liegt der App bei, für "Foto vom Handy". Es baut die Verbindung auf, über
// die das Handy die kleine Seite zum Hochladen erreicht (src/server/eigener-tunnel.ts).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Bei einer neuen Fassung auch lizenzen/cloudflared*.txt nachführen. */
export const CLOUDFLARED = "2026.12.2";

/**
 * Die Dateien aus https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2, gelesen am 30.12.2026. Die Prüfsumme gilt der
 * Datei, wie GitHub sie ausweist. Für den Mac nennt der Text des Releases andere: Sie gelten dem Programm im Archiv.
 */
export const DATEIEN = {
  "windows-x64": { datei: "cloudflared-windows-amd64.exe", sha256: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264" },
  "mac-arm64": { datei: "cloudflared-darwin-arm64.tgz", sha256: "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3" },
  "mac-x64": { datei: "cloudflared-darwin-amd64.tgz", sha256: "f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97" },
  // Nur für den Probelauf der App ohne Windows und Mac.
  "linux-x64": { datei: "cloudflared-linux-amd64", sha256: "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2" },
} as const;

/**
 * Legt `cloudflared` nach `ziel`, geladen oder aus `zwischenlager`. Wirft, wenn die Prüfsumme nicht stimmt, bevor es etwas
 * auspackt oder nach `ziel` legt.
 */
export async function cloudflaredBeilegen(system: keyof typeof DATEIEN, { ziel, zwischenlager, abruf = fetch }: { ziel: string; zwischenlager: string; abruf?: typeof fetch }): Promise<void> {
  const { datei, sha256 } = DATEIEN[system];
  const geladen = join(zwischenlager, `${CLOUDFLARED}-${datei}`);
  if (!existsSync(geladen)) {
    const antwort = await abruf(`https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED}/${datei}`);
    if (!antwort.ok) throw new Error(`${datei} liess sich nicht laden: HTTP ${String(antwort.status)}`);
    mkdirSync(zwischenlager, { recursive: true });
    writeFileSync(geladen, new Uint8Array(await antwort.arrayBuffer()));
  }
  const summe = createHash("sha256").update(readFileSync(geladen)).digest("hex");
  if (summe !== sha256) {
    // Sonst scheiterte jeder weitere Bau an derselben Datei.
    rmSync(geladen);
    throw new Error(`Die Prüfsumme von ${datei} stimmt nicht: ${summe} statt ${sha256}`);
  }
  mkdirSync(ziel, { recursive: true });
  const programm = join(ziel, system === "windows-x64" ? "cloudflared.exe" : "cloudflared");
  if (datei.endsWith(".tgz")) execFileSync("tar", ["-xzf", geladen, "-C", ziel, "cloudflared"]);
  else copyFileSync(geladen, programm);
  chmodSync(programm, 0o755);
  // Mit einer eigenen Datei liest `cloudflared` keine aus dem Ordner der Person. Eine dort hält den Tunnel auf oder lenkt ihn um.
  writeFileSync(join(ziel, "einstellungen.yml"), "# Turned: mit Absicht leer\n");
}
