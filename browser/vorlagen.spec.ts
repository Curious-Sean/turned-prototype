import type { Locator, Page } from "@playwright/test";
import type { Kartenthema, Weitermachen } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 484: Vorlagen für die Übersicht in den Einstellungen (04-oberflaeche.md, "Einstellungen", "Vorlagen").

const BILDER = process.env.TURNED_BILDER_484 ?? "browser/ergebnisse/bilder-484";
const LANG = "Wiederholungskurs Neurologie 24"; // 31 Zeichen, das Feld nimmt 30.
const DREISSIG = LANG.slice(0, 30);

const KARTEN = ["Atmung", "Kreislauf", "Niere", "Leber"].map((thema, i): Kartenthema => ({
  themaId: `00000000-0000-4000-8000-00000000000${String(i)}`,
  thema,
  session: null,
  zweck: "pruefung",
  pruefungInTagen: 10,
  zuletzt: null,
  stapel: [{ prioritaet: "normal", geprueft: true, anzahl: 3, faelligSeit: "2026-12-20T08:00:00.000Z", erstelltAm: "2026-12-10T08:00:00.000Z" }],
}));

/** Die erste steht gross über der Liste, die übrigen vier darin. */
const SESSIONS = ["Herz", "Lunge", "Milz", "Magen", "Darm"].map((name, i): Weitermachen[number] => ({
  id: `00000000-0000-4000-8000-00000000001${String(i)}`,
  themaId: null, name, tiefe: "standard", zweck: "pruefung", pruefungInTagen: 10, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 1, schritte: 3,
}));

async function einstellungen(page: Page): Promise<Locator> {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_lernen"], exact: true }).click();
  return fenster;
}
const knopf = (ort: Locator, name: string) => ort.getByRole("button", { name, exact: true });
const zeile = (fenster: Locator) => fenster.getByRole("button", { name: new RegExp(`^${de.vorlagen}`) });
const stift = (fenster: Locator, name: string) => knopf(fenster, de["vorlagen.stift"].replace("{name}", name));
const start = (page: Page) => page.getByRole("region", { name: de["start.weitermachen"], exact: true });

