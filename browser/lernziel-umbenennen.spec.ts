import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 224: Die Person ändert in der Lernzielliste der Themenseite Wortlaut und "Daran erkennst du es" an Ort und
// Stelle. Ausnahme vom Mockup, entschieden am 16.12.2026 vom Nutzer.

test("Wortlaut und Daran erkennst du es an Ort und Stelle ändern, Stand und Plan bleiben", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  const { id } = (await thema.json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, {
    headers: kopf,
    data: { lernziele: [{ wortlaut: "Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();

  const zeile = page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem");
  await zeile.getByRole("checkbox", { name: de["lernziele.kann_ich"] }).click();
  await expect(zeile).toContainText(de["stand.selbst"]);

  // Abbrechen lässt alles, wie es war.
  await zeile.getByRole("button", { name: de["lernziele.bearbeiten"] }).click();
  await zeile.getByRole("textbox", { name: de["lernziele.spalte.lernziel"] }).fill("etwas anderes");
  await zeile.getByRole("button", { name: de["karten.abbrechen"] }).click();
  await expect(zeile).toContainText("Ursachen nennen");

  await zeile.getByRole("button", { name: de["lernziele.bearbeiten"] }).click();
  const wortlaut = zeile.getByRole("textbox", { name: de["lernziele.spalte.lernziel"] });
  await expect(wortlaut).toHaveValue("Ursachen nennen");
  await wortlaut.fill("Die drei häufigsten Ursachen der Herzinsuffizienz nennen");
  await zeile.getByRole("textbox", { name: de["lernziele.erkennbar_feld"] }).fill("nennt KHK, Hypertonie und Klappenfehler");
  await zeile.getByRole("button", { name: de["karten.speichern"] }).click();

  await expect(zeile).toContainText("Die drei häufigsten Ursachen der Herzinsuffizienz nennen");
  await expect(zeile).toContainText("nennt KHK, Hypertonie und Klappenfehler");
  await expect(zeile).toContainText(de["stand.selbst"]);
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  await expect(page.getByRole("group", { name: de["lernziele.plan"] }).getByText("Die drei häufigsten Ursachen")).toBeVisible();

  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  const neu = page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem");
  await expect(neu).toContainText("Die drei häufigsten Ursachen der Herzinsuffizienz nennen");
  await expect(neu).toContainText(de["stand.selbst"]);
});
