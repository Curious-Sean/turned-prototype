import type { Locator, Page } from "@playwright/test";
import { expect, hochladenBisBereit, leisteOeffnen, test } from "./fixtures";

// Ticket 565: Der Pfeil zurück steht im Kästchen links vom Titel. Am Handy bricht der Titel daneben um, der Pfeil
// bleibt oben links.

const THEMA = "Herzinsuffizienz und ihre Folgen im hohen Alter";
const DATEI = "Vorlesung_Kardiologie_Herzinsuffizienz_Diagnostik_und_Therapie_2026.txt";

async function pfeilObenLinks(page: Page, pfeil: Locator, titel: string) {
  const text = page.getByRole("heading", { level: 1, name: titel });
  await expect(text).toBeVisible();
  const p = await pfeil.boundingBox();
  const t = await text.boundingBox();
  if (!p || !t) throw new Error("Pfeil oder Titel fehlt");
  // Der Titel ist mehrzeilig, steht rechts vom Pfeil und beginnt auf dessen Höhe, ohne aus dem Bild zu ragen.
  expect(t.height).toBeGreaterThan(p.height * 1.5);
  expect(t.x).toBeGreaterThanOrEqual(p.x + p.width);
  expect(Math.abs(t.y - p.y)).toBeLessThan(10);
  expect(t.x + t.width).toBeLessThanOrEqual(360);
}

test("am Handy bleibt der Pfeil neben einem langen Titel oben links und führt zurück", async ({ person: { page }, baseURL }) => {
  const thema = await page.request.post("/api/themen", { headers: { origin: baseURL ?? "" }, data: { name: THEMA } });
  const { id } = (await thema.json()) as { id: string };
  await hochladenBisBereit(page, `/api/themen/${id}/dokumente`, {
    name: DATEI,
    mimeType: "text/plain",
    buffer: Buffer.from("Die Nachlast ist der Widerstand, gegen den das Herz sein Blut auswirft."),
  });
  await page.setViewportSize({ width: 360, height: 760 });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: THEMA, exact: true }).click();
  const zurUebersicht = page.getByRole("button", { name: "Zurück zur Übersicht", exact: true });
  await pfeilObenLinks(page, zurUebersicht, THEMA);

  await page.getByRole("main").getByRole("button", { name: DATEI }).first().click();
  const zumThema = page.getByRole("button", { name: "Zurück zum Thema", exact: true });
  await pfeilObenLinks(page, zumThema, DATEI);
  await zumThema.click();
  await expect(page.getByRole("heading", { level: 1, name: THEMA })).toBeVisible();
  await zurUebersicht.click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
});
