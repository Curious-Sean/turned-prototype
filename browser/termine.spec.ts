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
  await expect(kalender.locator(".kalender-liste").getByText("Abgabe Übungsblatt")).toBeVisible();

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

  // Das offene Thema ist vorgewählt. Lerntermin ist vorgewählt wie im Mockup.
  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await expect(kalender.getByRole("combobox", { name: de["termin.thema"] })).toHaveValue(/.+/);
  await expect(kalender.getByRole("radio", { name: de["termin.art.lerntermin"] })).toBeChecked();
  await kalender.getByRole("textbox", { name: de["termin.name"] }).fill("Hirnnerven");
  await kalender.getByLabel(de["termin.datum"]).fill(inTagen(1));
  await kalender.getByLabel(de["termin.uhrzeit"]).fill("14:30");
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);

  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await kalender.getByRole("textbox", { name: de["termin.name"] }).fill("Sprechstunde");
  await kalender.getByRole("radio", { name: de["termin.art.uebrige"] }).click();
  await kalender.getByLabel(de["termin.datum"]).fill(inTagen(1));
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);

  // Im Kalender: beide Termine am Tag, darunter nur die Art, beim Lerntermin mit Uhrzeit.
  await kalender.locator(".kalender-tag").filter({ has: page.locator(`[data-iso="${inTagen(1)}"]`) }).click();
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

// Ticket 236: Den Prüfungstermin trägt die Person auf der Themenseite nach, ändert und entfernt ihn dort. Ausnahme vom
// Mockup, dort steht der Abschnitt ohne + und ohne Klick.
test("Prüfung auf der Themenseite nachtragen, ändern und entfernen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Pharmakologie");
  await (await leisteOeffnen(page)).getByRole("button", { name: "Pharmakologie", exact: true }).click();
  const termine = page.getByRole("region", { name: de["termine.titel"] });

  await termine.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await expect(termine.getByRole("radio", { name: de["termin.art.pruefung"] })).toBeChecked();
  await termine.getByRole("textbox", { name: de["termin.name"] }).fill("Klausur");
  await termine.getByLabel(de["termin.datum"]).fill(inTagen(10));
  await termine.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);
  await expect(termine.getByText("Klausur")).toBeVisible();
  await expect(termine.getByText("in 10 Tagen")).toBeVisible();

  await termine.getByRole("button", { name: /Klausur/ }).click();
  await termine.getByRole("button", { name: de["termin.aendern"] }).click();
  const name = termine.getByRole("textbox", { name: de["termin.name"] });
  await expect(name).toHaveValue("Klausur");
  await name.fill("Klausur verschoben");
  await termine.getByLabel(de["termin.datum"]).fill(inTagen(12));
  await termine.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(termine.getByText("Klausur verschoben")).toBeVisible();
  await expect(termine.getByText("in 12 Tagen")).toBeVisible();

  // Der Kalender zeigt dieselbe Änderung.
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Pharmakologie", exact: true }).click();
  await expect(termine.getByText("Klausur verschoben")).toBeVisible();

  await termine.getByRole("button", { name: /Klausur verschoben/ }).click();
  await termine.getByRole("button", { name: de["termin.entfernen"] }).click();
  await expect(termine.getByText("Klausur verschoben")).toBeHidden();
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Pharmakologie", exact: true }).click();
  await expect(termine.getByRole("button", { name: de["termin.hinzufuegen"] })).toBeVisible();
  await expect(termine.getByText("Klausur verschoben")).toBeHidden();
});

// Ticket 389: Ein Termin braucht kein Thema. "Ändern" setzt es später. Eine Spanne ist im Kalender ein Balken.
test("Prüfung ohne Thema über mehrere Tage, das Thema kommt später", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Chirurgie");
  const termine = page.locator("section.termine");

  await termine.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await expect(termine.getByRole("combobox", { name: de["termin.thema"] })).toHaveValue("");
  await termine.getByRole("textbox", { name: de["termin.name"] }).fill("OSCE");
  await termine.getByRole("radio", { name: de["termin.art.pruefung"] }).click();
  await expect(termine.getByRole("img", { name: de["termin.ohne_thema_tooltip"] })).toBeVisible();
  await termine.getByRole("radio", { name: de["todo.prioritaet.hoch"] }).click();
  await termine.getByLabel(de["termin.datum"]).fill(inTagen(1));
  await termine.getByLabel(de["termin.ende_datum"]).fill(inTagen(3));
  await termine.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);
  await expect(termine.getByRole("button", { name: /OSCE/ })).toBeVisible();
  await expect(termine.getByRole("img", { name: /Hoch/ })).toBeVisible();

  // Im Kalender ein Balken über drei Tage.
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await expect(kalender.locator(".kalender-balken-teil")).toHaveCount(3);
  // Ticket 601: Der Balken trägt die Farbe der Priorität Hoch, nicht der Art.
  await expect(kalender.locator(".kalender-balken-teil").first()).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await page.getByRole("button", { name: de["kalender.schliessen"] }).click();

  await termine.getByRole("button", { name: /OSCE/ }).click();
  await termine.getByRole("button", { name: de["termin.aendern"] }).click();
  await termine.getByRole("combobox", { name: de["termin.thema"] }).selectOption({ label: "Chirurgie" });
  await expect(termine.getByRole("img", { name: de["termin.ohne_thema_tooltip"] })).toHaveCount(0);
  await termine.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["termin.geaendert"]);

  await (await leisteOeffnen(page)).getByRole("button", { name: "Chirurgie", exact: true }).click();
  await expect(page.getByRole("region", { name: de["termine.titel"] }).getByText(/OSCE/)).toBeVisible();
});

