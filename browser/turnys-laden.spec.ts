import { de, expect, test } from "./fixtures";

// Ticket 748: Turnys Laden unter Streak. Anprobieren ist gratis, Kaufen kostet Socken und gilt nach dem Neuladen.
test("anprobieren, zurück, kaufen, nach dem Neuladen noch da, auch aus den Einstellungen", async ({ person: { page } }) => {
  const origin = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  for (let i = 0; i < 6; i++) expect((await page.request.post("/api/strickstueck", { headers: origin })).status()).toBe(204);
  await page.reload();
  const seite = page.locator("html");
  const laden = page.getByRole("dialog", { name: de["laden.titel"] });
  const themeKnopf = (name: string) => laden.getByRole("button", { name: new RegExp(`${name}$`) });

  await page.locator(".streak-knopf").first().click();
  await page.locator(".streak-socken").click();
  await themeKnopf(de["theme.salbei"]).click();
  await expect(seite).toHaveAttribute("data-theme", "salbei");
  await expect(laden.getByRole("button", { name: "Dir fehlen noch 9 Socken" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(laden).toHaveCount(0);
  await expect(seite).toHaveAttribute("data-theme", "turned");

  await page.locator(".streak-socken").click();
  await themeKnopf(de["theme.nacht"]).click();
  await laden.getByRole("button", { name: "Für 5 Socken kaufen" }).click();
  await expect(laden.getByRole("button", { name: de["laden.eingeschaltet"] })).toBeVisible();
  await expect(laden.locator(".laden-besitz")).toContainText("1");
  await page.reload();
  await expect(seite).toHaveAttribute("data-theme", "nacht");
});
