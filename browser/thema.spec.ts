import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

test("Thema mit Rahmen und Hintergrund anlegen, nach Neuladen sichtbar", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });

  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Kardiologie");
  await dialog.getByRole("radio", { name: de["neues_thema.zweck.pruefung"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();

  // Schritt 2: Ohne Hintergrund steht gleich die Eingabe da.
  await dialog.getByRole("textbox", { name: de["hintergrund.titel"], exact: true }).fill("Medizin, 5. Semester");
  await dialog.getByRole("button", { name: de["hintergrund.fertig"] }).click();
  await expect(dialog.getByText("Medizin, 5. Semester")).toBeVisible();
  await dialog.getByRole("textbox", { name: de["rahmen.setting"] }).fill("mündliche Prüfung, 15 Min");
  // Ticket 87: Weglassen, Tiefenfilter und Materialtreue stehen nur in "Neue Session" und "Anpassen".
  for (const feld of [de["rahmen.weglassen"], de["rahmen.tiefenfilter"]]) await expect(dialog.getByRole("textbox", { name: feld })).toHaveCount(0);
  await expect(dialog.getByRole("radiogroup", { name: de["rahmen.materialtreue"] })).toHaveCount(0);
  // Schritt 3 Material ist optional, Schritt 4 Lernziele auch.
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await expect(dialog.getByText(de["lernziele.ohne_material"])).toBeVisible();
  await dialog.getByRole("button", { name: de["neues_thema.anlegen"] }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText(de["neues_thema.angelegt"]);
  await expect(page.getByRole("heading", { level: 1, name: "Kardiologie" })).toBeVisible();

  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kardiologie" })).toBeVisible();
  await page.getByRole("button", { name: de["rahmen.aendern"] }).click();
  await expect(page.getByRole("textbox", { name: de["rahmen.setting"] })).toHaveValue("mündliche Prüfung, 15 Min");
  await expect(page.getByRole("textbox", { name: de["rahmen.exaktWerte"] })).toBeVisible();
  for (const feld of [de["rahmen.weglassen"], de["rahmen.tiefenfilter"]]) await expect(page.getByRole("textbox", { name: feld })).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: de["rahmen.materialtreue"] })).toHaveCount(0);
  await expect(page.getByText("Medizin, 5. Semester")).toBeVisible();
});

test("Rahmen auf der Themenseite speichert beim Verlassen des Felds", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Statistik");
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Statistik", exact: true }).click();
  await page.getByRole("button", { name: de["rahmen.aendern"] }).click();

  const setting = page.getByRole("textbox", { name: de["rahmen.setting"] });
  await setting.fill("schriftliche Prüfung");
  await setting.press("Tab");
  await expect(page.getByRole("status")).toHaveText(de["rahmen.gespeichert"]);

  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Statistik", exact: true }).click();
  await page.getByRole("button", { name: de["rahmen.aendern"] }).click();
  await expect(page.getByRole("textbox", { name: de["rahmen.setting"] })).toHaveValue("schriftliche Prüfung");
});

// Ticket 681, entschieden am 29.12.2026 vom Gründer: Beispiel-PDFs auch ohne Demo, dort nicht vorgewählt.
test("Neues Thema bietet die Beispiel-PDFs auch ohne Demo an, ihre Lernziele liegen bei", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"] }).fill("Brot");
  const weiter = dialog.getByRole("button", { name: de["neues_thema.weiter"] });
  await weiter.click();
  await weiter.click();
  const beispiele = dialog.getByRole("checkbox", { name: de["probe.waehlen"] });
  await expect(beispiele).not.toBeChecked();
  await beispiele.check();
  await weiter.click();
  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();
  await expect(dialog.getByText("Erklären, warum Brot austrocknet oder schimmelt.")).toBeVisible();
});