// Ticket 236: Name und Zweck aus "Neues Thema" lassen sich auf der Themenseite ändern.
test("Name und Zweck eines Themas nachträglich ändern", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Phamakologie");
  await (await leisteOeffnen(page)).getByRole("button", { name: "Phamakologie", exact: true }).click();

  await page.getByRole("button", { name: de["thema.umbenennen"] }).click();
  await page.getByRole("textbox", { name: de["thema.name"] }).fill("Pharmakologie");
  await page.getByRole("textbox", { name: de["thema.name"] }).press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pharmakologie");
  // Der Reiter oben trägt den neuen Namen.
  await expect(page.getByRole("banner").getByRole("button", { name: "Pharmakologie", exact: true })).toBeVisible();

  await page.getByRole("button", { name: de["rahmen.aendern"] }).click();
  const zweck = page.getByRole("radiogroup", { name: de["neues_thema.zweck"] });
  await expect(zweck.getByRole("radio", { name: de["neues_thema.zweck.beides"] })).toBeChecked();
  await zweck.getByRole("radio", { name: de["neues_thema.zweck.pruefung"] }).click();
  await expect(page.getByRole("status")).toHaveText(de["rahmen.gespeichert"]);

  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Pharmakologie", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pharmakologie");
  await page.getByRole("button", { name: de["rahmen.aendern"] }).click();
  await expect(page.getByRole("radiogroup", { name: de["neues_thema.zweck"] }).getByRole("radio", { name: de["neues_thema.zweck.pruefung"] })).toBeChecked();
});

test("Kalender klappt ins Vollbild auf, Verkleinern und Escape schliessen es, Anlegen und Erledigt gehen darin", async ({
  person: { page },
}) => {
  await themaVorbereiten(page, "Anatomie");
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  const breiteKlein = (await kalender.boundingBox())?.width ?? 0;

  await kalender.getByRole("button", { name: de["kalender.gross"] }).click();
  await expect(kalender).toHaveClass(/gross/);
  expect((await kalender.boundingBox())?.width ?? 0).toBeGreaterThan(breiteKlein * 2);

  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await kalender.getByRole("textbox", { name: de["termin.name"] }).fill("Abgabe im Vollbild");
  await kalender.getByRole("radio", { name: de["termin.art.abgabe"] }).click();
  await kalender.getByLabel(de["termin.datum"]).fill(inTagen(1));
  await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
  await kalender.locator(".kalender-tag").filter({ hasText: "Abgabe im Vollbild" }).click();
  await kalender.locator(".kalender-liste").getByRole("button", { name: /Abgabe im Vollbild/ }).click();
  await kalender.getByRole("button", { name: de["termin.erledigt"] }).click();
  await expect(kalender.getByText(de["termine.nichts_geplant"])).toBeVisible();

  await kalender.getByRole("button", { name: de["kalender.klein"] }).click();
  await expect(kalender).not.toHaveClass(/gross/);
  await expect(kalender).toBeVisible();

  await kalender.getByRole("button", { name: de["kalender.gross"] }).click();
  await page.keyboard.press("Escape");
  await expect(kalender).not.toHaveClass(/gross/);
  await expect(kalender).toBeVisible();
});

