import { administratorMachen } from "../src/server/konto";
import { de, expect, test } from "./fixtures";

// Ticket 50: Die Seite "Modelle" des Administrators, ADR 0007.

test("der Administrator wählt ein gutes Modell, speichert, und nach dem Neuladen steht die Wahl", async ({ auth, person: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await page.reload();
  await page.getByRole("link", { name: de["modelle.link"] }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const gut = page.getByRole("group", { name: de["modelle.gut"] }).getByRole("combobox", { name: de["modelle.modell"], exact: true });
  await expect(gut.locator("option")).not.toHaveCount(0);
  const vorher = await gut.inputValue();
  const andere = (await gut.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))).find((v) => v !== vorher);
  if (!andere) throw new Error("Der Katalog bietet nur ein gutes Modell, der Test braucht zwei");

  await gut.selectOption(andere);
  await page.getByRole("button", { name: de["modelle.speichern"], exact: true }).click();

  await expect(page.getByText(de["modelle.gespeichert"])).toBeVisible();
  await page.reload();
  await expect(gut).toHaveValue(andere);
});

test("eine andere Person sieht die Seite nicht", async ({ person: { page } }) => {
  await expect(page.getByRole("link", { name: de["modelle.link"] })).toHaveCount(0);

  const antwort = await page.goto("/admin");

  expect(antwort?.status()).toBe(403);
  await expect(page.getByRole("heading", { name: de["modelle.titel"] })).toHaveCount(0);
  await expect(page.getByRole("button", { name: de["modelle.speichern"], exact: true })).toHaveCount(0);
});

test("ohne Anmeldung zeigt /admin die Anmeldung", async ({ page }) => {
  await page.goto("/admin");

  await expect(page.getByRole("heading", { name: de["login.titel"] })).toBeVisible();
  await expect(page.getByRole("button", { name: de["modelle.speichern"], exact: true })).toHaveCount(0);
});

// Ticket 70: Schlüssel je Anbieter im Browser eintragen und löschen. Die Seite zeigt nur die letzten vier Zeichen.
test("der Administrator trägt einen Schlüssel ein, sieht nur dessen Ende und löscht ihn wieder", async ({ auth, person: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  const mistral = page.getByRole("form", { name: "mistral" });
  const schluessel = "mistral-browser-test-wxyz";
  page.on("dialog", (dialog) => void dialog.accept());
  await expect(mistral.getByText(de["modelle.schluessel.keiner"])).toBeVisible();

  await mistral.getByLabel(de["modelle.schluessel.neu"].replace("{anbieter}", "mistral")).fill(schluessel);
  await mistral.getByRole("button", { name: de["modelle.schluessel.speichern"] }).click();

  await expect(mistral.getByText(de["modelle.schluessel.gespeichert"].replace("{endung}", "wxyz"))).toBeVisible();
  await page.reload();
  await expect(mistral.getByText(de["modelle.schluessel.gespeichert"].replace("{endung}", "wxyz"))).toBeVisible();
  await expect(page.locator("body")).not.toContainText(schluessel);
  const anbieter = page.getByRole("group", { name: de["modelle.gut"] }).getByRole("combobox", { name: de["modelle.anbieter"] });
  await expect(anbieter.locator("option", { hasText: "mistral" })).toHaveCount(1);

  await mistral.getByRole("button", { name: de["modelle.schluessel.loeschen"] }).click();

  await expect(mistral.getByText(de["modelle.schluessel.keiner"])).toBeVisible();
  await expect(anbieter.locator("option", { hasText: "mistral" })).toHaveCount(0);
});
