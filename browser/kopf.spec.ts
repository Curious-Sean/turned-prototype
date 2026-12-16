import { de, expect, test } from "./fixtures";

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
