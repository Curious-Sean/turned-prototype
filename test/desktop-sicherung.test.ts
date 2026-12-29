// Ticket 660: Die verschlüsselte Sicherung der Desktop-App. Mit echtem Postgres, weil eine Sicherung erst etwas wert ist,
// wenn die Datenbank daraus wieder startet.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { datenbankAnlegen, datenbankStarten, datenbankStoppen, standMerken, type Ort } from "../desktop/dienst/datenbank";
import { kopfLesen, passtNicht, pfadErlaubt, sichern } from "../desktop/dienst/sicherung";
import { aufraeumen, bereitlegen, tauschen } from "../desktop/dienst/wiederherstellen";
import { sicherungFaellig, sicherungszettelLesen, sicherungszettelSchreiben } from "../desktop/fenster/sicherung";
import { freienPortHolen } from "../scripts/db/embedded";
import { testordnerAnlegen } from "../scripts/testablage";
import { entschluesseln, schluesselAbleiten, verschluesseln } from "../src/server/verschluesselung";

const system = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform as string] ?? process.platform;
const paket = createRequire(createRequire(import.meta.url).resolve("embedded-postgres")).resolve(`@embedded-postgres/${system}-${process.arch}`);
const programme = join(dirname(paket), "..", "native", "bin");

const PASSWORT = "ein langes Passwört";
const MIGRATION = 7;
const DOKUMENT = "ablage/person1/00000000-0000-0000-0000-000000000001";
/** Grösser als ein Stück, damit die Sicherung aus mehreren besteht. */
const INHALT = Buffer.alloc(3 * 1024 * 1024 + 17, "Seite aus dem Skript. ");

let wurzel: string;
let alt: Ort;
let datei: string;
let nummer = 0;

async function abfragen(ort: Ort, passwort: string, sql: string, werte: unknown[] = []): Promise<Record<string, string>[]> {
  const port = await freienPortHolen();
  mkdirSync(join(ort.daten, "protokoll"), { recursive: true });
  await datenbankStarten(ort, port);
  const db = new pg.Client({ connectionString: `postgres://postgres:${passwort}@127.0.0.1:${port}/postgres` });
  try {
    await db.connect();
    return (await db.query<Record<string, string>>(sql, werte)).rows;
  } finally {
    await db.end();
    datenbankStoppen(ort);
  }
}

/** Ein Computer mit eigenen Daten, ohne Datenbank: Tauschen und Aufräumen fragen nur nach Ordnern. */
function computer(): Ort {
  const daten = join(wurzel, `computer-${String(nummer++)}`);
  mkdirSync(join(daten, "datenbank"), { recursive: true });
  mkdirSync(join(daten, "sicherungen"));
  writeFileSync(join(daten, "datenbank", "eigenes"), "bisher");
  writeFileSync(join(daten, "turned.env"), "DATENBANK_PASSWORT=bisher\n");
  return { daten, programme };
}
const unveraendert = (ort: Ort) => {
  expect(readdirSync(ort.daten).sort()).toEqual(["datenbank", "sicherungen", "turned.env"]);
  expect(readFileSync(join(ort.daten, "datenbank", "eigenes"), "utf8")).toBe("bisher");
  expect(readFileSync(join(ort.daten, "turned.env"), "utf8")).toBe("DATENBANK_PASSWORT=bisher\n");
};

beforeAll(async () => {
  wurzel = testordnerAnlegen("turned-sicherung-");
  alt = { daten: join(wurzel, "alt"), programme };
  mkdirSync(join(alt.daten, "ablage", "person1"), { recursive: true });
  writeFileSync(join(alt.daten, "turned.env"), "DATENBANK_PASSWORT=geheim\nBETTER_AUTH_SECRET=ein-geheimnis\n");
  writeFileSync(join(alt.daten, DOKUMENT), INHALT);
  await datenbankAnlegen(alt, "geheim");
  await abfragen(alt, "geheim", "CREATE TABLE eigener_schluessel (wert text)");
  await abfragen(alt, "geheim", "INSERT INTO eigener_schluessel VALUES ($1)", [verschluesseln(schluesselAbleiten("ein-geheimnis", "probe"), "person1", "sk-probe-123")]);
  await standMerken(alt, MIGRATION);
  datei = join(wurzel, "Turned.turned-sicherung");
  await sichern(alt, { ziel: datei, passwort: PASSWORT, turned: "0.5.0" });
}, 120_000);
afterAll(() => { rmSync(wurzel, { recursive: true, force: true }); });

let stick: string;
beforeEach(() => {
  stick = join(wurzel, `stick-${String(nummer++)}`);
  mkdirSync(stick);
});

