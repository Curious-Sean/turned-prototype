// Ticket 694: Der Bau legt nur das `cloudflared` bei, dessen Prüfsumme im Code steht.
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { cloudflaredBeilegen } from "../desktop/cloudflared.ts";

test("bei falscher Prüfsumme bricht der Bau ab, legt nichts bei und behält die Datei nicht", async () => {
  const ordner = mkdtempSync(join(tmpdir(), "cloudflared-"));
  const [ziel, zwischenlager] = [join(ordner, "ziel"), join(ordner, "geladen")];

  await expect(cloudflaredBeilegen("mac-arm64", { ziel, zwischenlager, abruf: () => Promise.resolve(new Response("verändert")) })).rejects.toThrow(/Prüfsumme/);

  expect(existsSync(ziel)).toBe(false);
  expect(readdirSync(zwischenlager)).toEqual([]);
});
