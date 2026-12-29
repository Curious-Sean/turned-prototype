// Ticket 660: Die verschlüsselte Sicherung der Desktop-App: Datenbank, Dokumente und Geheimnisse in einer Datei.
//
// Aufbau der Datei: Kennung (16 Byte), Länge der Angaben (4 Byte), Angaben als JSON, danach der Inhalt in Stücken von
// 1 MB, jedes mit AES-256-GCM verschlüsselt. Den Schlüssel leitet scrypt aus dem Passwort und einem zufälligen Salz ab,
// er gilt also nur für diese eine Datei. Darum darf die Nummer des Stücks als Nonce dienen. Die Nonce sagt auch, ob es das
// letzte Stück ist, und jedes Stück ist an die Angaben gebunden: Vertauschen, Abschneiden und Ändern fallen beim Lesen auf.
//
// Der Inhalt ist eine Folge von Einträgen: Länge (4 Byte), Eintrag als JSON, bei Dateien ihre Bytes.
//
// Das Fensterprogramm lädt diese Datei auch, darum braucht sie kein Paket. Das Wiederherstellen steht in wiederherstellen.ts.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, rename, rm, statfs, type FileHandle } from "node:fs/promises";
import { dirname, join } from "node:path";
import { datenbankSteht, datenbankVorhanden, POSTGRES, type Ort } from "./datenbank";
import type { Sicherungsgrund, Sicherungsschritt } from "./nachrichten";

const KENNUNG = Buffer.from("TURNED-SICHERUNG");
const FORMAT = 1;
const STUECK = 1024 * 1024;
const SIEGEL = 16;
/** Rund 130 MB Arbeitsspeicher je Versuch, der Wert, den OWASP für scrypt nennt. Fest je Format, nie aus der Datei gelesen. */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const ANGABEN_MAX = 64 * 1024;
/** Spielraum beim Platz, für das Dateisystem und den Probestart der Datenbank. */
export const RESERVE = 64 * 1024 * 1024;

/** Was eine Sicherung enthält. */
export const INHALT = ["datenbank", "ablage", "turned.env"] as const;

export class Sicherungsfehler extends Error {
  readonly grund: Sicherungsgrund;
  constructor(grund: Sicherungsgrund, einzelheit: string = grund, ursache?: unknown) {
    super(einzelheit, { cause: ursache });
    this.grund = grund;
  }
}

/** Steht unverschlüsselt am Anfang der Datei, damit Turned schon vor dem Passwort sagt, ob sie passt. */
export interface Angaben {
  format: number;
  erstellt: string;
  turned: string;
  postgres: string;
  system: string;
  prozessor: string;
  /** Die jüngste Migration der gesicherten Datenbank. */
  migration: number;
  salz: string;
}

export interface Lauf {
  signal?: AbortSignal;
  /** `anteil` von 0 bis 1. */
  fortschritt?: (schritt: Sicherungsschritt, anteil: number) => void;
  /** Freie Bytes am Ort. */
  freierPlatz?: (ordner: string) => Promise<number>;
}

export const platzMessen = async (ordner: string) => {
  const { bavail, bsize } = await statfs(ordner);
  return bavail * bsize;
};
const code = (fehler: unknown) => (fehler as NodeJS.ErrnoException | null)?.code ?? "";

/** Benennt den Grund, falls der Datenträger voll ist. EFBIG meldet einer, der keine so grosse Datei fasst. */
export function alsSicherungsfehler(fehler: unknown): unknown {
  return ["ENOSPC", "EDQUOT", "EFBIG"].includes(code(fehler)) ? new Sicherungsfehler("platz", code(fehler), fehler) : fehler;
}
export function abbruchPruefen(lauf: Lauf): void {
  if (lauf.signal?.aborted) throw new Sicherungsfehler("abgebrochen");
}

/** "2026-12-29-143005" nach der Uhr dieses Computers. */
export function alsZeitstempel(z: Date): string {
  const zwei = (...werte: number[]) => werte.map((n) => String(n).padStart(2, "0"));
  return `${zwei(z.getFullYear(), z.getMonth() + 1, z.getDate()).join("-")}-${zwei(z.getHours(), z.getMinutes(), z.getSeconds()).join("")}`;
}

