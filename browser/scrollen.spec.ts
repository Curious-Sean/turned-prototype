import type { Locator } from "@playwright/test";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 185: Das Gespräch läuft nur mit neuem Text mit, solange die Person ganz unten steht. Turny ist im Browser-Test
// nicht erreichbar, darum hängt der Test selbst einen Absatz an den Verlauf, wie es ein neues Stück Text täte.

const LANG = Array.from({ length: 60 }, (_, i) => `Absatz ${String(i + 1)} über die Nachlast.`).join("\n\n");

const abstandZumEnde = (verlauf: Locator) => verlauf.evaluate((v) => v.scrollHeight - v.scrollTop - v.clientHeight);

const absatzAnhaengen = (verlauf: Locator) =>
  verlauf.evaluate((v) => {
    const p = document.createElement("p");
    p.textContent = "Neues Stück Text. ".repeat(80);
    v.append(p);
  });

test("hochgescrollt bleibt das Gespräch stehen, der Pfeil führt ans Ende und lässt es wieder mitlaufen", async ({ person: { page } }) => {
  await sessionMitAntwort(page, LANG);
  const verlauf = page.getByRole("region", { name: de["schritt.gespraech"] });
  const pfeil = verlauf.getByRole("button", { name: de["gespraech.ans_ende"] });
  await expect(verlauf.getByText("Absatz 60", { exact: false })).toBeVisible();
  await expect.poll(() => abstandZumEnde(verlauf)).toBeLessThan(5);
  await expect(pfeil).toBeHidden();

  await verlauf.evaluate((v) => {
    v.scrollTop = 0;
  });
  await expect(pfeil).toBeVisible();
  await absatzAnhaengen(verlauf);
  await page.waitForTimeout(200);
  expect(await verlauf.evaluate((v) => v.scrollTop)).toBe(0);

  await pfeil.click();
  await expect(pfeil).toBeHidden();
  await absatzAnhaengen(verlauf);
  await expect.poll(() => abstandZumEnde(verlauf)).toBeLessThan(5);
});