test("auf einem neuen Computer sind Datenbank, Dokument und API-Schlüssel wieder da, die bisherigen Daten liegen daneben", async () => {
  const roh = readFileSync(datei);
  for (const klartext of ["Seite aus dem Skript", "ein-geheimnis", "PG_VERSION", PASSWORT]) expect(roh.includes(klartext)).toBe(false);
  expect(await kopfLesen(datei)).toMatchObject({ turned: "0.5.0", postgres: "17", system: process.platform, prozessor: process.arch, migration: MIGRATION });

  const neu = computer();
  await bereitlegen(neu, { quelle: datei, passwort: PASSWORT, migration: MIGRATION });
  const bisher = await tauschen(neu, new Date(2026, 11, 29, 10, 0, 0));

  const geheimnisse = parseEnv(readFileSync(join(neu.daten, "turned.env"), "utf8"));
  const [zeile] = await abfragen(neu, geheimnisse.DATENBANK_PASSWORT ?? "", "SELECT wert FROM eigener_schluessel");
  expect(entschluesseln(schluesselAbleiten(geheimnisse.BETTER_AUTH_SECRET ?? "", "probe"), "person1", zeile?.wert ?? "")).toBe("sk-probe-123");
  expect(readFileSync(join(neu.daten, DOKUMENT)).equals(INHALT)).toBe(true);
  expect(bisher).toBe(join(neu.daten, "vor-wiederherstellung-2026-12-29-100000"));
  expect(readdirSync(bisher).sort()).toEqual(["datenbank", "sicherungen", "turned.env"]);
  expect(readFileSync(join(bisher, "datenbank", "eigenes"), "utf8")).toBe("bisher");
}, 120_000);

test("mit falschem Passwort ändert sich nichts", async () => {
  const neu = computer();
  await expect(bereitlegen(neu, { quelle: datei, passwort: "ein anderes Passwort", migration: MIGRATION })).rejects.toMatchObject({ grund: "passwort" });
  unveraendert(neu);
});

test("eine geänderte, abgeschnittene, verlängerte oder umgestellte Datei nimmt Turned nicht an", async () => {
  const roh = readFileSync(datei);
  const kopf = roh.length - STUECKE_AB(roh);
  const stueck = 1024 * 1024 + 16;
  const teil = (i: number) => roh.subarray(kopf + i * stueck, kopf + (i + 1) * stueck);
  const geaendert = Buffer.from(roh);
  geaendert[kopf + stueck + 5] = (geaendert[kopf + stueck + 5] ?? 0) ^ 1;
  const faelle = {
    geaendert,
    abgeschnitten: roh.subarray(0, roh.length - 100),
    "genau ein Stück kürzer": roh.subarray(0, kopf + 2 * stueck),
    verlaengert: Buffer.concat([roh, Buffer.alloc(50)]),
    vertauscht: Buffer.concat([roh.subarray(0, kopf), teil(0), teil(2), teil(1), roh.subarray(kopf + 3 * stueck)]),
  };
  for (const [name, inhalt] of Object.entries(faelle)) {
    const neu = computer();
    const kaputt = join(stick, name);
    writeFileSync(kaputt, inhalt);
    await expect(bereitlegen(neu, { quelle: kaputt, passwort: PASSWORT, migration: MIGRATION }), name).rejects.toMatchObject({ grund: "beschaedigt" });
    unveraendert(neu);
  }
}, 60_000);
/** Länge des verschlüsselten Teils: Vor ihm stehen die Kennung, die Länge der Angaben und die Angaben. */
const STUECKE_AB = (roh: Buffer) => roh.length - (20 + roh.readUInt32BE(16));

test("bei zu wenig Platz oder einem Abbruch bleibt keine Datei zurück, ältere Sicherungen bleiben", async () => {
  writeFileSync(join(stick, "aeltere.turned-sicherung"), "aelter");
  const ziel = join(stick, "neu.turned-sicherung");
  await expect(sichern(alt, { ziel, passwort: PASSWORT, turned: "0.5.0" }, { freierPlatz: () => Promise.resolve(1024 * 1024) })).rejects.toMatchObject({ grund: "platz" });
  for (const wann of ["kopieren", "pruefen"]) {
    const abbruch = new AbortController();
    const lauf = { signal: abbruch.signal, fortschritt: (schritt: string) => { if (schritt === wann) abbruch.abort(); } };
    await expect(sichern(alt, { ziel, passwort: PASSWORT, turned: "0.5.0" }, lauf), wann).rejects.toMatchObject({ grund: "abgebrochen" });
  }
  expect(readdirSync(stick)).toEqual(["aeltere.turned-sicherung"]);
  // Eine Datei mit demselben Namen überschreibt Turned nicht.
  await expect(sichern(alt, { ziel: join(stick, "aeltere.turned-sicherung"), passwort: PASSWORT, turned: "0.5.0" })).rejects.toThrow();
  expect(readFileSync(join(stick, "aeltere.turned-sicherung"), "utf8")).toBe("aelter");

  const neu = computer();
  await expect(bereitlegen(neu, { quelle: datei, passwort: PASSWORT, migration: MIGRATION }, { freierPlatz: () => Promise.resolve(1024 * 1024) })).rejects.toMatchObject({ grund: "platz" });
  const abbruch = new AbortController();
  await expect(bereitlegen(neu, { quelle: datei, passwort: PASSWORT, migration: MIGRATION }, { signal: abbruch.signal, fortschritt: () => { abbruch.abort(); } })).rejects.toMatchObject({ grund: "abgebrochen" });
  unveraendert(neu);
}, 60_000);

