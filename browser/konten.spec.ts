import { administratorMachen } from "../src/server/konto";
import { de, expect, test } from "./fixtures";

// Ticket 540: Konten in der Verwaltung, vom Anlegen bis zum Login der neuen Person.

test("der Administrator legt ein Konto an, setzt das Passwort zurück und sperrt es", async ({ auth, browser, person: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  await page.getByRole("button", { name: de["modelle.menue.konten"] }).click();
  const name = `neu_${String(Date.now())}`;
  const formular = page.getByRole("form", { name: de["konten.anlegen"] });
  await formular.getByLabel(de["login.benutzername"]).fill(name);
  await formular.getByRole("button", { name: de["konten.anlegen"] }).click();
  const startpasswort = page.locator(".konten-startpasswort");
  await expect(startpasswort).toBeVisible();
  const erstes = await startpasswort.textContent();

  // Die eigene Zeile hat keine Knöpfe.
  await expect(page.getByRole("group", { name: benutzername, exact: true })).toHaveCount(0);
  const knoepfe = page.getByRole("group", { name, exact: true });
  await knoepfe.getByRole("button", { name: de["konten.zuruecksetzen"] }).click();
  await page.getByRole("group", { name: de["konten.zuruecksetzen"] }).getByRole("button", { name: de["konten.zuruecksetzen"] }).click();
  await expect(startpasswort).not.toHaveText(erstes ?? "");
  const zweites = (await startpasswort.textContent()) ?? "";

  const kontext = await browser.newContext({ baseURL: new URL(page.url()).origin, locale: "de-CH" });
  const andere = await kontext.newPage();
  const einloggen = async () => {
    await andere.goto("/");
    await andere.getByLabel(de["login.benutzername"]).fill(name);
    await andere.getByLabel(de["login.passwort"]).fill(zweites);
    await andere.getByRole("button", { name: de["login.senden"] }).click();
  };
  await einloggen();
  await expect(andere.getByText("Ein Administrator hat es zurückgesetzt:")).toBeVisible();

  await knoepfe.getByRole("button", { name: de["konten.sperren"], exact: true }).click();
  await page.getByRole("group", { name: de["konten.sperren"], exact: true }).getByRole("button", { name: de["konten.sperren"] }).click();
  await expect(knoepfe.getByRole("button", { name: de["konten.entsperren"] })).toBeVisible();
  await einloggen();
  await expect(andere.getByText(de["login.fehler.gesperrt"])).toBeVisible();
  await kontext.close();
});
