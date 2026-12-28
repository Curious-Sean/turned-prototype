import type { Page } from "@playwright/test";
import { ABLAEUFE } from "../src/web/Ablaeufe";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 580: die Abläufe, ein kurzer Film je Wunsch der lernenden Person.

const spulen = async (page: Page) => {
  const zeit = page.getByRole("slider", { name: de["film.zeit"] });
  const ende = Number(await zeit.getAttribute("max"));
  await zeit.fill(String(ende - 1));
  return ende;
};

test("Die Hilfe listet die Abläufe, jeder startet direkt, dauert höchstens gut eine Minute und ruft nichts Fremdes auf", async ({ person: { page } }) => {
  const fremd: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(page.url()).origin) fremd.push(r.url());
  });
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  await page.getByRole("dialog", { name: de["einstellungen.titel"] }).getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();
  await page.getByRole("list", { name: de["ablauf.titel"] }).getByRole("button", { name: de["ablauf.pruefung"] }).click();
  for (const [i, id] of ABLAEUFE.entries()) {
    const fenster = page.getByRole("dialog", { name: de[`ablauf.${id}`] });
    await expect(fenster.getByRole("slider")).toBeVisible();
    expect(await spulen(page), id).toBeLessThanOrEqual(70);
    const weiter = fenster.getByRole("button", { name: de["ablauf.naechster"] });
    if (i < ABLAEUFE.length - 1) await weiter.click();
    else await expect(weiter).toHaveCount(0);
  }
  await page.getByRole("button", { name: de["ablauf.alle"] }).click();
  await expect(page.getByRole("dialog", { name: de["ablauf.titel"], exact: true }).getByRole("listitem")).toHaveCount(ABLAEUFE.length);
  expect(fremd).toEqual([]);
});

test("„Ablauf ansehen“ im Hinweis startet das passende Kapitel, danach steht der Hinweis noch da", async ({ neuePerson: { page } }) => {
  await page.getByRole("dialog", { name: "Begrüssung" }).getByRole("button", { name: de["begruessung.selbst"] }).click();
  const hinweis = page.getByRole("dialog", { name: de["hinweis.thema.titel"] });
  await hinweis.getByRole("button", { name: de["ablauf.ansehen"] }).click();
  const fenster = page.getByRole("dialog", { name: de["ablauf.pruefung"] });
  await expect(fenster.getByRole("slider")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fenster).toBeHidden();
  await expect(hinweis).toBeVisible();
});