// ---------------------------------------------------------------- Verschlüsseln

function schluesselAusPasswort(passwort: string, salz: Buffer): Promise<Buffer> {
  // Dasselbe "ü" kann je nach Tastatur aus einem oder aus zwei Zeichen bestehen.
  return new Promise((fertig, scheitern) => {
    scrypt(passwort.normalize("NFC"), salz, 32, SCRYPT, (fehler, schluessel) => { if (fehler) scheitern(fehler); else fertig(schluessel); });
  });
}

function nonce(nummer: number, letztes: boolean): Buffer {
  const n = Buffer.alloc(12);
  n.writeBigUInt64BE(BigInt(nummer), 0);
  n[11] = letztes ? 1 : 0;
  return n;
}

/** Fasst zu Stücken von genau `STUECK` zusammen. Das letzte ist höchstens so lang und als letztes gekennzeichnet. */
async function* inStuecken(quelle: AsyncIterable<Buffer>): AsyncGenerator<{ stueck: Buffer; letztes: boolean }> {
  let teile: Buffer[] = [];
  let laenge = 0;
  for await (let rest of quelle) {
    while (laenge + rest.length > STUECK) {
      const passt = STUECK - laenge;
      yield { stueck: Buffer.concat([...teile, rest.subarray(0, passt)]), letztes: false };
      rest = rest.subarray(passt);
      teile = [];
      laenge = 0;
    }
    teile.push(rest);
    laenge += rest.length;
  }
  yield { stueck: Buffer.concat(teile), letztes: true };
}

function kopfBauen(angaben: Angaben): Buffer {
  const text = Buffer.from(JSON.stringify(angaben));
  const laenge = Buffer.alloc(4);
  laenge.writeUInt32BE(text.length);
  return Buffer.concat([KENNUNG, laenge, text]);
}
const bindung = (kopf: Buffer) => createHash("sha256").update(kopf).digest();

// ---------------------------------------------------------------- Lesen

async function genauLesen(datei: FileHandle, bytes: number): Promise<Buffer> {
  const puffer = Buffer.allocUnsafe(bytes);
  let da = 0;
  while (da < bytes) {
    const { bytesRead } = await datei.read(puffer, da, bytes - da, null);
    if (bytesRead === 0) throw new Sicherungsfehler("beschaedigt", "Die Datei ist zu kurz");
    da += bytesRead;
  }
  return puffer;
}

async function kopfAus(datei: FileHandle): Promise<{ angaben: Angaben; kopf: Buffer }> {
  const keine = () => new Sicherungsfehler("keineSicherung");
  if ((await datei.stat()).size < KENNUNG.length + 4) throw keine();
  const anfang = await genauLesen(datei, KENNUNG.length + 4);
  const laenge = anfang.readUInt32BE(KENNUNG.length);
  if (!anfang.subarray(0, KENNUNG.length).equals(KENNUNG) || laenge > ANGABEN_MAX) throw keine();
  const text = await genauLesen(datei, laenge);
  let wert: Partial<Record<keyof Angaben, unknown>> | null;
  try {
    wert = JSON.parse(text.toString("utf8")) as typeof wert;
  } catch {
    throw new Sicherungsfehler("beschaedigt", "Die Angaben sind unlesbar");
  }
  if (typeof wert?.format === "number" && wert.format > FORMAT) throw new Sicherungsfehler("neuereFassung", `Format ${wert.format}`);
  const texte = [wert?.erstellt, wert?.turned, wert?.postgres, wert?.system, wert?.prozessor, wert?.salz];
  if (wert?.format !== FORMAT || typeof wert.migration !== "number" || texte.some((t) => typeof t !== "string")) throw new Sicherungsfehler("beschaedigt", "Die Angaben sind unvollständig");
  return { angaben: wert as Angaben, kopf: Buffer.concat([anfang, text]) };
}

