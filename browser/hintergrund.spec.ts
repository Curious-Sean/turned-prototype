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
