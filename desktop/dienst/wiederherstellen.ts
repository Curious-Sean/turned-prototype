// Ticket 660: Stellt eine Sicherung wieder her, in zwei Schritten: Zuerst liegt alles geprüft daneben, dann tauscht Turned.
import { existsSync } from "node:fs";
import { lstat, mkdir, open, readFile, rm, rmdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { parseEnv } from "node:util";
import pg from "pg";
import { datenbankStarten, datenbankSteht, datenbankStoppen, datenbankVorhanden, type Ort } from "./datenbank";
import { abbruchPruefen, alsSicherungsfehler, alsZeitstempel, auslesen, INHALT, kopfLesen, passtNicht, platzMessen, RESERVE, Sicherungsfehler, umbenennen, type Lauf } from "./sicherung";

/** Gehört zu den bisherigen Daten: Die Kopien vor Migrationen lassen sich nur mit der bisherigen turned.env öffnen. */
const BEISEITE = [...INHALT, "sicherungen"] as const;
const BEREIT = "wiederherstellung.neu";
const JOURNAL = "wiederherstellung.json";

const bereitOrt = (ort: Ort): Ort => ({ daten: join(ort.daten, BEREIT), programme: ort.programme });

async function bereitEntfernen(ort: Ort): Promise<void> {
  const bereit = bereitOrt(ort);
  if (!existsSync(bereit.daten)) return;
  datenbankStoppen(bereit);
  await rm(bereit.daten, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function freierPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((fertig, scheitern) => {
    server.once("error", scheitern);
    server.listen(0, "127.0.0.1", fertig);
  });
  const adresse = server.address();
  await new Promise((fertig) => server.close(fertig));
  if (typeof adresse !== "object" || !adresse) throw new Error("Kein freier Port auf diesem Rechner");
  return adresse.port;
}

/** Startet die ausgepackte Datenbank einmal und meldet sich mit dem ausgepackten Passwort an. */
async function probestart(bereit: Ort): Promise<void> {
  const passwort = parseEnv(await readFile(join(bereit.daten, "turned.env"), "utf8")).DATENBANK_PASSWORT;
  if (!passwort || !datenbankVorhanden(bereit)) throw new Sicherungsfehler("beschaedigt", "Geheimnisse oder Datenbank fehlen");
  await mkdir(join(bereit.daten, "protokoll"));
  try {
    const port = await freierPort();
    await datenbankStarten(bereit, port);
    const db = new pg.Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres", password: passwort, connectionTimeoutMillis: 30_000 });
    await db.connect();
    await db.end();
  } catch (fehler) {
    throw new Sicherungsfehler("datenbank", fehler instanceof Error ? fehler.message : String(fehler), fehler);
  } finally {
    datenbankStoppen(bereit);
  }
  if (!datenbankSteht(bereit)) throw new Sicherungsfehler("datenbank", "Die Datenbank stoppt nicht");
}

/**
 * Erster Schritt: entschlüsselt alles in einen Ordner daneben, prüft es und startet die Datenbank dort zur Probe. Die
 * bisherigen Daten bleiben, wie sie sind, Turned darf dabei weiterlaufen.
 */
export async function bereitlegen(ort: Ort, auftrag: { quelle: string; passwort: string; migration: number }, lauf: Lauf = {}): Promise<void> {
  const angaben = await kopfLesen(auftrag.quelle);
  const grund = passtNicht(angaben, auftrag.migration);
  if (grund) throw new Sicherungsfehler(grund);
  await bereitEntfernen(ort);
  const { size } = await lstat(auftrag.quelle);
  if ((await (lauf.freierPlatz ?? platzMessen)(ort.daten)) < size + RESERVE) throw new Sicherungsfehler("platz");
  const bereit = bereitOrt(ort);
  try {
    await mkdir(bereit.daten, { mode: 0o700 });
    await auslesen(auftrag.quelle, auftrag.passwort, bereit.daten, lauf);
    await probestart(bereit);
    abbruchPruefen(lauf);
  } catch (fehler) {
    await bereitEntfernen(ort).catch(console.error);
    throw alsSicherungsfehler(fehler);
  }
}

interface Journal {
  /** Ordner für die bisherigen Daten. */
  alt: string;
  /** Was es vor dem Tauschen gab. */
  vorhanden: string[];
}

async function journalSchreiben(daten: string, journal: Journal): Promise<void> {
  const datei = await open(join(daten, `${JOURNAL}.neu`), "w", 0o600);
  try {
    await datei.writeFile(JSON.stringify(journal));
    await datei.sync();
  } finally {
    await datei.close();
  }
  await umbenennen(join(daten, `${JOURNAL}.neu`), join(daten, JOURNAL));
}

/**
 * Zweiter Schritt: verschiebt die bisherigen Daten in einen Ordner mit Datum und die bereitgelegten an ihren Platz. Die
 * Datenbank muss stehen. Scheitert etwas, gelten wieder die bisherigen Daten. Das Journal hält den Weg zurück auch für
 * den Fall fest, dass der Computer mittendrin ausgeht. Gibt den Ordner mit den bisherigen Daten zurück.
 */
export async function tauschen(ort: Ort, jetzt = new Date()): Promise<string> {
  if (datenbankVorhanden(ort) && !datenbankSteht(ort)) throw new Error("Die Datenbank läuft noch");
  const { daten } = ort;
  const alt = `vor-wiederherstellung-${alsZeitstempel(jetzt)}`;
  await mkdir(join(daten, alt), { mode: 0o700 });
  await journalSchreiben(daten, { alt, vorhanden: BEISEITE.filter((name) => existsSync(join(daten, name))) });
  try {
    for (const name of BEISEITE) if (existsSync(join(daten, name))) await umbenennen(join(daten, name), join(daten, alt, name));
    for (const name of INHALT) await umbenennen(join(daten, BEREIT, name), join(daten, name));
  } catch (fehler) {
    await rueckgaengig(daten);
    throw fehler;
  }
  // Ab hier gelten die neuen Daten.
  await rm(join(daten, JOURNAL));
  await bereitEntfernen(ort).catch(console.error);
  return join(daten, alt);
}

/** Holt die bisherigen Daten zurück. Darf mehrmals laufen: Das Journal verschwindet erst, wenn alles wieder daliegt. */
async function rueckgaengig(daten: string): Promise<void> {
  const { alt, vorhanden } = JSON.parse(await readFile(join(daten, JOURNAL), "utf8")) as Journal;
  await mkdir(join(daten, BEREIT), { recursive: true });
  for (const name of BEISEITE) {
    const beiseite = existsSync(join(daten, alt, name));
    const neu = existsSync(join(daten, name)) && (beiseite || !vorhanden.includes(name));
    if (neu) {
      await rm(join(daten, BEREIT, name), { recursive: true, force: true });
      await umbenennen(join(daten, name), join(daten, BEREIT, name));
    }
    if (beiseite) await umbenennen(join(daten, alt, name), join(daten, name));
  }
  await rmdir(join(daten, alt)).catch(console.error);
  await rm(join(daten, JOURNAL));
}

/** Vor jedem Start: macht ein unterbrochenes Tauschen rückgängig und entfernt, was von einem Versuch übrig ist. */
export async function aufraeumen(ort: Ort): Promise<void> {
  if (existsSync(join(ort.daten, JOURNAL))) await rueckgaengig(ort.daten);
  await bereitEntfernen(ort);
}