/** Die Angaben einer Sicherung, ohne Passwort und darum noch ungeprüft. */
export async function kopfLesen(quelle: string): Promise<Angaben> {
  const datei = await open(quelle, "r");
  try {
    return (await kopfAus(datei)).angaben;
  } finally {
    await datei.close();
  }
}

/** Warum sich die Sicherung hier nicht wiederherstellen lässt. `migration`: die jüngste, die dieses Turned kennt. */
export function passtNicht(angaben: Angaben, migration: number): Sicherungsgrund | null {
  if (angaben.system !== process.platform || angaben.prozessor !== process.arch) return "anderesSystem";
  if (Number(angaben.postgres) > Number(POSTGRES) || angaben.migration > migration) return "neuereFassung";
  return angaben.postgres === POSTGRES ? null : "aelteresPostgres";
}

type Eintrag = { art: "ordner"; pfad: string } | { art: "datei"; pfad: string; bytes: number } | { art: "ende"; eintraege: number };

/** Nur Pfade in den drei gesicherten Teilen, ohne Umweg nach aussen und ohne Zeichen, die Windows anders deutet. */
export function pfadErlaubt(pfad: string): boolean {
  const [erster, ...rest] = pfad.split("/");
  // eslint-disable-next-line no-control-regex
  if (/[\\:\u0000-\u001f]/.test(pfad) || rest.some((teil) => teil === "" || /^\.+$/.test(teil))) return false;
  return erster === "turned.env" ? rest.length === 0 : erster === "datenbank" || erster === "ablage";
}

/** Reicht entschlüsselte Bytes weiter, in genau verlangter Menge. */
class Leser {
  private rest: Buffer = Buffer.alloc(0);
  constructor(private readonly quelle: AsyncIterator<Buffer>) {}
  /** Bis zu `bytes`, mindestens eines. null am Ende. */
  async hoechstens(bytes: number): Promise<Buffer | null> {
    while (this.rest.length === 0) {
      const stueck = await this.quelle.next();
      if (stueck.done === true) return null;
      this.rest = stueck.value;
    }
    const teil = this.rest.subarray(0, bytes);
    this.rest = this.rest.subarray(teil.length);
    return teil;
  }
  async *genau(bytes: number): AsyncGenerator<Buffer> {
    for (let offen = bytes; offen > 0; ) {
      const teil = await this.hoechstens(offen);
      if (!teil) throw new Sicherungsfehler("beschaedigt", "Der Inhalt endet zu früh");
      offen -= teil.length;
      yield teil;
    }
  }
  async block(bytes: number): Promise<Buffer> {
    const teile: Buffer[] = [];
    for await (const teil of this.genau(bytes)) teile.push(teil);
    return Buffer.concat(teile);
  }
}

/**
 * Entschlüsselt und prüft die ganze Sicherung. Mit `ziel` legt die Funktion den Inhalt dort ab, in einem leeren Ordner,
 * ohne liest sie nur. Gibt zurück, was sie las.
 */
