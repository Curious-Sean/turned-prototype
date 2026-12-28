import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 551: Auf der Themenseite ist ein langer Wortlaut gekürzt und "Daran erkennst du es" zugeklappt.

test("ein Lernziel klappt mit Maus und Tastatur auf und zu", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  const { id } = (await thema.json()) as { id: string };
  const wortlaut = `die Ursachen der Herzinsuffizienz ${"nach Häufigkeit, Alter und Vorerkrankung ".repeat(6)}ordnen`;
  await page.request.post(`/api/themen/${id}/lernziele`, {
    headers: kopf,
    data: { lernziele: [{ wortlaut, denkstufe: "remember", erkennbarAn: "Du nennst drei.", grundlagen: [] }] },
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();

  const zeile = page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem");
  const klappe = zeile.getByRole("button", { name: wortlaut });
  const erkennbar = zeile.getByText("Du nennst drei.");
  await expect(klappe).toBeVisible();
  await expect(erkennbar).toBeHidden();
  const gekuerzt = (await klappe.boundingBox())?.height ?? 0;

  await klappe.click();
  await expect(erkennbar).toBeVisible();
  expect((await klappe.boundingBox())?.height).toBeGreaterThan(gekuerzt);

  await klappe.press("Enter");
  await expect(erkennbar).toBeHidden();
  await klappe.press("Space");
  await expect(erkennbar).toBeVisible();
});
