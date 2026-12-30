import pg from "pg";
import { de, expect, hinweiseAus, personOeffnen, test } from "./fixtures";

// Ticket 644: Beide Dokumente lassen sich vor dem Zustimmen lesen, und das Lesen setzt kein Häkchen.
test("Nutzungsbedingungen und Datenschutzerklärung öffnen sich beim ersten Start", async ({ page, personen }) => {
  await personOeffnen(personen, page.context(), { zustimmen: false });
  await page.goto("/");

  for (const [art, ueberschrift] of [
    ["nutzungsbedingungen", de["nutzungsbedingungen.titel"]],
    ["datenschutz", de["transparenz.titel"]],
  ] as const) {
    const name = de[`zustimmung.${art}.name`];
    await page.getByRole("button", { name, exact: true }).click();
    const dokument = page.getByRole("dialog", { name });
    await expect(dokument.getByRole("heading", { name: ueberschrift, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dokument).toHaveCount(0);
  }
  for (const feld of await page.getByRole("checkbox").all()) await expect(feld).not.toBeChecked();
});

// Ticket 696, ADR 0016: Bedingungen und Datenschutz, Turny verbinden, Begrüssung. Kein Name, kein Passwort.
test("Der erste Start fragt nach der Zustimmung, dann nach der Verbindung, dann begrüsst Turny", async ({ page, personen }) => {
  await personOeffnen(personen, page.context(), { zustimmen: false });
  await hinweiseAus(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: de["erster_start.titel"] })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("1-zustimmung.png") });
  const weiter = page.getByRole("button", { name: de["zustimmung_neu.senden"] });
  await expect(weiter).toBeDisabled();
  for (const feld of await page.getByRole("checkbox").all()) await feld.check();
  await weiter.click();

  const verbinden = page.getByRole("dialog", { name: de["verbinden.titel"], exact: true });
  await expect(verbinden).toBeVisible();
  await expect(page.getByRole("dialog", { name: de["begruessung.titel"], exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("2-verbinden.png") });
  await verbinden.getByRole("button", { name: de["verbinden.spaeter"] }).click();
  await expect(page.getByRole("dialog", { name: de["begruessung.titel"], exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("3-begruessung.png") });
});

test("Nach dem Update von 0.7.0 erscheint der Hinweis einmal", async ({ person: { page, personId } }) => {
  const db = new pg.Client({ connectionString: process.env.TURNED_BROWSER_DATENBANK });
  await db.connect();
  await db.query("UPDATE person SET umzug = 'hinweis' WHERE id = $1", [personId]);
  await db.end();
  await page.reload();

  const hinweis = page.getByRole("dialog", { name: de["ohne_login.titel"] });
  await expect(hinweis).toContainText(de["ohne_login.text"]);
  await page.screenshot({ path: test.info().outputPath("hinweis.png") });
  const gespeichert = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/ich" && r.request().method() === "PATCH" && r.ok());
  await hinweis.getByRole("button", { name: de["ohne_login.verstanden"] }).click();
  await gespeichert;
  await expect(hinweis).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: de["start.hallo"], exact: true })).toBeVisible();
  await expect(hinweis).toHaveCount(0);
});

test("Ein gewöhnlicher Browser, der den Port kennt, bekommt keine Daten", async ({ browser, baseURL }) => {
  const kontext = await browser.newContext({ baseURL, locale: "de-CH", extraHTTPHeaders: {} });
  const page = await kontext.newPage();
  await page.goto("/");
  await expect(page.getByText(de["app.nur_im_fenster"])).toBeVisible();
  expect((await kontext.request.get("/api/ich")).status()).toBe(401);
  await kontext.close();
});