export async function auslesen(quelle: string, passwort: string, ziel: string | null, lauf: Lauf): Promise<{ eintraege: number; bytes: number }> {
  const datei = await open(quelle, "r");
  try {
    const { angaben, kopf } = await kopfAus(datei);
    const ende = (await datei.stat()).size;
    const schluessel = await schluesselAusPasswort(passwort, Buffer.from(angaben.salz, "base64"));
    const gebunden = bindung(kopf);

    async function* entschluesselt(): AsyncGenerator<Buffer> {
      for (let stelle = kopf.length, nummer = 0, letztes = false; !letztes; nummer++) {
        abbruchPruefen(lauf);
        lauf.fortschritt?.("pruefen", stelle / ende);
        const laenge = Math.min(STUECK + SIEGEL, ende - stelle);
        if (laenge < SIEGEL) throw new Sicherungsfehler("beschaedigt", "Die Datei ist zu kurz");
        letztes = stelle + laenge === ende;
        const roh = await genauLesen(datei, laenge);
        const dechiffre = createDecipheriv("aes-256-gcm", schluessel, nonce(nummer, letztes), { authTagLength: SIEGEL });
        dechiffre.setAAD(gebunden);
        dechiffre.setAuthTag(roh.subarray(-SIEGEL));
        let klar: Buffer;
        try {
          klar = Buffer.concat([dechiffre.update(roh.subarray(0, -SIEGEL)), dechiffre.final()]);
        } catch (fehler) {
          throw new Sicherungsfehler(nummer === 0 ? "passwort" : "beschaedigt", `Stück ${nummer}`, fehler);
        }
        stelle += laenge;
        yield klar;
      }
    }

    const leser = new Leser(entschluesselt());
    const gelesen = { eintraege: 0, bytes: 0 };
    for (;;) {
      const laenge = (await leser.block(4)).readUInt32BE();
      if (laenge > ANGABEN_MAX) throw new Sicherungsfehler("beschaedigt", "Ein Eintrag ist zu lang");
      const eintrag = JSON.parse((await leser.block(laenge)).toString("utf8")) as Eintrag;
      if (eintrag.art === "ende") {
        if (eintrag.eintraege !== gelesen.eintraege || (await leser.hoechstens(1))) throw new Sicherungsfehler("beschaedigt", "Die Zahl der Einträge stimmt nicht");
        return gelesen;
      }
      if (!pfadErlaubt(eintrag.pfad)) throw new Sicherungsfehler("beschaedigt", "Ein Pfad ist nicht erlaubt");
      gelesen.eintraege++;
      const pfad = ziel === null ? null : join(ziel, eintrag.pfad);
      if (eintrag.art === "ordner") {
        // Postgres startet nur, wenn niemand sonst seinen Ordner lesen darf.
        if (pfad) await mkdir(pfad, { mode: 0o700 });
        continue;
      }
      gelesen.bytes += eintrag.bytes;
      // "wx": Was schon da ist, überschreibt Turned nie.
      const neu = pfad ? await open(pfad, "wx", 0o600) : null;
      try {
        for await (const teil of leser.genau(eintrag.bytes)) await neu?.writeFile(teil);
        await neu?.sync();
      } finally {
        await neu?.close();
      }
    }
  } finally {
    await datei.close();
  }
}

// ---------------------------------------------------------------- Sichern

/** Alles, was in die Sicherung kommt, Ordner vor ihrem Inhalt. Wirft bei Verknüpfungen, statt sie still auszulassen. */
async function sammeln(daten: string): Promise<Exclude<Eintrag, { art: "ende" }>[]> {
  const gefunden: Exclude<Eintrag, { art: "ende" }>[] = [];
  const besuchen = async (pfad: string): Promise<void> => {
    const stand = await lstat(join(daten, pfad));
    if (!pfadErlaubt(pfad) || !(stand.isDirectory() || stand.isFile())) throw new Error(`Lässt sich nicht sichern: ${pfad}`);
    if (stand.isFile()) {
      gefunden.push({ art: "datei", pfad, bytes: stand.size });
      return;
    }
    gefunden.push({ art: "ordner", pfad });
    for (const name of await readdir(join(daten, pfad))) {
      // Bleibt nach einem Absturz liegen und hielte Postgres am neuen Ort vom Starten ab.
      if (pfad === "datenbank" && name === "postmaster.pid") continue;
      await besuchen(`${pfad}/${name}`);
    }
  };
  for (const teil of INHALT) await besuchen(teil);
  return gefunden;
}

/**
 * Schreibt die Sicherung nach `ziel` und liest sie danach ganz zurück. Erst dann bekommt sie ihren Namen, vorher endet er
 * auf ".unfertig". Die Datenbank muss stehen.
 */
