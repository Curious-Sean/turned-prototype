// Ticket 579: fotografiert die App für den Erklärfilm, auf Deutsch und Englisch. Startet dafür die Umgebung der
// Browser-Tests (eigene Datenbank, echter Server, nachgestellte Claude Code CLI), legt das Beispiel aus beispiel.ts an und
// geht die Liste in bilder.ts durch. Kein Modell wird gerufen, der Lauf kostet nichts und berührt keine Lerndaten.
//
// Aufruf: npm run film:bilder [-- <name> …]   Ohne Namen alle Bilder, mit Namen nur diese.
//
// Zu jedem Bild misst das Skript, wo die benannten Stellen liegen, und schreibt sie nach stellen.json. Der Film setzt
// Rahmen und Ausschnitte danach. Verschiebt sich etwas in der App, stimmen sie nach einem neuen Lauf wieder.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { chromium, type Browser, type Page } from "@playwright/test";
import { MERKMAL_KOPF } from "../../src/server/zugang";
import type { BrowserUmgebung } from "../../browser/umgebung";
import { spracheSchema, type Sprache } from "../../src/shared/schemas";
import { beispielAnlegen } from "./beispiel";
import { BILDER } from "./bilder";
import { testablageOrt } from "../testablage";

const ZIEL = "src/web/film-bilder";
const BREITE = 1280;
const HOEHE = 720;
/** Zwei Bildpunkte je Punkt: So bleibt die Schrift scharf, wenn der Film einen Ausschnitt vergrössert. */
const SCHAERFE = 2;
const GUETE = 0.72;

type Stellen = Record<string, Record<string, [number, number, number, number]>>;

const nur = process.argv.slice(2);
const unbekannt = nur.filter((n) => !BILDER.some((b) => b.name === n));
if (unbekannt.length > 0) throw new Error(`Kein Bild heisst ${unbekannt.join(", ")}. Es gibt: ${BILDER.map((b) => b.name).join(", ")}`);

const kind = spawn(process.execPath, ["--import", "tsx", "browser/umgebung.ts"], { stdio: ["pipe", "pipe", "inherit"] });
const beendet = new Promise((r) => kind.once("exit", r));
let browser: Browser | null = null;
try {
  const zeile = await new Promise<string>((erfuellen, ablehnen) => {
    createInterface({ input: kind.stdout }).once("line", erfuellen);
    kind.once("exit", () => {
      ablehnen(new Error("Die Umgebung ist nicht gestartet, siehe Meldung oben"));
    });
  });
  const umgebung = JSON.parse(zeile) as BrowserUmgebung;
  for (const sprache of spracheSchema.options) {
    // Datumsfelder schreibt der Browser in seiner eigenen Sprache, nicht in der des Kontexts.
    browser = await chromium.launch({ args: [`--lang=${sprache === "de" ? "de-CH" : "en-GB"}`], env: { ...process.env, LANGUAGE: sprache === "de" ? "de" : "en_GB" } });
    await sprachlauf(browser, umgebung, sprache);
    await browser.close();
  }
} catch (fehler) {
  console.error(fehler);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (kind.exitCode === null) kind.kill("SIGTERM");
  await beendet;
}

async function sprachlauf(b: Browser, umgebung: BrowserUmgebung, sprache: Sprache): Promise<void> {
  const ordner = join(ZIEL, sprache);
  mkdirSync(ordner, { recursive: true });
  const stellenDatei = join(ordner, "stellen.json");
  const stellen: Stellen = nur.length > 0 ? (JSON.parse(readFileSync(stellenDatei, "utf8")) as Stellen) : {};
  const beispiel = await beispielAnlegen(umgebung, sprache);
  for (const bild of BILDER) {
    if (nur.length > 0 && !nur.includes(bild.name)) continue;
    await beispiel.zuruecksetzen();
    const kontext = await b.newContext({
      baseURL: umgebung.adresse,
      viewport: { width: BREITE, height: HOEHE },
      deviceScaleFactor: SCHAERFE,
      locale: sprache === "de" ? "de-CH" : "en-GB",
      timezoneId: "Europe/Zurich",
      reducedMotion: "reduce",
      extraHTTPHeaders: { [MERKMAL_KOPF]: umgebung.merkmal },
    });
    await kontext.addCookies(beispiel.cookies);
    await kontext.addInitScript(() => {
      localStorage.setItem("turned-hinweise-aus", "1");
      localStorage.setItem("turned-hinweise-zaehler-aus", "1");
    });
    const page = await kontext.newPage();
    page.setDefaultTimeout(20_000);
    try {
      const gemessen = await bild.zeigen(page, beispiel);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
      const orte: Stellen[string] = {};
      for (const [name, stelle] of Object.entries(gemessen)) {
        await stelle.first().waitFor();
        const kaesten = (await Promise.all((await stelle.all()).map((s) => s.boundingBox()))).filter((k) => k !== null);
        // Nur was im Bild ist, zählt: Ein langer Kasten endet am Rand.
        const links = Math.max(0, Math.min(...kaesten.map((k) => k.x)));
        const oben = Math.max(0, Math.min(...kaesten.map((k) => k.y)));
        const rechts = Math.min(BREITE, Math.max(...kaesten.map((k) => k.x + k.width)));
        const unten = Math.min(HOEHE, Math.max(...kaesten.map((k) => k.y + k.height)));
        orte[name] = [links, oben, rechts - links, unten - oben].map(Math.round) as [number, number, number, number];
      }
      stellen[bild.name] = orte;
      const webp = await alsWebp(b, await page.screenshot());
      writeFileSync(join(ordner, `${bild.name}.webp`), webp);
      console.log(`${sprache}/${bild.name}.webp ${String(Math.round(webp.length / 1024))} KB`);
    } catch (fehler) {
      process.exitCode = 1;
      const foto = join(testablageOrt(), `film-fehler-${sprache}-${bild.name}.png`);
      await page.screenshot({ path: foto });
      console.error(`Bild ${sprache}/${bild.name} fehlt, Stand in ${foto}:`, fehler);
    }
    await kontext.close();
  }
  writeFileSync(stellenDatei, `${JSON.stringify(stellen, null, 1)}\n`);
}

/** Der Browser packt das Bild als WebP. Das Projekt braucht dafür kein weiteres Paket. */
async function alsWebp(b: Browser, png: Buffer): Promise<Buffer> {
  const seite: Page = await b.newPage();
  const daten = await seite.evaluate(
    async ([quelle, guete]) => {
      const bild = new Image();
      bild.src = quelle;
      await bild.decode();
      const flaeche = document.createElement("canvas");
      flaeche.width = bild.width;
      flaeche.height = bild.height;
      flaeche.getContext("2d")?.drawImage(bild, 0, 0);
      return flaeche.toDataURL("image/webp", guete);
    },
    [`data:image/png;base64,${png.toString("base64")}`, GUETE] as const,
  );
  await seite.close();
  return Buffer.from(daten.slice(daten.indexOf(",") + 1), "base64");
}
