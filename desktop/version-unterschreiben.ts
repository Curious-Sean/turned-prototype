// Ticket 659: unterschreibt die Angaben zu den gebauten Installationsdateien. Der Befehl dazu ist unterschreiben.ts.
import { createHash, createPublicKey, type KeyObject } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { angabenDatei, angabenLesen, unsignierteDatei, unterschreiben, type Angaben, type System } from "./fenster/unterschrift.ts";

export const SYSTEME: readonly System[] = ["windows", "mac-arm64", "mac-x64", "linux"];

export async function pruefsummeVon(pfad: string): Promise<string> {
  const hash = createHash("sha512");
  await pipeline(createReadStream(pfad), hash);
  return hash.digest("hex");
}

/** Prüft zuerst alles und schreibt erst dann. `schluessel`: die öffentlichen Schlüssel, die in der App stehen. */
export async function versionUnterschreiben(u: { ergebnis: string; version: string; geheim: KeyObject; schluessel: readonly KeyObject[] }): Promise<Angaben[]> {
  const eigener = createPublicKey(u.geheim);
  if (!u.schluessel.some((k) => k.equals(eigener))) throw new Error("Dieser Schlüssel gehört nicht zu Turned: Sein öffentlicher Teil steht nicht in desktop/fenster/oeffentliche-schluessel.json.");
  const alle: Angaben[] = [];
  for (const system of SYSTEME) {
    const quelle = join(u.ergebnis, unsignierteDatei(system));
    if (!existsSync(quelle)) continue;
    const angaben = angabenLesen(JSON.parse(readFileSync(quelle, "utf8")), system);
    if (angaben.version !== u.version) throw new Error(`${angaben.datei} ist Version ${angaben.version}, Turned steht auf ${u.version}. Bau die Datei neu.`);
    const datei = join(u.ergebnis, angaben.datei);
    if (!existsSync(datei) || statSync(datei).size !== angaben.bytes || (await pruefsummeVon(datei)) !== angaben.sha512) throw new Error(`${angaben.datei} fehlt oder wurde seit dem Bauen verändert. Bau die Datei neu.`);
    alle.push(angaben);
  }
  if (alle.length === 0) throw new Error(`In ${u.ergebnis} liegt keine gebaute Version.`);
  for (const a of alle) writeFileSync(join(u.ergebnis, angabenDatei(a.system)), `${JSON.stringify({ ...a, unterschrift: unterschreiben(a, u.geheim) }, null, 2)}\n`);
  return alle;
}
