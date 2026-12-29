import type { SicherungZugang, Sicherungsstand } from "../src/shared/sicherung";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 660: Sichern aus den Einstellungen der Desktop-App. Den Zugang der App ersetzt hier ein Nachbau im Browser.

declare global {
  interface Window {
    gesichertMit: string[];
  }
}

test("der Hinweis führt zur Sicherung, dort wählt die Person den Ordner und gibt das Passwort zweimal ein (Ticket 660)", async ({ person: { page } }) => {
  await page.addInitScript(() => {
    let stand: Sicherungsstand = { ordner: null, letzte: null, erinnern: true, faellig: true };
    const setzen = (neu: Partial<Sicherungsstand>) => Promise.resolve((stand = { ...stand, ...neu }));
    window.gesichertMit = [];
    const zugang: SicherungZugang = {
      lesen: () => Promise.resolve(stand),
      ordnerWaehlen: () => setzen({ ordner: "USB-Stick" }),
      erinnern: (erinnern) => setzen({ erinnern }),
      spaeter: () => setzen({ faellig: false }),
      sichern: (passwort) => { window.gesichertMit.push(passwort); return Promise.resolve("ordner"); },
    };
    window.turnedSicherung = zugang;
  });
  await page.reload();
  await leisteOeffnen(page);
  const hinweis = page.getByText(de["sicherung.hinweis_nie"]);
  await expect(hinweis).toBeVisible();
  await page.screenshot({ path: "browser/ergebnisse/660-hinweis.png" });
  await page.getByRole("button", { name: de["sicherung.hinweis_oeffnen"] }).click();

  const bereich = page.getByRole("dialog", { name: de["einstellungen.titel"] }).getByRole("group", { name: de["sicherung.titel"] });
  const los = bereich.getByRole("button", { name: de["sicherung.jetzt"] });
  await expect(los).toBeDisabled();
  await bereich.getByRole("button", { name: de["sicherung.ordner_waehlen"] }).click();
  await expect(bereich).toContainText("USB-Stick");
  await los.click();
  await expect(bereich).toContainText(de["sicherung.ohne_passwort"]);
  const [erstes, zweites] = [bereich.locator("input").nth(0), bereich.locator("input").nth(1)];
  await erstes.fill("ein langes Passwort");
  await zweites.fill("ein anderes Passwort");
  await los.click();
  await expect(bereich.getByRole("alert")).toHaveText(de["sicherung.fehler_ungleich"]);
  await page.screenshot({ path: "browser/ergebnisse/660-einstellungen.png" });
  await zweites.fill("ein langes Passwort");
  await los.click();
  await expect(bereich.getByRole("alert")).toHaveText(de["sicherung.fehler_ordner"]);
  expect(await page.evaluate(() => window.gesichertMit)).toEqual(["ein langes Passwort"]);

  await page.getByRole("dialog", { name: de["einstellungen.titel"] }).getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  await expect(hinweis).toHaveCount(0);
});
