import type { Locator } from "@playwright/test";
import { administratorMachen } from "../src/server/konto";
import { de, expect, leiste, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

test("Kopf-+ öffnet Neue Session und Neues Thema", async ({ person: { page } }) => {
  const plus = page.getByRole("button", { name: de["kopf.neu"] });
  await plus.click();
  const menue = page.getByRole("menu");
  await menue.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const session = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await expect(session).toBeVisible();
  await session.getByRole("button", { name: de["neue_session.abbrechen"] }).click();
  await plus.click();
  await menue.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  await expect(page.getByRole("dialog", { name: de["neues_thema.titel"] })).toBeVisible();
  await expect(menue).toBeHidden();
});

test("der Suchknopf im Kopf öffnet die Suche im Vollbild, das Suchfeld ist bereit zum Tippen (Ticket 248)", async ({ person: { page } }) => {
  await page.getByRole("banner").getByRole("button", { name: de["kopf.suche"], exact: true }).click();
  const nav = leiste(page);
  await expect(nav.getByRole("button", { name: de["leiste.suche.klein"] })).toBeVisible();
  await expect(nav.getByRole("tab")).toHaveCount(0);
  await expect(nav.getByRole("searchbox", { name: de["leiste.suche"] })).toBeFocused();
  await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();

  // Über das Menü öffnet danach wieder die schmale Leiste mit den Reitern.
  await expect((await leisteOeffnen(page)).getByRole("tab", { name: de["leiste.reiter.ordner"] })).toBeVisible();
});

/** Ticket 285: Bilder für den Nutzer neben dem Mockup, nur wenn `TURNED_BILDER_285` gesetzt ist. */
const BILDER_285 = process.env.TURNED_BILDER_285;

test("das Logo steht im Kopf, in der Seitenleiste und auf breitem Bildschirm am linken Rand (Ticket 285)", async ({ person: { page } }) => {
  const geladen = (bild: Locator) => bild.evaluate((b: HTMLImageElement) => b.complete && b.naturalWidth > 0);
  const imKopf = page.getByRole("banner").locator("img.logo");
  await expect(imKopf).toBeVisible();
  expect(await geladen(imKopf)).toBe(true);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator("img.logo-rand")).toBeVisible();
  if (BILDER_285) await page.screenshot({ path: `${BILDER_285}/app-uebersicht.png` });
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(page.locator("img.logo-rand")).toBeHidden();

  await expect((await leisteOeffnen(page)).locator("img.logo")).toBeVisible();
  if (BILDER_285) {
    await page.screenshot({ path: `${BILDER_285}/app-seitenleiste.png` });
    const mockup = await page.context().newPage();
    await mockup.setViewportSize({ width: 1280, height: 800 });
    await mockup.goto("file:///workspace/turned/Turned%20Mockup/index.html");
    await mockup.waitForTimeout(4000);
    await mockup.screenshot({ path: `${BILDER_285}/mockup-uebersicht.png` });
    await mockup.close();
  }
});

test("der Browser-Tab zeigt das Logo, schon auf der Anmeldeseite (Ticket 296)", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="icon"]').getAttribute("href");
  expect(href).toBeTruthy();
  const antwort = await page.request.get(href ?? "");
  expect(antwort.ok()).toBe(true);
  expect(antwort.headers()["content-type"]).toContain("image/png");
});

test("am Handy stehen alle Symbole der Kopfleiste ganz im Bild, auch für den Administrator mit offenem Thema und laufendem Pomodoro (Ticket 465)", async ({
  auth,
  person: { page, benutzername },
}) => {
  await administratorMachen(auth, benutzername);
  await page.reload();
  await themaVorbereiten(page, "Kardiologie");
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  const kopf = page.locator("header.kopf");
  await expect(kopf.locator(".rad-knopf")).toHaveCount(0);
  await expect(kopf.getByRole("link", { name: de["modelle.link"] })).toBeVisible();
  await kopf.locator(".pomodoro-knopf").click();
  await expect(kopf.getByRole("timer")).toBeVisible();
  for (const breite of [390, 360]) {
    await page.setViewportSize({ width: breite, height: 800 });
    await expect(kopf.locator(".reiter")).toBeHidden();
    const rechts = await kopf.locator("button:visible, a:visible").evaluateAll((alle) => alle.map((e) => e.getBoundingClientRect().right));
    expect(Math.max(...rechts)).toBeLessThanOrEqual(breite);
    await page.screenshot({ path: `browser/ergebnisse/bilder-465/thema-${String(breite)}.png` });
  }
});
