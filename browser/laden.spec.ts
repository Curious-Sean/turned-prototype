import type { Page } from "@playwright/test";
import { de, expect, test } from "./fixtures";

// Ticket 235: Beim Laden der Seite tanzt Turny wie im Mockup.
// Ticket 265: Mit "weniger Bewegung" bewegt er sich langsamer und sanfter, statt still zu stehen.

const ladebild = (page: Page) => page.getByRole("status").filter({ hasText: de["app.laedt"] });
const bewegungen = (page: Page) =>
  ladebild(page).evaluate((e) => e.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation).length);

test("Turny tanzt beim Laden der Seite, auch wenn sie schnell da ist, danach ist sie frei", async ({ person: { page } }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const anfang = Date.now();
  await page.reload();
  await expect(ladebild(page)).toBeVisible();
  expect(await bewegungen(page)).toBe(5);
  await expect(ladebild(page)).toHaveCount(0);
  expect(Date.now() - anfang).toBeGreaterThan(2800);
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await expect(page.getByRole("menuitem", { name: de["kopf.neu.session"] })).toBeVisible();
});

/** Dauer jeder laufenden Bewegung in Millisekunden. */
const dauern = (page: Page) =>
  ladebild(page).evaluate((e) =>
    e
      .getAnimations({ subtree: true })
      .filter((a) => a instanceof CSSAnimation)
      .map((a) => Number(a.effect?.getTiming().duration)),
  );

test("mit weniger Bewegung bewegt sich Turny langsamer und geht, sobald die Seite geladen ist", async ({ person: { page } }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let weiter = () => {};
  const halt = new Promise<void>((r) => {
    weiter = r;
  });
  await page.route("**/api/ich", async (route) => {
    await halt;
    await route.continue();
  });
  await page.reload();
  await expect(ladebild(page)).toBeVisible();
  // Der Tanz wippt in 0,5 Sekunden, die sanfte Fassung braucht je Bewegung mindestens vier Mal so lang.
  const langsam = await dauern(page);
  expect(langsam.length).toBeGreaterThan(0);
  expect(Math.min(...langsam)).toBeGreaterThanOrEqual(2000);
  weiter();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(ladebild(page)).toHaveCount(0);
});
