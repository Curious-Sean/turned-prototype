import type { Page } from "@playwright/test";
import { de, expect, test } from "./fixtures";

// Ticket 41, entschieden vom Gründer am 14.12.2026: Beim ersten Login begrüsst Turny die Person wie im Mockup, mit dem
// Prototyp-Hinweis statt "Diese Website ist ein Mockup". Der Server merkt sich "gesehen", Schliessen zählt als gesehen.
// "Demo ansehen" entfällt seit Ticket 315.

function begruessung(page: Page) {
  return page.getByRole("dialog", { name: "Begrüssung" });
}

/** Wartet, bis der Server "gesehen" gespeichert hat, damit ein Neuladen die Anfrage nicht abbricht. */
function gespeichert(page: Page) {
  return page.waitForResponse((r) => new URL(r.url()).pathname === "/api/ich" && r.request().method() === "PATCH" && r.ok());
}

test("beim ersten Login begrüsst Turny mit dem Prototyp-Hinweis, nicht mit dem Satz zum Mockup", async ({ neuePerson: { page } }) => {
  const dialog = begruessung(page);
  await expect(dialog).toContainText(de["begruessung.turny"]);
  await expect(dialog).toContainText(
    "Turned ist ein Prototyp im Test: Turny ist eine KI und kann sich irren. Prüf die Belege und melde Fehler über 'Feedback' im Menü.",
  );
  await expect(dialog).not.toContainText("Mockup");
});

test("Schliessen zählt als gesehen", async ({ neuePerson: { page } }) => {
  await Promise.all([gespeichert(page), begruessung(page).getByRole("button", { name: "Schliessen" }).click()]);
  await expect(begruessung(page)).toBeHidden();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(begruessung(page)).toBeHidden();
});

// Ticket 315, entschieden vom Gründer am 21.12.2026: statt der Tour ein Hinweis pro Stelle beim ersten Anblick. Er dunkelt
// den Rest ab, fängt Klicks daneben ab und erscheint nach "Verstanden" nicht mehr, auch nicht nach dem Neuladen.
// Ticket 493, entschieden am 25.12.2026 vom Gründer: "Selbst umschauen" lässt die Hinweise an.
test("Selbst umschauen schliesst die Begrüssung, danach zeigt ein Hinweis auf „Neue Session“ und sperrt Klicks daneben", async ({ neuePerson: { page } }) => {
  await expect(begruessung(page)).toContainText(de["begruessung.spaeter"]);
  await Promise.all([gespeichert(page), begruessung(page).getByRole("button", { name: de["begruessung.selbst"] }).click()]);
  const hinweis = page.getByRole("dialog", { name: de["hinweis.thema.titel"] });
  await expect(hinweis).toContainText(de["hinweis.thema.text"]);
  // Ticket 322: Die Karte zeigt, wie viele Hinweise es gibt.
  await expect(hinweis).toContainText("1 von 13");

  // Ein Klick neben die Stelle bewirkt nichts: Das Plus der Kopfleiste öffnet kein Menü.
  await page.getByRole("button", { name: de["kopf.neu"], exact: true }).click();
  await expect(page.getByRole("menu")).toBeHidden();

  await hinweis.getByRole("button", { name: de["hinweis.verstanden"] }).click();
  await expect(hinweis).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(hinweis).toBeHidden();
});

test("Hinweise ausschalten auf der Karte schaltet alle Hinweise ab", async ({ neuePerson: { page } }) => {
  await Promise.all([gespeichert(page), begruessung(page).getByRole("button", { name: de["begruessung.selbst"] }).click()]);
  const hinweis = page.getByRole("dialog", { name: de["hinweis.thema.titel"] });
  await hinweis.getByRole("button", { name: de["hinweis.ausschalten"] }).click();
  await expect(hinweis).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(hinweis).toBeHidden();
});
