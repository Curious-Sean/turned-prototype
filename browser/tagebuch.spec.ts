import type { Locator, Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Tickets 582 und 601: Rückblick auf Tag und Woche unter der Heatmap und unter Inhalte. Der Kalender zeigt keinen.

/** Bilder für die Durchsicht von Hand, nur mit BILDER=<Ordner>. */
async function bild(page: Page, name: string) {
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/${name}.png` });
}

/** Führt `tun` aus und wartet, bis der Eintrag gespeichert ist. */
async function gespeichert(page: Page, tun: () => Promise<void>) {
  const antwort = page.waitForResponse((r) => r.url().includes("/api/tagebuch/") && r.request().method() === "PATCH");
  await tun();
  expect((await antwort).status()).toBe(204);
}

/** Öffnet die Streak-Seite und gibt den Kasten zurück, in dem ein Rückblick aufklappt. */
async function streakOeffnen(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(page.locator(".heatmap-raster li.heute")).toBeVisible();
  return page.locator(".rueckblick-kasten");
}

async function tagebuchSeite(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.tagebuch"]}`) }).click();
}

test("Tag und Woche unter der Heatmap eintragen, unter Inhalte finden und löschen, der Kalender bleibt ohne Rückblick", async ({ person: { page } }) => {
  const kasten = await streakOeffnen(page);
  const feld = page.locator(".heatmap-raster li.heute");
  const satz = kasten.getByRole("textbox", { name: de["tagebuch.satz"] });
  // Ticket 607: Die Wochenzahlen erscheinen erst, wenn die Maus auf der Heatmap ist.
  const zahl = page.locator(".heatmap-wochen button").last();
  await page.mouse.move(5, 5);
  await expect(zahl).toHaveCSS("opacity", "0");
  await bild(page, "ruhe");
  await feld.hover();
  await expect(zahl).toHaveCSS("opacity", "1");
  await bild(page, "ueberfahren");
  await feld.getByRole("button").click();
  await expect(kasten.getByText(de["tagebuch.frage.stufe"])).toBeVisible();
  // Ohne Prioritäten aus einem früheren Wochenrückblick fehlt die zweite Frage.
  await expect(kasten.getByText(de["tagebuch.frage.prioritaeten"])).toHaveCount(0);
  await gespeichert(page, () => kasten.getByRole("button", { name: de["tagebuch.stufe.4"], exact: true }).click());
  await gespeichert(page, () => satz.fill("Die Nachlast sitzt endlich."));
  await expect(feld).toHaveClass(/mit-eintrag/);
  await bild(page, "tag");

  // Die Pfeile gehen je einen Tag, nach heute geht es nicht weiter.
  const weiter = kasten.getByRole("button", { name: de["kalender.weiter"] });
  await expect(weiter).toBeDisabled();
  await kasten.getByRole("button", { name: de["kalender.zurueck"] }).click();
  await expect(satz).toHaveValue("");
  await weiter.click();
  await expect(satz).toHaveValue("Die Nachlast sitzt endlich.");

  // "Woche" zeigt die laufende, die Nummer unter dem Raster die gewählte. Die Prioritäten der Vorwoche stehen danach beim Tag.
  await kasten.getByRole("radio", { name: de["tagebuch.eine_woche"] }).click();
  await expect(kasten.getByLabel(de["tagebuch.frage.vorhaben"])).toBeVisible();
  await page.locator(".heatmap-wochen button").nth(-2).click();
  await expect(weiter).toBeEnabled();
  await gespeichert(page, () => kasten.getByLabel(de["tagebuch.frage.vorhaben"]).fill("Kardiologie vor Statistik"));
  await expect(page.locator(".heatmap-wochen button.mit-eintrag")).toHaveCount(1);
  await bild(page, "woche");
  await feld.getByRole("button").click();
  await expect(kasten.getByText("Kardiologie vor Statistik")).toBeVisible();
  await expect(kasten.getByLabel(de["tagebuch.frage.prioritaeten"])).toBeVisible();
  await kasten.getByRole("button", { name: de["kalender.schliessen"], exact: true }).click();
  await expect(kasten).toHaveCount(0);

  // Hinweis mit Maus und Tastatur, die Eingabetaste öffnet.
  await page.mouse.move(5, 5);
  await feld.hover();
  await expect(page.locator(".heatmap-satz")).toHaveText("Die Nachlast sitzt endlich.");
  await expect(page.locator(".heatmap-block > .klein").first()).toContainText(de["tagebuch.stufe.4"]);
  await bild(page, "heatmap");
  await page.mouse.move(5, 5);
  await expect(page.locator(".heatmap-satz")).toHaveCount(0);
  await feld.getByRole("button").focus();
  await expect(page.locator(".heatmap-satz")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".heatmap-satz")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(satz).toHaveValue("Die Nachlast sitzt endlich.");

  // Der Kalender zeigt an diesem Tag weder Punkt noch Formular.
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await kalender.locator(".kalender-tag.heute").click();
  await expect(kalender.locator(".kalender-liste")).toBeVisible();
  await expect(kalender.locator(".tagebuch, .kalender-marke")).toHaveCount(0);
  await kalender.getByRole("button", { name: de["kalender.schliessen"], exact: true }).click();

  // Ticket 587: Die Suche der Seitenleiste findet den Eintrag, ein Klick öffnet ihn.
  const nav = await leisteOeffnen(page);
  await nav.getByLabel(de["leiste.suche"], { exact: true }).fill('"Nachlast sitzt"');
  const treffer = nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button");
  await expect(treffer).toHaveCount(1);
  await expect(treffer).toContainText(de["tagebuch.stufe.4"]);
  await bild(page, "suche");
  await treffer.click();
  await expect(page.getByRole("main").getByRole("textbox", { name: de["tagebuch.satz"] })).toHaveValue("Die Nachlast sitzt endlich.");

  // Unter Inhalte: Tage und Wochen, öffnen, ändern, löschen.
  await tagebuchSeite(page);
  const liste = page.getByRole("list", { name: de["leiste.inhalte.tagebuch"] });
  await expect(liste.getByText("Die Nachlast sitzt endlich.")).toBeVisible();
  await bild(page, "inhalte");
  await page.getByRole("button", { name: `${de["tagebuch.wochen"]} · 1` }).click();
  await expect(liste.getByText("Kardiologie vor Statistik")).toBeVisible();
  await page.getByRole("button", { name: `${de["tagebuch.tage"]} · 1` }).click();
  await liste.getByRole("button").first().click();
  const eintrag = page.getByRole("main").getByRole("textbox", { name: de["tagebuch.satz"] });
  await gespeichert(page, () => eintrag.fill("Nachlast und Vorlast sitzen."));
  await bild(page, "eintrag");
  await page.getByRole("main").getByRole("button", { name: de["loeschen"] }).click();
  await page.locator(".loeschen-rueckfrage").getByRole("button", { name: de["loeschen"] }).click();
  await expect(page.getByText(de["tagebuch.keine_tage"])).toBeVisible();
});