export async function sichern(ort: Ort, auftrag: { ziel: string; passwort: string; turned: string }, lauf: Lauf = {}): Promise<{ erstellt: string }> {
  const { ziel, passwort, turned } = auftrag;
  if (!datenbankVorhanden(ort) || !datenbankSteht(ort)) throw new Error("Die Datenbank fehlt oder läuft noch");
  if (existsSync(ziel)) throw new Error("Eine Datei mit diesem Namen gibt es schon");
  const eintraege = await sammeln(ort.daten);
  const bytes = eintraege.reduce((summe, e) => summe + (e.art === "datei" ? e.bytes : 0), 0);
  const noetig = bytes * 1.001 + eintraege.length * 512 + RESERVE;
  if ((await (lauf.freierPlatz ?? platzMessen)(dirname(ziel)).catch((fehler: unknown) => { throw new Sicherungsfehler("ordner", code(fehler), fehler); })) < noetig) throw new Sicherungsfehler("platz");

  const salz = randomBytes(32);
  const stand = await readFile(join(ort.daten, "datenbank", "turned-stand.json"), "utf8");
  const angaben: Angaben = {
    format: FORMAT,
    erstellt: new Date().toISOString(),
    turned,
    postgres: (await readFile(join(ort.daten, "datenbank", "PG_VERSION"), "utf8")).trim(),
    system: process.platform,
    prozessor: process.arch,
    migration: (JSON.parse(stand) as { migration: number }).migration,
    salz: salz.toString("base64"),
  };
  const kopf = kopfBauen(angaben);
  const gebunden = bindung(kopf);
  const schluessel = await schluesselAusPasswort(passwort, salz);

  const alsEintrag = (eintrag: Eintrag) => {
    const text = Buffer.from(JSON.stringify(eintrag));
    const laenge = Buffer.alloc(4);
    laenge.writeUInt32BE(text.length);
    return Buffer.concat([laenge, text]);
  };
  let kopiert = 0;
  async function* klartext(): AsyncGenerator<Buffer> {
    for (const eintrag of eintraege) {
      yield alsEintrag(eintrag);
      if (eintrag.art === "ordner") continue;
      let gelesen = 0;
      for await (const teil of createReadStream(join(ort.daten, eintrag.pfad), { highWaterMark: STUECK }) as AsyncIterable<Buffer>) {
        gelesen += teil.length;
        kopiert += teil.length;
        yield teil;
      }
      if (gelesen !== eintrag.bytes) throw new Error(`Änderte sich beim Sichern: ${eintrag.pfad}`);
    }
    yield alsEintrag({ art: "ende", eintraege: eintraege.length });
  }

  const unfertig = `${ziel}.unfertig`;
  const datei = await open(unfertig, "wx", 0o600).catch((fehler: unknown) => { throw new Sicherungsfehler("ordner", code(fehler), fehler); });
  try {
    try {
      await datei.writeFile(kopf);
      let nummer = 0;
      for await (const { stueck, letztes } of inStuecken(klartext())) {
        abbruchPruefen(lauf);
        lauf.fortschritt?.("kopieren", bytes === 0 ? 1 : kopiert / bytes);
        const chiffre = createCipheriv("aes-256-gcm", schluessel, nonce(nummer++, letztes), { authTagLength: SIEGEL });
        chiffre.setAAD(gebunden);
        await datei.writeFile(Buffer.concat([chiffre.update(stueck), chiffre.final(), chiffre.getAuthTag()]));
      }
      await datei.sync();
    } finally {
      await datei.close();
    }
    const gelesen = await auslesen(unfertig, passwort, null, lauf);
    if (gelesen.bytes !== bytes || gelesen.eintraege !== eintraege.length) throw new Sicherungsfehler("beschaedigt", "Beim Zurücklesen fehlt etwas");
    abbruchPruefen(lauf);
    if (existsSync(ziel)) throw new Error("Eine Datei mit diesem Namen gibt es schon");
    await umbenennen(unfertig, ziel);
    return { erstellt: angaben.erstellt };
  } catch (fehler) {
    await rm(unfertig, { force: true }).catch(console.error);
    throw alsSicherungsfehler(fehler);
  }
}

/** Virenschutz und Suche von Windows halten neue Dateien kurz fest. Dann klappt das Umbenennen erst etwas später. */
export async function umbenennen(von: string, nach: string): Promise<void> {
  for (let versuch = 0; ; versuch++) {
    try {
      await rename(von, nach);
      return;
    } catch (fehler) {
      if (process.platform !== "win32" || versuch === 20 || !["EPERM", "EACCES", "EBUSY"].includes(code(fehler))) throw fehler;
      await new Promise((weiter) => setTimeout(weiter, 500));
    }
  }
}
