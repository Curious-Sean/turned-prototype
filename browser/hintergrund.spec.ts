import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 650: Schliesst die Person ein Fenster, während Turny Lernziele sucht, läuft es weiter. Turny ist im Browser-Test
// nicht erreichbar, der Test hält die Antwort zurück.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("Lernziele vorschlagen: schliessen, wieder öffnen, Meldung am Ende, Ergebnis beim nächsten Öffnen", async ({ person: { page } }) => {
  await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } });
  let aufrufe = 0;
  let antworten: () => void = () => undefined;
  const warten = new Promise<void>((weiter) => {
    antworten = weiter;
  });
  await page.route("**/api/themen/*/lernziele/vorschlag", async (route) => {
    aufrufe++;
    await warten;
    return route.fulfill({ json: [{ wortlaut: "die Herzklappen benennen", denkstufe: "remember", erkennbarAn: "", fundstelle: null, grundlagen: [] }] });
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Herz", exact: true }).click();
  const plus = page.getByRole("button", { name: de["lernziele.ergaenzen"], exact: true });
  const dialog = page.getByRole("dialog");
  const vorschlagen = dialog.getByRole("button", { name: de["lernziele.weitere_vorschlagen"] });

  await plus.click();
  await vorschlagen.click();
  await expect(dialog.getByText(de["hintergrund.fenster_schliessen"])).toBeVisible();
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-650-lernziele.png` });
  await dialog.getByRole("button", { name: de["karten.schliessen"] }).last().click();
  await expect(dialog).toBeHidden();

  await plus.click();
  await expect(vorschlagen).toBeDisabled();
  await expect(dialog.getByText(de["hintergrund.fenster_schliessen"])).toBeVisible();
  await dialog.getByRole("button", { name: de["karten.schliessen"] }).last().click();
  await expect(dialog).toBeHidden();

  antworten();
  await expect(page.getByText(de["hintergrund.lernziele_da"])).toBeVisible();
  await plus.click();
  await expect(dialog.getByText("die Herzklappen benennen")).toBeVisible();
  expect(aufrufe).toBe(1);
});

const ZIEL = { wortlaut: "die Herzklappen benennen", denkstufe: "remember", erkennbarAn: "", fundstelle: null, grundlagen: [] };

// Ticket 681
test("Neues Thema: Vorschlag abbrechen, neu starten, schliessen, in der Kopfleiste verfolgen und dort öffnen", async ({ person: { page } }) => {
  const offen: (() => void)[] = [];
  await page.route("**/api/themen/*/lernziele/vorschlag", async (route) => {
    await new Promise<void>((weiter) => offen.push(weiter));
    // Nach dem Abbruch gibt es die Anfrage nicht mehr.
    await route.fulfill({ json: [ZIEL] }).catch(() => undefined);
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"] }).fill("Herz");
  for (let i = 0; i < 3; i++) await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  const vorschlagen = dialog.getByRole("button", { name: de["lernziele.ohne_dokument"] });

  await vorschlagen.click();
  await expect.poll(() => offen.length).toBe(1);
  await dialog.getByRole("button", { name: de["hintergrund.abbrechen"], exact: true }).click();
  await expect(vorschlagen).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);

  await vorschlagen.click();
  await expect.poll(() => offen.length).toBe(2);
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/681-fenster.png` });
  await dialog.getByRole("button", { name: de["neues_thema.schliessen"] }).click();
  const anzeige = page.locator("button.hintergrundarbeit");
  await expect(anzeige).toHaveText(de["hintergrund.arbeit.laeuft"]);
  await anzeige.click();
  const liste = page.getByRole("dialog", { name: de["hintergrund.arbeit.titel"] });
  await expect(liste.getByText("Lernziele für Herz")).toBeVisible();
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/681-laeuft.png` });

  offen[1]?.();
  await expect(anzeige).toHaveText(de["hintergrund.arbeit.fertig"]);
  // Am Handy bleibt die Liste ganz im Bild.
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 800 });
  await anzeige.click();
  expect((await liste.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/681-handy.png` });
  await liste.getByText("Lernziele für Herz").click();
  await expect(page.getByRole("dialog", { name: de["lernziele.ergaenzen"] }).getByText(ZIEL.wortlaut)).toBeVisible();
  await expect(anzeige).toHaveCount(0);
});

test("nach dem Neuladen zeigt die Kopfleiste, was der Server noch tut, und bricht es ab", async ({ person: { page } }) => {
  const thema = await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } });
  const { id } = (await thema.json()) as { id: string };
  let laeuft = true;
  await page.route("**/api/vorgaenge**", (route) => {
    if (route.request().method() === "DELETE") laeuft = false;
    return route.fulfill({ json: laeuft ? [{ weg: `/themen/${id}/lernziele/vorschlag`, stand: "laeuft" }] : [] });
  });
  await page.reload();
  const anzeige = page.locator("button.hintergrundarbeit");
  await anzeige.click();
  await page.getByRole("dialog", { name: de["hintergrund.arbeit.titel"] }).getByRole("button", { name: de["hintergrund.abbrechen"], exact: true }).click();
  await expect(anzeige).toHaveCount(0);
  expect(laeuft).toBe(false);
});
