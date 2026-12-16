import type { Locator, Page } from "@playwright/test";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 216: Ein Griff zwischen Gespräch und rechtem Bereich zieht die Breite des rechten Bereichs, wie im Mockup.

const breite = (bereich: Locator) => bereich.evaluate((b) => Math.round(b.getBoundingClientRect().width));

async function sessionOeffnen(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand, gegen den das Herz pumpt.");
  const seite = page.getByRole("tablist", { name: de["schritt.reiter"] }).locator("xpath=..");
  const griff = page.getByRole("separator", { name: de["schritt.breite"] });
  await expect(griff).toBeVisible();
  return { seite, griff };
}

test("Ziehen am Griff macht den rechten Bereich breiter und schmaler, beide Seiten bleiben lesbar", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  await expect(griff).toHaveAttribute("title", de["schritt.breite_ziehen"]);
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const vorher = await breite(seite);

  const kasten = await griff.boundingBox();
  if (!kasten) throw new Error("Griff ohne Kasten");
  const y = kasten.y + kasten.height / 2;
  await page.mouse.move(kasten.x + kasten.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(kasten.x - 150, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => breite(seite)).toBeGreaterThan(vorher + 100);

  // Ganz nach links gezogen: Das Gespräch bleibt lesbar breit.
  const breit = await griff.boundingBox();
  if (!breit) throw new Error("Griff ohne Kasten");
  await page.mouse.move(breit.x + breit.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(0, y, { steps: 5 });
  await page.mouse.up();
  expect(await breite(gespraech)).toBeGreaterThanOrEqual(300);

  // Ganz nach rechts gezogen: Der rechte Bereich bleibt lesbar breit.
  const schmal = await griff.boundingBox();
  if (!schmal) throw new Error("Griff ohne Kasten");
  await page.mouse.move(schmal.x + schmal.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(1399, y, { steps: 5 });
  await page.mouse.up();
  expect(await breite(seite)).toBe(240);
});

test("die gewählte Breite gilt nach dem Neuladen in einer neuen Session weiter", async ({ person: { page } }) => {
  const erste = await sessionOeffnen(page);
  await erste.griff.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const gewaehlt = await breite(erste.seite);

  await page.reload();
  const zweite = await sessionOeffnen(page);
  await expect.poll(() => breite(zweite.seite)).toBe(gewaehlt);
});

test("mit den Pfeiltasten ändert der Griff die Breite", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  const vorher = await breite(seite);
  await griff.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => breite(seite)).toBe(vorher + 20);
  await expect(griff).toHaveAttribute("aria-valuenow", String(vorher + 20));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => breite(seite)).toBe(vorher - 20);
});
