import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 59: Text und Transkripte haben Seiten wie Word beim Drucken auf A4. Die Seiten hängen nicht von Bildschirm
// oder Fensterbreite ab. Beim eigenen Stempelformat wählt die Person, wo der Stempel steht.

/** Themenseite öffnen und den Dialog "Dokument hinzufügen" mit der Datei füllen, Häkchen gesetzt. */
async function dialogMitDatei(page: Page, datei: { name: string; mimeType: string; buffer: Buffer }) {
  await themaVorbereiten(page, "Kardiologie");
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(datei);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  return dialog;
}

/** Text und Breite jeder Seite in der Textansicht. */
async function seitenLesen(page: Page) {
  const seiten = page.locator("article[data-seite]");
  await expect(seiten.first()).toBeVisible();
  const liste: { text: string; breite: number }[] = [];
  for (const s of await seiten.all()) {
    const absatz = s.locator("p");
    liste.push({ text: await absatz.innerText(), breite: (await absatz.boundingBox())?.width ?? 0 });
  }
  return liste;
}

test("dasselbe Dokument hat in einem breiten und einem schmalen Fenster dieselben Seiten", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const zeilen = Array.from({ length: 100 }, (_, i) => `Zeile ${String(i + 1)} über die Herzinsuffizienz und ihre Therapie`);
  const dialog = await dialogMitDatei(page, { name: "notizen.txt", mimeType: "text/plain", buffer: Buffer.from(zeilen.join("\n")) });
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  await expect(dialog).toBeHidden();
  const name = page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: "notizen.txt" });
  await expect(name).toBeVisible({ timeout: 15_000 });
  await name.click();
  await expect(page.getByRole("heading", { level: 1, name: "notizen.txt" })).toBeVisible();

  const breit = await seitenLesen(page);
  await page.setViewportSize({ width: 600, height: 900 });
  const schmal = await seitenLesen(page);

  expect(breit.map((s) => s.text.split("\n")[0])).toEqual(["Zeile 1 über die Herzinsuffizienz und ihre Therapie", expect.stringMatching(/^Zeile 4\d /), expect.stringMatching(/^Zeile 9\d /)]);
  expect(schmal).toEqual(breit);
});

test("beim eigenen Format wählt die Person, wo der Stempel steht, vorgewählt ist der Zeilenanfang", async ({ person: { page } }) => {
  const datei = "Sprecher 1 (00:12:30): Text\nTermin um 14:30 im Hörsaal";
  const dialog = await dialogMitDatei(page, { name: "gespraech.txt", mimeType: "text/plain", buffer: Buffer.from(datei) });
  await dialog.getByRole("checkbox", { name: de["upload.transkript"] }).check();
  const position = dialog.getByRole("combobox", { name: de["upload.zeitstempel_position"] });
  await expect(position).toHaveCount(0);

  await dialog.getByRole("combobox", { name: de["upload.zeitstempelformat"] }).selectOption("eigen");
  await expect(position).toHaveValue("zeilenanfang");
  await dialog.getByRole("textbox", { name: de["upload.zeitstempel_beispiel"] }).fill("(00:12:30)");
  await position.selectOption("irgendwo");
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  await expect(dialog).toBeHidden();
  const name = page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: "gespraech.txt" });
  await expect(name).toBeVisible({ timeout: 15_000 });
  await name.click();

  await expect(page.getByRole("link", { name: "00:12:30" })).toBeVisible();
  await expect(page.locator('[data-zeitmarke="00:12:30"]')).toContainText("Sprecher 1: Text");
});
