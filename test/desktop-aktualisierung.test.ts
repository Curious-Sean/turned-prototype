// Ticket 633: Wann die Desktop-App eine neue Version anbietet und dass sie nur eine geprüfte Datei installiert.
import { createHash, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { aktualisierer, neuerAls } from "../desktop/fenster/aktualisierung";
import { angabenDatei, unterschreiben, type Angaben } from "../desktop/fenster/unterschrift.ts";
import type { Aktualisierung } from "../src/shared/aktualisierung";

const INHALT = "Installationshelfer 0.6.0";
/** Wegwerfschlüssel, nur für diesen Lauf. */
const paar = () => generateKeyPairSync("ed25519");
const [haupt, reserve, fremd] = [paar(), paar(), paar()];
const angaben: Angaben = { system: "windows", version: "0.6.0", datei: "Turned-Setup-0.6.0.exe", bytes: INHALT.length, sha512: createHash("sha512").update(INHALT).digest("hex") };
const mac: Angaben = { ...angaben, system: "mac-arm64", datei: "Turned-0.6.0-Mac-Apple-Chip.zip" };
const unterschrieben = (a: Angaben, mit = haupt) => ({ ...a, unterschrift: unterschreiben(a, mit.privateKey) });

function aufbauen(dateien: Record<string, string>, version = "0.5.0", system: "windows" | "mac" | "linux" = "windows") {
  const daten = mkdtempSync(join(tmpdir(), "aktualisierung-"));
  const geholt: string[] = [];
  const gemeldet: Aktualisierung[] = [];
  const a = aktualisierer({
    daten, version, system, prozessor: "arm64", quelle: "https://quelle.test/", schluessel: [haupt.publicKey, reserve.publicKey],
    holen: (url) => {
      const datei = url.replace("https://quelle.test/", "");
      geholt.push(datei);
      const inhalt = dateien[datei];
      return Promise.resolve(inhalt === undefined ? new Response("", { status: 404 }) : new Response(inhalt));
    },
    melden: (neu) => gemeldet.push(neu),
  });
  return { a, daten, geholt, gemeldet, dateien };
}
const veroeffentlicht = (aenderung: Partial<typeof angaben> = {}, inhalt = INHALT) => ({ "turned-windows.json": JSON.stringify(unterschrieben({ ...angaben, ...aenderung })), [angaben.datei]: inhalt });

test("vergleicht Versionen als Zahlen", () => {
  expect(neuerAls("0.10.0", "0.9.9")).toBe(true);
  expect(neuerAls("0.5.0", "0.5.0")).toBe(false);
  expect(neuerAls("0.4.9", "0.5.0")).toBe(false);
});

test("Windows: lädt die neue Version, bietet sie an und lädt sie nur einmal", async () => {
  const { a, geholt, gemeldet } = aufbauen(veroeffentlicht());
  await a.suchen();
  expect(gemeldet.map((g) => g.stand.art)).toEqual(["sucht", "laedt", "geladen"]);
  expect(readFileSync((await a.installationsdatei()) ?? "", "utf8")).toBe(INHALT);
  await a.suchen();
  expect(geholt.filter((d) => d === angaben.datei)).toHaveLength(1);
});

test("eine Datei mit falscher Prüfsumme oder Grösse installiert Turned nicht", async () => {
  for (const inhalt of ["Installationshelfer 0.6.1", `${INHALT} und mehr`]) {
    const { a } = aufbauen(veroeffentlicht({}, inhalt));
    await a.suchen();
    expect(a.lesen().stand).toEqual({ art: "fehler" });
    expect(await a.installationsdatei()).toBeNull();
  }
});

test("eine nach dem Laden veränderte Datei installiert Turned nicht", async () => {
  const { a, daten } = aufbauen(veroeffentlicht());
  await a.suchen();
  writeFileSync(join(daten, "aktualisierung", angaben.datei), "anderes Programm");
  expect(await a.installationsdatei()).toBeNull();
});

test("Angaben mit einem Pfad statt eines Dateinamens gelten nicht", async () => {
  const { a, geholt } = aufbauen(veroeffentlicht({ datei: "../Turned-Setup-0.6.0.exe" }));
  await a.suchen();
  expect(a.lesen().stand.art).toBe("fehler");
  expect(geholt).toEqual(["turned-windows.json"]);
});

test("ist die Version schon installiert, räumt Turned die geladene Datei weg", async () => {
  const erste = aufbauen(veroeffentlicht());
  await erste.a.suchen();
  const danach = aktualisierer({ daten: erste.daten, version: "0.6.0", system: "windows", prozessor: "x64", quelle: "https://quelle.test/", schluessel: [haupt.publicKey], holen: () => Promise.resolve(new Response(JSON.stringify(unterschrieben(angaben)))), melden: () => undefined });
  await danach.suchen();
  expect(danach.lesen().stand).toEqual({ art: "aktuell" });
  expect(existsSync(join(erste.daten, "aktualisierung"))).toBe(false);
});

test("von selbst gesucht bleibt ein Fehler still, ein Angebot bleibt stehen", async () => {
  const { a, dateien } = aufbauen({});
  await a.suchen(true);
  expect(a.lesen().stand).toEqual({ art: "ruhe" });
  Object.assign(dateien, veroeffentlicht());
  await a.suchen(true);
  delete dateien["turned-windows.json"];
  await a.suchen();
  expect(a.lesen().stand).toEqual({ art: "geladen", version: "0.6.0" });
  expect(await a.installationsdatei()).not.toBeNull();
});

test.each<["mac" | "linux", Angaben]>([
  ["mac", mac],
  ["linux", { ...angaben, system: "linux", datei: "Turned-0.6.0-Linux.deb" }],
])("%s: bietet die neue Version an, ohne sie zu laden", async (system, neu) => {
  const { a, geholt } = aufbauen({ [angabenDatei(neu.system)]: JSON.stringify(unterschrieben(neu)) }, "0.5.0", system);
  await a.suchen();
  expect(a.lesen().stand).toEqual({ art: "neu", version: "0.6.0" });
  expect(a.adresse()).toBe(`https://quelle.test/${neu.datei}`);
  expect(geholt).toEqual([angabenDatei(neu.system)]);
});

test("die Suche von selbst ist an, bis die Person sie ausschaltet", () => {
  const { a } = aufbauen({});
  expect(a.lesen().an).toBe(true);
  a.setzen(false);
  expect(a.lesen().an).toBe(false);
});

// Ticket 659
test.each<[string, (a: Angaben) => object]>([
  ["ohne Unterschrift", (a) => a],
  ["mit fremdem Schlüssel unterschrieben", (a) => unterschrieben(a, fremd)],
  ["mit geänderter Prüfsumme", (a) => ({ ...unterschrieben(a), sha512: createHash("sha512").update("fremdes Programm").digest("hex") })],
  ["mit geänderter Version", (a) => ({ ...unterschrieben(a), version: "0.7.0" })],
])("Angaben %s: Turned lädt nichts und bietet nichts an", async (_fall, veraendern) => {
  for (const echt of [angaben, mac]) {
    const { a, geholt } = aufbauen({ [angabenDatei(echt.system)]: JSON.stringify(veraendern(echt)), [echt.datei]: INHALT }, "0.5.0", echt === mac ? "mac" : "windows");
    await a.suchen(true);
    expect(a.lesen().stand).toEqual({ art: "ruhe" });
    await a.suchen();
    expect(a.lesen().stand).toEqual({ art: "unterschrift" });
    expect(geholt).not.toContain(echt.datei);
    expect(a.adresse()).toBeNull();
    expect(await a.installationsdatei()).toBeNull();
  }
});

test("eine mit dem Reserveschlüssel unterschriebene Version nimmt Turned an", async () => {
  const { a } = aufbauen({ "turned-windows.json": JSON.stringify(unterschrieben(angaben, reserve)), [angaben.datei]: INHALT });
  await a.suchen();
  expect(a.lesen().stand).toEqual({ art: "geladen", version: "0.6.0" });
});