test("scheitert das Tauschen mittendrin oder fällt der Strom aus, gelten wieder die bisherigen Daten", async () => {
  // `ablage` fehlt im Bereitgelegten: Das Tauschen scheitert, nachdem die Datenbank schon getauscht ist.
  const halb = computer();
  mkdirSync(join(halb.daten, "wiederherstellung.neu", "datenbank"), { recursive: true });
  await expect(tauschen(halb)).rejects.toThrow();
  await aufraeumen(halb);
  unveraendert(halb);

  // So liegt der Ordner da, wenn der Computer nach dem ersten Verschieben ausgeht.
  const aus = computer();
  mkdirSync(join(aus.daten, "vor-wiederherstellung-x"));
  cpSync(join(aus.daten, "datenbank"), join(aus.daten, "vor-wiederherstellung-x", "datenbank"), { recursive: true });
  writeFileSync(join(aus.daten, "datenbank", "eigenes"), "aus der Sicherung");
  mkdirSync(join(aus.daten, "ablage"));
  writeFileSync(join(aus.daten, "wiederherstellung.json"), JSON.stringify({ alt: "vor-wiederherstellung-x", vorhanden: ["datenbank", "turned.env", "sicherungen"] }));
  await aufraeumen(aus);
  unveraendert(aus);
});

test("eine Sicherung von einem anderen System oder einer neueren Fassung passt nicht", async () => {
  const angaben = await kopfLesen(datei);
  expect(passtNicht(angaben, MIGRATION)).toBeNull();
  expect(passtNicht({ ...angaben, system: "anderes" }, MIGRATION)).toBe("anderesSystem");
  expect(passtNicht({ ...angaben, prozessor: "anderer" }, MIGRATION)).toBe("anderesSystem");
  expect(passtNicht({ ...angaben, postgres: "18" }, MIGRATION)).toBe("neuereFassung");
  expect(passtNicht(angaben, MIGRATION - 1)).toBe("neuereFassung");
});

test("Pfade ausserhalb des Ordners und Verknüpfungen nimmt Turned nicht an", async () => {
  for (const pfad of ["../turned.env", "datenbank/../../x", "/etc/passwd", "datenbank//x", "datenbank/./x", "C:/x", "datenbank/a:b", "datenbank\\..\\x", "fenster/x", "turned.env/x", ""]) expect(pfadErlaubt(pfad), pfad).toBe(false);
  for (const pfad of ["turned.env", "datenbank", "datenbank/base/1/1259_fsm", DOKUMENT]) expect(pfadErlaubt(pfad), pfad).toBe(true);

  const mitLink: Ort = { daten: join(wurzel, "mit-link"), programme };
  cpSync(alt.daten, mitLink.daten, { recursive: true });
  symlinkSync("/etc", join(mitLink.daten, "ablage", "verknuepfung"));
  await expect(sichern(mitLink, { ziel: join(stick, "x"), passwort: PASSWORT, turned: "0.5.0" })).rejects.toThrow(/verknuepfung/);
  expect(existsSync(join(stick, "x"))).toBe(false);
});

test("erinnert nach 30 Tagen ohne Sicherung, einmal im Monat, ausser die Person will es nicht", () => {
  const daten = join(wurzel, "zettel");
  mkdirSync(daten);
  const tag = (n: number) => new Date(Date.UTC(2026, 0, 1 + n));
  const zettel = sicherungszettelLesen(daten, tag(0));
  expect(sicherungFaellig(zettel, tag(29))).toBe(false);
  expect(sicherungFaellig(sicherungszettelLesen(daten, tag(20)), tag(30))).toBe(true);
  sicherungszettelSchreiben(daten, { ...zettel, spaeter: tag(30).toISOString() });
  expect(sicherungFaellig(sicherungszettelLesen(daten), tag(59))).toBe(false);
  expect(sicherungFaellig(sicherungszettelLesen(daten), tag(60))).toBe(true);
  expect(sicherungFaellig({ ...zettel, letzte: tag(50).toISOString() }, tag(79))).toBe(false);
  expect(sicherungFaellig({ ...zettel, erinnern: false }, tag(400))).toBe(false);
});
