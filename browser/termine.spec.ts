import { readFileSync } from "node:fs";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

/** Das Datum in `tage` Tagen als JJJJ-MM-TT, in Ortszeit wie im Browser. */
function inTagen(tage: number): string {
  const d = new Date();
  d.setDate(d.getDate() + tage);
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

test("Prüfung beim Anlegen des Themas steht auf der Themenseite und auf Heute", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Kardiologie");
  await dialog.getByLabel(de["neues_thema.termin"]).fill(inTagen(3));
  await expect(dialog.getByText("in 3 Tagen")).toBeVisible();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  // Schritt 3 Material und Schritt 4 Lernziele sind optional.
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.anlegen"] }).click();

  const termine = page.locator("section.termine");
  await expect(termine.getByText("Prüfung Kardiologie")).toBeVisible();
  await expect(termine.getByText("in 3 Tagen")).toBeVisible();

  await page.getByRole("button", { name: de["kopf.uebersicht"] }).click();
  await expect(termine.getByText("Prüfung Kardiologie")).toBeVisible();
  await expect(termine.getByText("Kardiologie", { exact: false }).first()).toBeVisible();
});

test("Termin im Kalender anlegen, als ICS exportieren und erledigen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Statistik");
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });

  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await kalender.getByRole("textbox", { name: de["termin.name"] }).fill("Abgabe Übungsblatt");
  await kalender.getByRole("radio", { name: de["termin.art.abgabe"] }).click();
  await kalender.getByLabel(de["termin.datum"]).fill(inTagen(2));
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);

  // Tag im Raster wählen: Seine Termine erscheinen darunter.
  await kalender.locator(".kalender-tag").filter({ has: page.locator(".kalender-marke") }).click();
  await expect(kalender.getByText("Abgabe Übungsblatt")).toBeVisible();

  const download = page.waitForEvent("download");
  await kalender.getByRole("link", { name: de["kalender.export"] }).click();
  const datei = await download;
  expect(datei.suggestedFilename()).toBe("turned-termine.ics");
  const inhalt = readFileSync(await datei.path(), "utf8");
  expect(inhalt).toContain("SUMMARY:Abgabe Übungsblatt\r\n");
  expect(inhalt).toContain(`DTSTART;VALUE=DATE:${inTagen(2).replaceAll("-", "")}\r\n`);

  await kalender.getByRole("button", { name: /Abgabe Übungsblatt/ }).click();
  await kalender.getByRole("button", { name: de["termin.erledigt"] }).click();
  await expect(kalender.getByText(de["termine.nichts_geplant"])).toBeVisible();

  // Die Themenseite zeigt keinen Termin mehr.
  await page.getByRole("button", { name: de["kalender.schliessen"] }).click();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Statistik", exact: true }).click();
  await expect(page.locator("section.termine").getByText("Abgabe Übungsblatt")).toBeHidden();
});

test("Lerntermin mit Uhrzeit für das offene Thema, ein übriger Termin steht nur im Kalender", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Neurologie");
  await (await leisteOeffnen(page)).getByRole("button", { name: "Neurologie", exact: true }).click();
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });

  // Das offene Thema gilt ohne Auswahl. Lerntermin ist vorgewählt wie im Mockup.
  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await expect(kalender.getByRole("combobox", { name: de["termin.thema"] })).toHaveCount(0);
  await expect(kalender.getByRole("radio", { name: de["termin.art.lerntermin"] })).toBeChecked();
  await kalender.getByRole("textbox", { name: de["termin.name"] }).fill("Hirnnerven");
  await kalender.getByLabel(de["termin.datum"]).fill(inTagen(1));
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(kalender.getByRole("alert")).toHaveText(de["termin.uhrzeit_fehlt"]);
  await kalender.getByLabel(de["termin.uhrzeit"]).fill("14:30");
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);

  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await kalender.getByRole("textbox", { name: de["termin.name"] }).fill("Sprechstunde");
  await kalender.getByRole("radio", { name: de["termin.art.uebrige"] }).click();
  await expect(kalender.getByLabel(de["termin.uhrzeit"])).toHaveCount(0);
  await kalender.getByLabel(de["termin.datum"]).fill(inTagen(1));
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);

  // Im Kalender: beide Termine am Tag, darunter nur die Art, beim Lerntermin mit Uhrzeit.
  await kalender.locator(".kalender-tag").filter({ has: page.locator(".kalender-marke.lernen") }).click();
  await expect(kalender.getByRole("button", { name: /Hirnnerven/ })).toContainText(`${de["termin.art.lerntermin"]} · 14:30`);
  await expect(kalender.getByRole("button", { name: /Sprechstunde/ })).toContainText(de["termin.art.uebrige"]);
  await expect(kalender.getByRole("button", { name: /Neurologie/ })).toHaveCount(0);

  const download = page.waitForEvent("download");
  await kalender.getByRole("link", { name: de["kalender.export"] }).click();
  const inhalt = readFileSync(await (await download).path(), "utf8");
  expect(inhalt).toContain(`DTSTART:${inTagen(1).replaceAll("-", "")}T143000\r\n`);
  expect(inhalt).toContain("SUMMARY:Sprechstunde\r\n");

  // Themenseite und Heute zeigen den Lerntermin mit Uhrzeit, den übrigen Termin nicht.
  await kalender.getByRole("button", { name: de["kalender.schliessen"], exact: true }).click();
  const termine = page.locator("section.termine");
  await expect(termine.getByText("Hirnnerven · 14:30")).toBeVisible();
  await expect(termine.getByText("morgen")).toBeVisible();
  await expect(termine.getByText("Sprechstunde")).toBeHidden();
  await expect(termine.getByRole("button")).toHaveCount(0);

  await page.getByRole("button", { name: de["kopf.uebersicht"] }).click();
  await expect(termine.getByText("Hirnnerven · 14:30")).toBeVisible();
  await expect(termine.getByText("Sprechstunde")).toBeHidden();
});

test("scheitert der erste Termin in Neues Thema, sagt eine Meldung es", async ({ person: { page } }) => {
  await page.route("**/api/termine", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Pharmakologie");
  await dialog.getByLabel(de["neues_thema.termin"]).fill(inTagen(5));
  for (let i = 0; i < 3; i++) await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.anlegen"] }).click();

  await expect(page.getByRole("status")).toHaveText(de["neues_thema.termin_fehler"]);
  await expect(page.locator("section.termine").getByText("Pharmakologie")).toBeHidden();
});
