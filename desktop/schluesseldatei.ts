// Ticket 659: der geheime Schlüssel des Gründers für Updates, als Datei ausserhalb jedes Repositorys, mit einem Passwort
// verschlüsselt. Das Passwort wird mit scrypt zum Schlüssel für AES-256-GCM. Die eingebaute Verschlüsselung von Node für
// Schlüsseldateien (PKCS#8) rechnet dafür nur 2048 Runden PBKDF2, das liesse sich schneller durchprobieren.
import { createCipheriv, createDecipheriv, createPrivateKey, generateKeyPairSync, randomBytes, scrypt, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, isAbsolute } from "node:path";

export type Rolle = "haupt" | "reserve";

const ART = "turned-schluessel-1";
/** Braucht 128 MB Arbeitsspeicher je Versuch. */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 ** 2 };
const WURZEL = realpathSync(dirname(import.meta.dirname));

const ausPasswort = (passwort: string, salz: Buffer) =>
  new Promise<Buffer>((fertig, fehler) => {
    scrypt(passwort.normalize("NFC"), salz, 32, SCRYPT, (e, schluessel) => { if (e) fehler(e); else fertig(schluessel); });
  });

/** Wirft, wenn der Ordner fehlt oder in diesem oder einem anderen Repository liegt. Verknüpfungen löst es vorher auf. */
export function ordnerPruefen(ordner: string): string {
  if (!existsSync(ordner) || !statSync(ordner).isDirectory()) throw new Error(`Den Ordner ${ordner} gibt es nicht.`);
  const echt = realpathSync(ordner);
  const weg = relative(WURZEL, echt);
  let imRepository = !weg.startsWith("..") && !isAbsolute(weg);
  for (let o = echt; !imRepository; o = dirname(o)) {
    imRepository = existsSync(join(o, ".git"));
    if (dirname(o) === o) break;
  }
  if (imRepository) throw new Error(`${echt} liegt in einem Repository. Der geheime Schlüssel gehört an einen Ort ausserhalb, etwa auf einen USB-Stick.`);
  return echt;
}

/** Erzeugt ein Schlüsselpaar und legt den geheimen Teil verschlüsselt ab. Eine vorhandene Datei bleibt unberührt. */
export async function schluesselErzeugen(rolle: Rolle, ordner: string, passwort: string): Promise<{ pfad: string; oeffentlich: string }> {
  const pfad = join(ordnerPruefen(ordner), `turned-schluessel-${rolle}.json`);
  if (existsSync(pfad)) throw new Error(`${pfad} gibt es schon. Turned überschreibt keinen Schlüssel.`);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const [salz, iv] = [randomBytes(16), randomBytes(12)];
  const chiffre = createCipheriv("aes-256-gcm", await ausPasswort(passwort, salz), iv);
  const geheim = Buffer.concat([chiffre.update(privateKey.export({ format: "der", type: "pkcs8" })), chiffre.final()]);
  const oeffentlich = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const inhalt = { art: ART, rolle, oeffentlich, salz: salz.toString("base64"), iv: iv.toString("base64"), marke: chiffre.getAuthTag().toString("base64"), geheim: geheim.toString("base64") };
  writeFileSync(pfad, `${JSON.stringify(inhalt, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return { pfad, oeffentlich };
}

export async function schluesselOeffnen(pfad: string, passwort: string): Promise<KeyObject> {
  const inhalt = JSON.parse(readFileSync(pfad, "utf8")) as Record<string, string>;
  if (inhalt.art !== ART) throw new Error(`${pfad} ist keine Schlüsseldatei von Turned.`);
  const feld = (name: string) => Buffer.from(inhalt[name] ?? "", "base64");
  const schluessel = await ausPasswort(passwort, feld("salz"));
  try {
    const chiffre = createDecipheriv("aes-256-gcm", schluessel, feld("iv"), { authTagLength: 16 });
    chiffre.setAuthTag(feld("marke"));
    return createPrivateKey({ key: Buffer.concat([chiffre.update(feld("geheim")), chiffre.final()]), format: "der", type: "pkcs8" });
  } catch {
    throw new Error("Das Passwort ist falsch oder die Schlüsseldatei beschädigt.");
  }
}