// Ticket 392: Im Vollbild zeigt jeder Tag die Namen seiner Termine und Todos, die Liste des gewählten Tages steht rechts.
test("Kalender im Vollbild zeigt Namen in den Tagen und die Liste des Tages rechts neben dem Raster", async ({
  person: { page },
}) => {
  await themaVorbereiten(page, "Histologie");
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  for (const [name, von, bis] of [
    ["Praktikum", 1, 1],
    ["Blockwoche", 1, 3],
  ] as const) {
    await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
    await kalender.getByRole("textbox", { name: de["termin.name"] }).fill(name);
    await kalender.getByLabel(de["termin.datum"]).fill(inTagen(von));
    if (bis > von) await kalender.getByLabel(de["termin.ende_datum"]).fill(inTagen(bis));
    await kalender.getByRole("button", { name: de["termin.speichern"] }).click();
    await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);
  }
  const tag = (n: number) => kalender.locator(".kalender-tag").filter({ has: page.locator(`[data-iso="${inTagen(n)}"]`) });

  // Klein bleibt es bei Marken.
  await expect(kalender.locator(".kalender-name").first()).toBeHidden();

  await kalender.getByRole("button", { name: de["kalender.gross"] }).click();
  await expect(tag(1).getByText("Praktikum")).toBeVisible();
  await expect(tag(1).getByText("Blockwoche")).toBeVisible();
  await expect(tag(3).getByText("Blockwoche")).toBeVisible();
  await expect(tag(2).getByText("Praktikum")).toHaveCount(0);

  await tag(1).click();
  const raster = await kalender.locator(".kalender-raster").boundingBox();
  const liste = await kalender.locator(".kalender-liste").boundingBox();
  expect(liste?.x ?? 0).toBeGreaterThanOrEqual((raster?.x ?? 0) + (raster?.width ?? 0));
  await expect(kalender.locator(".kalender-liste").getByRole("button", { name: /Praktikum/ })).toBeVisible();
});

// Ticket 428: "Termin eintragen" und "Ändern" öffnen ein Popup mit Kreuz, wie "Neues Todo".
test("Termin-Popup: Kreuz bricht ab, Fokus geht in das erste Feld und zurück zum Knopf", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Anatomie");
  const termine = page.locator("section.termine");
  const plus = termine.getByRole("button", { name: de["termin.hinzufuegen"] });

  await plus.click();
  const popup = page.getByRole("dialog", { name: de["termin.titel_neu"] });
  await expect(popup).toBeVisible();
  const name = popup.getByRole("textbox", { name: de["termin.name"] });
  await expect(name).toBeFocused();
  await name.fill("Wird nicht gespeichert");
  await popup.getByRole("button", { name: de["termin.schliessen"] }).click();
  await expect(popup).toBeHidden();
  await expect(plus).toBeFocused();
  await expect(termine.getByText("Wird nicht gespeichert")).toBeHidden();

  // Escape bricht ebenfalls ab.
  await plus.click();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();

  // Ein Klick neben das Popup schliesst es nur, solange nichts eingetragen ist.
  await plus.click();
  await page.mouse.click(5, 300);
  await expect(popup).toBeHidden();
  await plus.click();
  await popup.getByRole("textbox", { name: de["termin.name"] }).fill("Angefangen");
  await page.mouse.click(5, 300);
  await expect(popup).toBeVisible();

  // Speichern legt den Termin an und schliesst das Popup.
  await popup.getByLabel(de["termin.datum"]).fill(inTagen(4));
  await popup.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(popup).toBeHidden();
  await expect(page.getByRole("status")).toHaveText(de["termin.gespeichert"]);
  await expect(termine.getByText("Angefangen")).toBeVisible();
});

test("Termin-Popup beim Ändern: Kreuz lässt den Termin unverändert", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Histologie");
  const termine = page.locator("section.termine");
  await termine.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await termine.getByRole("textbox", { name: de["termin.name"] }).fill("Testat");
  await termine.getByLabel(de["termin.datum"]).fill(inTagen(2));
  await termine.getByRole("button", { name: de["termin.speichern"] }).click();
  await expect(termine.getByRole("button", { name: /Testat/ })).toBeVisible();

  await termine.getByRole("button", { name: /Testat/ }).click();
  const aendern = termine.getByRole("button", { name: de["termin.aendern"] });
  await aendern.click();
  const popup = page.getByRole("dialog", { name: de["termin.titel_aendern"] });
  await popup.getByRole("textbox", { name: de["termin.name"] }).fill("Anders");
  await popup.getByRole("button", { name: de["termin.schliessen"] }).click();
  await expect(popup).toBeHidden();
  await expect(aendern).toBeFocused();
  await expect(termine.getByRole("button", { name: /Testat/ })).toBeVisible();
  await expect(termine.getByText("Anders")).toBeHidden();
});

test("Termin-Popup im Kalender: Escape und Kreuz schliessen nur das Popup, auch im Vollbild", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Physiologie");
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await kalender.getByRole("button", { name: de["kalender.gross"] }).click();

  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  const popup = kalender.getByRole("dialog", { name: de["termin.titel_neu"] });
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(kalender.locator(".kalender-monat")).toBeVisible();
  await expect(kalender.getByRole("button", { name: de["kalender.klein"] })).toBeVisible();

  await kalender.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
  await popup.getByRole("button", { name: de["termin.schliessen"] }).click();
  await expect(popup).toBeHidden();
  await expect(kalender).toBeVisible();
});
