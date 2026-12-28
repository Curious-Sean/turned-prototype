import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 564, entschieden am 27.12.2026 vom Gründer: Hinweise zum Glücksrad und zu den beiden Suchfeldern
// (04-oberflaeche.md, "Demo und Hinweise").

const ANDERE = ["thema", "lernziele", "plan", "session", "antwort", "beleg", "abschliessen", "wiederholen", "gross", "filter", "termin", "ordner", "elearning"];

/** Hinweise an, alle ausser denen aus Ticket 564 schon gesehen. Die Fixture schaltet sie bei jedem Laden ab. */
async function nurNeueHinweise(page: Page) {
  await page.addInitScript((ids) => {
    localStorage.removeItem("turned-hinweise-aus");
    if (sessionStorage.getItem("hinweise-564") !== null) return;
    sessionStorage.setItem("hinweise-564", "1");
    localStorage.setItem("turned-hinweise", JSON.stringify(ids));
  }, ANDERE);
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
}

const karte = (page: Page, id: string) => page.getByRole("dialog", { name: de[`hinweis.${id}.titel` as keyof typeof de], exact: true });

test("das Glücksrad erklärt sich erst mit der ersten Socke, und nur einmal", async ({ person: { page } }) => {
  await nurNeueHinweise(page);
  await page.waitForTimeout(1500);
  await expect(karte(page, "gluecksrad")).toHaveCount(0);

  expect((await page.request.post("/api/strickstueck", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" } })).status()).toBe(204);
  await page.reload();
  await expect(karte(page, "gluecksrad")).toContainText(de["hinweis.gluecksrad.text"]);
  await karte(page, "gluecksrad").getByRole("button", { name: de["hinweis.verstanden"] }).click();

  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(karte(page, "gluecksrad")).toHaveCount(0);
});

test("der erste Klick in jedes Suchfeld zeigt seinen Hinweis, getippt wird ohne weiteren Klick", async ({ person: { page } }) => {
  await nurNeueHinweise(page);

  const uebersicht = page.getByRole("searchbox", { name: de["lernsuche.feld"] });
  await uebersicht.click();
  await expect(karte(page, "lernsuche")).toBeVisible();
  await page.keyboard.type("Kruste");
  await expect(uebersicht).toHaveValue("Kruste");
  await page.keyboard.press("Escape");
  await expect(karte(page, "lernsuche")).toHaveCount(0);

  const leiste = (await leisteOeffnen(page)).getByRole("searchbox", { name: de["leiste.suche"] });
  await leiste.click();
  await expect(karte(page, "suche")).toBeVisible();
  // Die Karte liegt nicht über dem Feld.
  const [feld, k] = [await leiste.boundingBox(), await karte(page, "suche").boundingBox()];
  const ueber = feld && k && k.x < feld.x + feld.width && k.x + k.width > feld.x && k.y < feld.y + feld.height && k.y + k.height > feld.y;
  expect(ueber).toBe(false);
  await page.keyboard.type("105");
  await expect(leiste).toHaveValue("105");
});
