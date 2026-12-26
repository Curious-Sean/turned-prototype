import type { Page } from "@playwright/test";
import { en } from "../src/shared/woerterbuch/en";
import { de, expect, leisteOeffnen, sessionMitAntwort, test, themaVorbereiten } from "./fixtures";

// Ticket 232: Knöpfe tragen Icons wie im Mockup. Ein Knopf, der nur ein Icon zeigt, trägt seinen Namen als Tooltip und
// für Bildschirmleser. Die Icons liegen in der App.

/** Jeder sichtbare Knopf ohne Buchstaben und Ziffern hat einen Namen für Bildschirmleser und einen Tooltip. */
async function iconKnoepfeBenannt(page: Page) {
  const ohneNamen = await page.locator("button:visible").evaluateAll((knoepfe) =>
    knoepfe
      .filter((k) => !/[\p{L}\p{N}]/u.test((k as HTMLElement).innerText))
      .filter((k) => !k.getAttribute("aria-label")?.trim() || !k.getAttribute("title")?.trim())
      .map((k) => k.outerHTML.slice(0, 160)),
  );
  expect(ohneNamen).toEqual([]);
}

async function englisch(page: Page) {
  const antwort = await page.request.patch("/api/ich", {
    headers: { origin: new URL(page.url()).origin },
    data: { sprache: "en" },
  });
  expect(antwort.ok()).toBe(true);
}

// Ticket 335: "Session anpassen" zeigt seither Text neben dem Icon. Nur Löschen bleibt ein reines Icon.
test("Löschen zeigt in der Session nur sein Icon, mit Namen in Deutsch und Englisch", async ({
  person: { page },
}) => {
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");
  for (const [w, sprache] of [[de, "de"], [en, "en"]] as const) {
    if (sprache === "en") {
      await englisch(page);
      await page.reload();
      await page.getByRole("button", { name: en["kopf.menue"], exact: true }).click();
      await page.getByRole("navigation").getByRole("button", { name: "Nachlast" }).first().click();
    }
    const knopf = page.getByRole("button", { name: w["loeschen"], exact: true });
    await expect(knopf).toHaveAttribute("title", w["loeschen"]);
    await expect(knopf).toHaveText("");
    await iconKnoepfeBenannt(page);
  }
});

test("Knöpfe nur mit Icon tragen auf Übersicht, Seitenleiste und Themenseite Namen und Tooltip", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await iconKnoepfeBenannt(page);
  const leiste = await leisteOeffnen(page);
  await iconKnoepfeBenannt(page);
  await leiste.getByText("Kardiologie").first().click();
  await expect(page.getByRole("heading", { name: "Kardiologie", level: 1 })).toBeVisible();
  await iconKnoepfeBenannt(page);
});

test("Die App lädt keine Datei von einem fremden Server, auch keine Schrift für Icons", async ({ person: { page } }) => {
  const fremd: string[] = [];
  page.on("request", (anfrage) => {
    const url = new URL(anfrage.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    if (url.origin !== new URL(page.url()).origin) fremd.push(anfrage.url());
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await leisteOeffnen(page);
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe("loaded");
  expect(fremd).toEqual([]);
});
