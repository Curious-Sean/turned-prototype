// Ticket 795: wann ein Turned ausserhalb von "Programme" das dortige ersetzen darf.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { macAufgabe } from "../desktop/fenster/aufgabe-mac";
import { darfErsetzen } from "../desktop/fenster/umzug-mac";

function turnedMit(version: string): string {
  const paket = join(mkdtempSync(join(tmpdir(), "turned-umzug-")), "Turned.app");
  mkdirSync(join(paket, "Contents"), { recursive: true });
  writeFileSync(join(paket, "Contents", "Info.plist"), `<plist><dict>\n<key>CFBundleShortVersionString</key>\n    <string>${version}</string>\n</dict></plist>`);
  return paket;
}

test("ersetzt nur eine ältere Version", () => {
  expect(darfErsetzen(turnedMit("0.9.0"), "0.10.0")).toBe(true);
  expect(darfErsetzen(turnedMit("0.10.0"), "0.10.0")).toBe(false);
  expect(darfErsetzen(turnedMit("0.11.0"), "0.10.0")).toBe(false);
  expect(darfErsetzen(join(tmpdir(), "gibt-es-nicht", "Turned.app"), "0.10.0")).toBe(true);
});

test("die Erinnerung merkt, wenn sie ein anderes Turned startet", () => {
  const zuhause = mkdtempSync(join(tmpdir(), "turned-zuhause-"));
  const ordner = join(zuhause, "Library", "LaunchAgents");
  const neu = macAufgabe(zuhause, "/Applications/Turned.app/Contents/MacOS/Turned");
  expect(neu.zeigtWoanders?.()).toBe(false);

  mkdirSync(ordner, { recursive: true });
  const plist = (app: string) => { writeFileSync(join(ordner, "ch.turned.app.erinnerung.plist"), `<array><string>${app}</string></array>`); };
  plist("/Users/a/Downloads/Turned.app");
  expect(neu.zeigtWoanders?.()).toBe(true);
  plist("/Applications/Turned.app");
  expect(neu.zeigtWoanders?.()).toBe(false);
});
