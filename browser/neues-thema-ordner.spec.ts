import { de, expect, leisteOeffnen, test } from "./fixtures";

test("Neues Thema ohne Dokument: Ordner im Dropdown anlegen, langer Name bleibt speicherbar (Ticket 590)", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  const name = dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true });
  await name.pressSequentially("Herzinsuffizienz im Alter und ihre Ursachen in der Praxis");
  await expect(dialog.getByText(de["leiste.name_max"].replace("{n}", "50"))).toBeVisible();

  const wahl = dialog.getByRole("combobox", { name: de["neues_thema.ordner"] });
  await wahl.selectOption({ label: de["neues_thema.neuer_ordner"] });
  await dialog.getByRole("textbox", { name: de["leiste.ordnername"] }).fill("Innere Medizin");
  await dialog.getByRole("button", { name: de["leiste.ordner_anlegen"], exact: true }).click();
  await expect(wahl.locator("option:checked")).toHaveText("Innere Medizin");

  for (let i = 0; i < 3; i++) await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await expect(dialog.getByRole("button", { name: de["lernziele.dokument_hochladen"] })).toBeVisible();
  await dialog.getByRole("button", { name: de["neues_thema.schliessen"] }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Herzinsuffizienz im Alter" })).toBeVisible();
  await expect((await leisteOeffnen(page)).getByText("Innere Medizin")).toBeVisible();
});
