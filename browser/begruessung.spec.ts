import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Ticket 41, entschieden vom Gründer am 14.12.2026: Beim ersten Login begrüsst Turny die Person wie im Mockup, mit dem
// Prototyp-Hinweis statt "Diese Website ist ein Mockup" und dem Knopf "Demo ansehen". Er öffnet das Mockup als eigene
// Seite. Der Server merkt sich "gesehen", Schliessen zählt als gesehen.

function begruessung(page: Page) {
  return page.getByRole("dialog", { name: "Begrüssung" });
}

/** Wartet, bis der Server "gesehen" gespeichert hat, damit ein Neuladen die Anfrage nicht abbricht. */
function gespeichert(page: Page) {
  return page.waitForResponse((r) => new URL(r.url()).pathname === "/api/ich" && r.request().method() === "PATCH" && r.ok());
}

test("beim ersten Login begrüsst Turny mit dem Prototyp-Hinweis, nicht mit dem Satz zum Mockup", async ({ neuePerson: { page } }) => {
  const dialog = begruessung(page);
  await expect(dialog).toContainText("Hallo, ich bin Turny, dein Lernbegleiter. Möchtest du eine kurze Tour?");
  await expect(dialog).toContainText(
    "Turned ist ein Prototyp im Test: Turny ist eine KI und kann sich irren. Prüf die Belege und melde Fehler über 'Feedback' im Menü.",
  );
  await expect(dialog).not.toContainText("Mockup");
});

test("Demo ansehen öffnet das Mockup als eigene Seite, danach erscheint die Begrüssung nicht mehr", async ({ neuePerson: { page } }) => {
  const [demo] = await Promise.all([page.waitForEvent("popup"), gespeichert(page), begruessung(page).getByRole("link", { name: "Demo ansehen" }).click()]);
  await demo.waitForLoadState();
  expect(new URL(demo.url()).pathname).toBe("/demo/");
  await expect(demo).toHaveTitle("Turned · Prototyp");
  await expect(begruessung(page)).toBeHidden();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(begruessung(page)).toBeHidden();
});

test("Schliessen zählt als gesehen", async ({ neuePerson: { page } }) => {
  await Promise.all([gespeichert(page), begruessung(page).getByRole("button", { name: "Schliessen" }).click()]);
  await expect(begruessung(page)).toBeHidden();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(begruessung(page)).toBeHidden();
});
