import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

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

test("beim ersten Start begrüsst Turny mit dem Prototyp-Hinweis, nicht mit dem Satz zum Mockup", async ({ neuePerson: { page } }) => {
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
  await expect(hinweis).toContainText(/1 von \d+/);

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

// Ticket 563, entschieden am 27.12.2026 vom Gründer: Der Erklärfilm steht in der Begrüssung, startet auf Klick und führt
// zur Demo weiter. Playwright kennt Vollbild im Fenster ohne Oberfläche, `fullscreenElement` stimmt darum.
test("Der Erklärfilm läuft erst nach Klick, behält im Vollbild seine Stelle und führt am Ende zur Demo", async ({ neuePerson: { page } }) => {
  const dialog = begruessung(page);
  const film = dialog.getByRole("region", { name: de["film.titel"] });
  await expect(film.getByRole("slider")).toHaveCount(0);
  await film.getByRole("button", { name: de["film.titel"] }).click();
  const zeit = film.getByRole("slider", { name: de["film.zeit"] });
  const stelle = async () => Number(await zeit.inputValue());
  await expect(film).toContainText("Bekannt heisst nicht gekonnt");
  await expect.poll(stelle).toBeGreaterThan(0.5);
  await expect(dialog.getByRole("button", { name: de["begruessung.starten"] })).toBeInViewport({ ratio: 1 });

  await zeit.fill("101");
  await expect(film).toContainText("was du lernen willst");
  await film.getByRole("button", { name: de["film.vollbild"] }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await film.getByRole("button", { name: de["film.vollbild_aus"] }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(false);
  const danach = await stelle();
  expect(danach).toBeGreaterThanOrEqual(101);
  expect(danach).toBeLessThan(114);

  // Nach dem Ende verlässt der Film das Vollbild, "Demo starten" ist hervorgehoben.
  await film.getByRole("button", { name: de["film.vollbild"] }).click();
  await zeit.fill(String(Number(await zeit.getAttribute("max")) - 1));
  const starten = dialog.getByRole("button", { name: de["begruessung.starten"] });
  await expect(starten).toBeFocused();
  await expect(dialog.getByRole("button", { name: de["ablauf.ansehen_alle"] })).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(false);
  await Promise.all([gespeichert(page), starten.click()]);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("dialog", { name: de["demo.titel"] })).toContainText(de["demo.start.titel"]);
});

test("Ohne Vollbild im Browser füllt der Film das Fenster, Escape führt zurück und schliesst die Einstellungen nicht", async ({ person: { page } }) => {
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", { value: undefined });
  });
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();
  const film = fenster.getByRole("region", { name: de["film.titel"] });
  await film.getByRole("button", { name: de["film.titel"] }).click();
  const breite = async () => (await film.boundingBox())?.width ?? 0;
  const vorher = await breite();
  await film.getByRole("button", { name: de["film.vollbild"] }).click();
  expect(await film.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });
  await page.keyboard.press("Escape");
  await expect.poll(breite).toBe(vorher);
  await expect(film.getByRole("slider")).toBeVisible();
});
