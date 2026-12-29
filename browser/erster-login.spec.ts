import { randomUUID } from "node:crypto";
import { kontoAnlegen } from "../src/server/konto";
import { de, expect, test } from "./fixtures";

// Ticket 644: Beide Dokumente lassen sich vor dem Zustimmen lesen, und das Lesen setzt kein Häkchen.
test("Nutzungsbedingungen und Datenschutzerklärung öffnen sich beim ersten Login", async ({ page, auth }) => {
  const benutzername = `p_${randomUUID().slice(0, 12).replaceAll("-", "")}`;
  const passwort = `start-${randomUUID()}`;
  await kontoAnlegen(auth, { benutzername, startpasswort: passwort });
  const login = await page.request.post("/api/auth/sign-in/username", {
    headers: { origin: process.env.TURNED_BROWSER_URL ?? "" },
    data: { username: benutzername, password: passwort },
  });
  expect(login.ok()).toBe(true);
  await page.goto("/");

  for (const [art, ueberschrift] of [
    ["nutzungsbedingungen", de["nutzungsbedingungen.titel"]],
    ["datenschutz", de["transparenz.titel"]],
  ] as const) {
    const name = de[`zustimmung.${art}.name`];
    await page.getByRole("button", { name, exact: true }).click();
    const dokument = page.getByRole("dialog", { name });
    await expect(dokument.getByRole("heading", { name: ueberschrift, exact: true })).toBeVisible();
    if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-644/${art}.png` });
    await page.keyboard.press("Escape");
    await expect(dokument).toHaveCount(0);
  }
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-644/login.png` });
  for (const feld of await page.getByRole("checkbox").all()) await expect(feld).not.toBeChecked();
});

// Ticket 678: So öffnet die Desktop-App die Anmeldung, solange das Startpasswort gilt.
test("Die erste Anmeldung fragt nach dem Startpasswort, danach steht wieder Passwort", async ({ page, auth }) => {
  const benutzername = `p_${randomUUID().slice(0, 12).replaceAll("-", "")}`;
  const passwort = `start-${randomUUID()}`;
  await kontoAnlegen(auth, { benutzername, startpasswort: passwort });
  await page.goto("/?startpasswort");
  await page.getByLabel(de["login.benutzername"]).fill(benutzername);
  await page.getByLabel(de["login.startpasswort"], { exact: true }).fill(passwort);
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-678.png` });
  await page.getByRole("button", { name: de["login.senden"] }).click();

  await page.getByLabel(de["erster_login.neues_passwort"]).fill("mein-eigenes-passwort");
  await page.getByLabel(de["erster_login.wiederholen"]).fill("mein-eigenes-passwort");
  for (const feld of await page.getByRole("checkbox").all()) await feld.check();
  await page.getByRole("button", { name: de["erster_login.senden"] }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.context().clearCookies();
  await page.reload();
  await expect(page.getByLabel(de["login.passwort"], { exact: true })).toBeVisible();
});