/** Fotografiert bei 390 und 1280 px. Nichts läuft seitlich aus dem Bild. */
async function bilder(page: Page, name: string) {
  for (const breite of [390, 1280]) {
    await page.setViewportSize({ width: breite, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);
    await page.screenshot({ path: `${BILDER}/${name}-${String(breite)}.png` });
  }
}

test("eine eigene Vorlage wirkt nach dem Speichern in der Übersicht, bleibt nach dem Neuladen, gelöscht gilt Aktiv", async ({ person: { page } }) => {
  await page.route("**/api/wiederholen/themen", (route) => route.fulfill({ json: KARTEN }));
  await page.route("**/api/weitermachen", (route) => route.fulfill({ json: SESSIONS }));
  await themaVorbereiten(page, "Kardiologie");
  await page.reload();
  const zeilen = start(page).getByRole("listitem");
  await expect(zeilen).toHaveCount(8);

  // Der Weg aus der Übersicht führt zur aufgeklappten Liste.
  await knopf(start(page), "Aktiv").click();
  await knopf(start(page), de["vorlagen.bearbeiten"]).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await expect(zeile(fenster)).toHaveAttribute("aria-expanded", "true");
  await knopf(fenster, de["vorlagen.neu"]).click();
  const name = fenster.getByRole("textbox", { name: de["vorlagen.name"] });
  await expect(name).toBeFocused();
  const speichern = knopf(fenster, de["vorlagen.speichern"]);
  await expect(speichern).toBeDisabled();
  await name.fill("aktiv");
  await expect(speichern).toBeDisabled();
  await name.fill("");
  await name.pressSequentially(LANG);
  await expect(name).toHaveValue(DREISSIG);
  await fenster.getByRole("group", { name: de["start.liste.eintraege"] }).getByRole("button", { name: "3", exact: true }).click();
  await bilder(page, "formular-neu");
  await name.press("Enter");
  await expect(stift(fenster, DREISSIG)).toBeFocused();
  await bilder(page, "liste-eigene");
  await knopf(fenster, de["einstellungen.schliessen"]).click();

  if (!(await start(page).getByRole("group", { name: de.lernphase }).isVisible())) await knopf(start(page), "Aktiv").click();
  await bilder(page, "uebersicht-aufgeklappt");
  await start(page).getByRole("group", { name: de.lernphase }).getByRole("button", { name: DREISSIG }).click();
  await expect(zeilen).toHaveCount(3);
  await bilder(page, "uebersicht-gewaehlt");
  const reiter = start(page).getByRole("group", { name: de["start.liste.reiter"] }).locator("button[aria-pressed]");
  for (const i of [1, 2, 0]) {
    await reiter.nth(i).click();
    await expect(zeilen).toHaveCount(3);
  }
  await page.reload();
  await expect(zeilen).toHaveCount(3);

  // Die gewählte Vorlage ändern wirkt sofort, sie löschen führt zu Aktiv.
  let wieder = await einstellungen(page);
  await zeile(wieder).click();
  await stift(wieder, DREISSIG).click();
  await wieder.getByRole("group", { name: de["wiederholen.fokus"] }).getByRole("button", { name: de["wiederholen.fokus.praxis"] }).click();
  await knopf(wieder, de["vorlagen.speichern"]).click();
  await knopf(wieder, de["einstellungen.schliessen"]).click();
  await expect(start(page).getByText(de["start.liste.nichts_passt"])).toBeVisible();
  wieder = await einstellungen(page);
  await zeile(wieder).click();
  await stift(wieder, DREISSIG).click();
  await knopf(wieder, de.loeschen).click();
  await bilder(page, "loeschen-frage");
  await wieder.getByRole("group", { name: de["vorlagen.loeschen_frage"] }).getByRole("button", { name: de.loeschen }).click();
  await expect(stift(wieder, DREISSIG)).toHaveCount(0);
  await expect(knopf(wieder, de["vorlagen.neu"])).toBeFocused();
  await knopf(wieder, de["einstellungen.schliessen"]).click();
  await expect(zeilen).toHaveCount(8);
  await expect(start(page).locator(".lernphase-knopf.breit")).toHaveText("Aktiv");
});

test("offene Änderungen gehen nur nach der Rückfrage verloren, beim Wechsel des Bereichs, mit Escape und beim Schliessen", async ({ person: { page } }) => {
  const fenster = await einstellungen(page);
  await bilder(page, "zugeklappt");
  await zeile(fenster).click();
  await stift(fenster, "Locker").click();
  await expect(stift(fenster, "Aktiv")).toBeDisabled();
  // Ohne Änderung schliesst das Formular ohne Frage.
  await page.keyboard.press("Escape");
  await expect(stift(fenster, "Locker")).toBeFocused();

  await stift(fenster, "Locker").click();
  await fenster.getByRole("group", { name: de["start.liste.eintraege"] }).getByRole("button", { name: "5" }).click();
  const frage = fenster.getByRole("group", { name: de["vorlagen.verwerfen_frage"] });
  const konto = fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.konto"], exact: true });
  for (const weg of [
    () => page.keyboard.press("Escape"),
    () => konto.click(),
    () => knopf(fenster, de["einstellungen.schliessen"]).click(),
    () => knopf(fenster, de["einstellungen.abbrechen"]).click(),
    () => zeile(fenster).click(),
  ]) {
    await weg();
    await expect(frage).toBeVisible();
    await knopf(frage, de["vorlagen.behalten"]).click();
    await expect(fenster.getByRole("group", { name: de["start.liste.eintraege"] }).getByRole("button", { name: "5" })).toHaveAttribute("aria-pressed", "true");
  }
  await konto.click();
  await bilder(page, "verwerfen-frage");
  await knopf(frage, de["vorlagen.verwerfen"]).click();
  await expect(konto).toHaveAttribute("aria-current", "page");
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_lernen"], exact: true }).click();
  await zeile(fenster).click();
  await expect(fenster.getByRole("listitem").filter({ hasText: "Locker" })).toContainText("3 Einträge");
});

test("eine geänderte Vorlage von Turned geht mit einem Klick auf den Standard zurück, erst Speichern übernimmt es", async ({ person: { page }, browser, baseURL }) => {
  const fenster = await einstellungen(page);
  await zeile(fenster).click();
  await stift(fenster, "Locker").click();
  const zeichen = knopf(fenster, de["vorlagen.standard"]);
  await expect(zeichen).toHaveCount(0);
  await fenster.getByRole("textbox", { name: de["vorlagen.name"] }).fill("Ferien");
  await fenster.getByRole("group", { name: de["wiederholen.uhr"] }).getByRole("button", { name: "60 Min" }).click();
  await knopf(fenster, de["vorlagen.speichern"]).click();
  await expect(fenster.getByRole("listitem").filter({ hasText: "Ferien" }).locator("b")).toHaveText(["60 Min"]);
  // Auf einem zweiten Gerät derselben Person steht sie gleich da.
  const zweites = await browser.newContext({ baseURL, locale: "de-CH", storageState: await page.context().storageState() });
  const dort = await zweites.newPage();
  await dort.goto("/");
  await expect(zeile(await einstellungen(dort))).toContainText("Aktiv, Ferien, Prüfung naht");
  await zweites.close();
  await stift(fenster, "Ferien").click();
  await bilder(page, "formular-geaendert");
  await zeichen.click();
  await expect(zeichen).toHaveCount(0);
  await expect(fenster.getByRole("textbox", { name: de["vorlagen.name"] })).toHaveValue("Locker");
  await knopf(fenster, de["vorlagen.speichern"]).click();
  await expect(fenster.getByRole("listitem").filter({ hasText: "Locker" })).toContainText("15 Min, 3 Einträge");
  await expect(fenster.getByRole("listitem").locator("b")).toHaveCount(0);
});
