// Ticket 659: Der geheime Schlüssel für Updates und das Unterschreiben einer Version. Alle Schlüssel sind Wegwerfschlüssel.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { oeffentlicherSchluessel, schluesselVerlangen, unterschriebeneLesen } from "../desktop/fenster/unterschrift.ts";
import { schluesselErzeugen, schluesselOeffnen } from "../desktop/schluesseldatei.ts";
import { versionUnterschreiben } from "../desktop/version-unterschreiben.ts";

const PASSWORT = "nur für diesen Test";
const neuerOrdner = () => mkdtempSync(join(tmpdir(), "schluessel-"));

test("der geheime Schlüssel öffnet sich nur mit dem Passwort und überschreibt keinen anderen", async () => {
  const ordner = neuerOrdner();
  const { pfad } = await schluesselErzeugen("haupt", ordner, PASSWORT);
  expect((await schluesselOeffnen(pfad, PASSWORT)).asymmetricKeyType).toBe("ed25519");
  await expect(schluesselOeffnen(pfad, "ein anderes Passwort")).rejects.toThrow(/Passwort/);
  const vorher = readFileSync(pfad, "utf8");
  await expect(schluesselErzeugen("haupt", ordner, PASSWORT)).rejects.toThrow(/schon/);
  expect(readFileSync(pfad, "utf8")).toBe(vorher);
});

test("in ein Repository schreibt das Skript den geheimen Schlüssel nicht, auch nicht über eine Verknüpfung", async () => {
  const fremdes = neuerOrdner();
  mkdirSync(join(fremdes, ".git"));
  mkdirSync(join(fremdes, "tief"));
  const verknuepft = join(neuerOrdner(), "verknuepft");
  symlinkSync(join(import.meta.dirname, "..", "desktop"), verknuepft);
  for (const ordner of [join(fremdes, "tief"), join(import.meta.dirname, "..", "desktop"), verknuepft]) {
    await expect(schluesselErzeugen("haupt", ordner, PASSWORT)).rejects.toThrow(/Repository/);
    expect(existsSync(join(ordner, "turned-schluessel-haupt.json"))).toBe(false);
  }
});

test("ohne Hauptschlüssel gibt es keine Installationsdatei, ohne Reserve nur einen Hinweis", async () => {
  const [haupt, reserve] = [await schluesselErzeugen("haupt", neuerOrdner(), PASSWORT), await schluesselErzeugen("reserve", neuerOrdner(), PASSWORT)];
  expect(() => { schluesselVerlangen({ haupt: null, reserve: reserve.oeffentlich }); }).toThrow(/Hauptschlüssel/);
  expect(schluesselVerlangen({ haupt: haupt.oeffentlich, reserve: null })).toMatch(/Reserveschlüssel fehlt/);
  expect(() => { schluesselVerlangen({ haupt: haupt.oeffentlich, reserve: haupt.oeffentlich }); }).toThrow(/gleich/);
  expect(schluesselVerlangen({ haupt: haupt.oeffentlich, reserve: reserve.oeffentlich })).toBeNull();
});

test("unterschreibt eine gebaute Version, aber keine veränderte Datei und nicht mit einem fremden Schlüssel", async () => {
  const ordner = neuerOrdner();
  const { pfad, oeffentlich } = await schluesselErzeugen("reserve", ordner, PASSWORT);
  const geheim = await schluesselOeffnen(pfad, PASSWORT);
  const schluessel = [oeffentlicherSchluessel(oeffentlich)];
  const ergebnis = neuerOrdner();
  const inhalt = "Installationshelfer";
  const angaben = { system: "windows", version: "0.6.0", datei: "Turned-Setup-0.6.0.exe", bytes: inhalt.length, sha512: createHash("sha512").update(inhalt).digest("hex") };
  writeFileSync(join(ergebnis, "turned-windows.nicht-unterschrieben.json"), JSON.stringify(angaben));

  writeFileSync(join(ergebnis, angaben.datei), "installationshelfer");
  await expect(versionUnterschreiben({ ergebnis, version: "0.6.0", geheim, schluessel })).rejects.toThrow(/verändert/);
  writeFileSync(join(ergebnis, angaben.datei), inhalt);
  await expect(versionUnterschreiben({ ergebnis, version: "0.7.0", geheim, schluessel })).rejects.toThrow(/0\.6\.0/);
  const fremd = oeffentlicherSchluessel((await schluesselErzeugen("haupt", neuerOrdner(), PASSWORT)).oeffentlich);
  await expect(versionUnterschreiben({ ergebnis, version: "0.6.0", geheim, schluessel: [fremd] })).rejects.toThrow(/gehört nicht/);
  expect(readdirSync(ergebnis)).not.toContain("turned-windows.json");

  await versionUnterschreiben({ ergebnis, version: "0.6.0", geheim, schluessel });
  expect(unterschriebeneLesen(JSON.parse(readFileSync(join(ergebnis, "turned-windows.json"), "utf8")), "windows", schluessel)).toEqual(angaben);
});
