import type { Aktualisierung, AktualisierungZugang } from "../src/shared/aktualisierung";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 633: Turned aus der Desktop-App heraus aktualisieren. Den Zugang der App ersetzt hier ein Nachbau im Browser.

declare global {
  interface Window {
    aufrufe: string[];
  }
}

test("die Desktop-App fragt nach dem Aktualisieren, von Hand suchen geht in der Hilfe (Ticket 633)", async ({ person: { page } }) => {
  await page.addInitScript(() => {
    let wert: Aktualisierung = { an: true, stand: { art: "ruhe" } };
    const hoerer = new Set<(neu: Aktualisierung) => void>();
    const setzen = (neu: Aktualisierung) => {
      wert = neu;
      hoerer.forEach((h) => { h(neu); });
    };
    window.aufrufe = [];
    const zugang: AktualisierungZugang = {
      lesen: () => Promise.resolve(wert),
      setzen: (an) => { setzen({ ...wert, an }); return Promise.resolve(); },
      suchen: () => { setzen({ ...wert, stand: { art: "geladen", version: "0.6.0" } }); return Promise.resolve(); },
      ausfuehren: () => { window.aufrufe.push("ausfuehren"); return Promise.resolve(true); },
      beobachten: (melden) => { hoerer.add(melden); return () => hoerer.delete(melden); },
    };
    window.turnedAktualisierung = zugang;
  });
  await page.reload();
  const frage = de["aktualisierung.frage"].replace("{version}", "0.6.0");
  const nav = await leisteOeffnen(page);
  await expect(page.getByText(frage)).toHaveCount(0);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();

  const schalter = fenster.getByRole("switch", { name: de["aktualisierung.von_selbst"] });
  await expect(schalter).toBeChecked();
  await schalter.click();
  await expect(schalter).not.toBeChecked();

  await fenster.getByRole("button", { name: de["aktualisierung.suchen"] }).click();
  await expect(fenster.getByText(frage)).toBeVisible();
  await fenster.getByText(frage).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "browser/ergebnisse/633-hilfe.png" });
  const hinweis = page.locator(".aktualisierungsfrage");
  await expect(hinweis).toHaveCount(0);
  await fenster.getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  await expect(hinweis).toContainText(frage);
  // Ticket 701: Vor dem Klick steht da, dass sich Turned schliesst und wieder öffnet.
  await expect(hinweis).toContainText(de["aktualisierung.ablauf"]);
  await page.screenshot({ path: "browser/ergebnisse/633-frage.png" });
  await hinweis.getByRole("button", { name: de["aktualisierung.ja"], exact: true }).click();
  expect(await page.evaluate(() => window.aufrufe)).toEqual(["ausfuehren"]);
  await hinweis.getByRole("button", { name: de["aktualisierung.spaeter"] }).click();
  await expect(hinweis).toHaveCount(0);
});