test.describe("am Handy", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("Antippen öffnet Tag und Woche unter der Heatmap, nichts ragt aus dem Bild", async ({ person: { page } }) => {
    const kasten = await streakOeffnen(page);
    // Ticket 607: Der erste Tipp zeigt nur die Wochenzahlen, ein Tipp daneben blendet sie aus, erst der nächste öffnet.
    const zahl = page.locator(".heatmap-wochen button").last();
    const heute = page.locator(".heatmap-raster li.heute");
    await expect(zahl).toHaveCSS("opacity", "0");
    await heute.tap();
    await expect(zahl).toHaveCSS("opacity", "1");
    await expect(kasten).toHaveCount(0);
    await bild(page, "handy-zahlen");
    await page.locator(".heatmap-block > .klein").first().tap();
    await expect(zahl).toHaveCSS("opacity", "0");
    await heute.tap();
    await expect(kasten).toHaveCount(0);
    await heute.tap();
    await gespeichert(page, () => kasten.getByRole("button", { name: de["tagebuch.stufe.2"], exact: true }).tap());
    await gespeichert(page, () =>
      kasten.getByRole("textbox", { name: de["tagebuch.satz"] }).fill("Viel gelesen, wenig behalten, und am Abend war ich zu müde für die Karten, die eigentlich dran gewesen wären, morgen fange ich damit an."),
    );
    await bild(page, "handy-tag");
    await page.locator(".heatmap-wochen button").last().tap();
    await expect(kasten.getByLabel(de["tagebuch.frage.vorhaben"])).toBeVisible();
    await bild(page, "handy-woche");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await kasten.getByRole("button", { name: de["kalender.schliessen"], exact: true }).tap();
    await tagebuchSeite(page);
    await bild(page, "handy-inhalte");
  });
});
