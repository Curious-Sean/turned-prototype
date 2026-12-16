import type { Page } from "@playwright/test";
import { ichSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 40: das Fenster "Einstellungen" aus dem Fuss der Seitenleiste, wie im Mockup (04-oberflaeche.md, "Einstellungen").

async function oeffnen(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await expect(fenster).toBeVisible();
  return fenster;
}

async function ich(page: Page) {
  return ichSchema.parse(await (await page.request.get("/api/ich")).json());
}

test("Schalter und Zahlen speichern sofort und gelten nach dem Neuladen", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  const countdown = fenster.getByRole("switch", { name: de["einstellungen.countdown"] });
  await expect(countdown).toHaveAttribute("aria-checked", "false");
  await countdown.click();
  await fenster.getByRole("spinbutton", { name: de["einstellungen.zeitlimite"] }).fill("45");
  await fenster.getByRole("switch", { name: de["einstellungen.xp"] }).click();
  await fenster.getByRole("spinbutton", { name: de["einstellungen.erscheint_nach"] }).fill("12");
  // Ticket 154: Standard aus.
  const alleThemen = fenster.getByRole("switch", { name: de["einstellungen.karteikarten_alle_themen"] });
  await expect(alleThemen).toHaveAttribute("aria-checked", "false");
  await alleThemen.click();

  await expect.poll(async () => {
    const i = await ich(page);
    return [i.countdown, i.countdownSekunden, i.xpAnzeigen, i.zwischenfrageSekunden, i.karteikartenAlleThemen];
  }).toEqual([true, 45, false, 12, true]);

  await page.reload();
  const wieder = await oeffnen(page);
  await expect(wieder.getByRole("switch", { name: de["einstellungen.countdown"] })).toHaveAttribute("aria-checked", "true");
  await expect(wieder.getByRole("spinbutton", { name: de["einstellungen.zeitlimite"] })).toHaveValue("45");
});

test("Turnys Art: Häkchen und eigener Text speichern und gelten nach dem Neuladen", async ({ person: { page } }) => {
  // Ticket 90, 04-oberflaeche.md, "Einstellungen". Fehlt im Mockup.
  const fenster = await oeffnen(page);
  await expect(fenster.getByLabel(de["einstellungen.art_hilfe"])).toBeVisible();
  await fenster.getByRole("checkbox", { name: de["einstellungen.art_ermutigend"] }).check();
  const text = fenster.getByRole("textbox", { name: de["einstellungen.art_eigener_text"] });
  await text.fill("Sprich mich mit Du an.");
  await text.blur();

  await expect.poll(async () => {
    const i = await ich(page);
    return [i.turnyBegeistert, i.turnyErmutigend, i.turnyEigenerText];
  }).toEqual([false, true, "Sprich mich mit Du an."]);

  await page.reload();
  const wieder = await oeffnen(page);
  await expect(wieder.getByRole("checkbox", { name: de["einstellungen.art_ermutigend"] })).toBeChecked();
  await expect(wieder.getByRole("checkbox", { name: de["einstellungen.art_begeistert"] })).not.toBeChecked();
  await expect(wieder.getByRole("textbox", { name: de["einstellungen.art_eigener_text"] })).toHaveValue("Sprich mich mit Du an.");
});

test("Daten herunterladen liefert das ZIP", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  await fenster.getByRole("button", { name: de["einstellungen.konto"] }).click();
  const download = page.waitForEvent("download");
  await fenster.getByRole("link", { name: de["einstellungen.herunterladen"] }).click();
  expect((await download).suggestedFilename()).toMatch(/^turned-daten-\d{4}-\d{2}-\d{2}\.zip$/);
});

// Ticket 165: Die Rückfrage weist auf den Export hin und verlangt das Passwort (04-oberflaeche.md, "Einstellungen").
async function loeschenFragen(page: Page) {
  const fenster = await oeffnen(page);
  await fenster.getByRole("button", { name: de["einstellungen.konto"] }).click();
  await fenster.getByRole("button", { name: de["einstellungen.loeschen"] }).click();
  const rueckfrage = fenster.getByRole("group", { name: de["einstellungen.loeschen"] });
  await expect(rueckfrage.getByText(de["einstellungen.loeschen_frage"])).toBeVisible();
  return { fenster, rueckfrage };
}

test("Die Rückfrage zum Löschen lädt die Daten mit einem Klick herunter", async ({ person: { page } }) => {
  const { rueckfrage } = await loeschenFragen(page);
  const download = page.waitForEvent("download");
  await rueckfrage.getByRole("link", { name: de["einstellungen.herunterladen"] }).click();
  expect((await download).suggestedFilename()).toMatch(/^turned-daten-\d{4}-\d{2}-\d{2}\.zip$/);
  expect((await page.request.get("/api/ich")).status()).toBe(200);
});

test("Konto löschen fragt nach, löscht erst mit dem richtigen Passwort und zeigt die Anmeldung", async ({ person: { page, passwort } }) => {
  const { fenster, rueckfrage } = await loeschenFragen(page);
  await rueckfrage.getByRole("button", { name: de["einstellungen.abbrechen"] }).click();
  await expect(rueckfrage).toBeHidden();

  await fenster.getByRole("button", { name: de["einstellungen.loeschen"] }).click();
  const feld = rueckfrage.getByLabel(de["einstellungen.loeschen_passwort"]);
  await feld.fill(`${passwort}x`);
  await rueckfrage.getByRole("button", { name: de["einstellungen.loeschen_bestaetigen"] }).click();
  await expect(rueckfrage.getByText(de["einstellungen.falsches_passwort"])).toBeVisible();
  expect((await page.request.get("/api/ich")).status()).toBe(200);

  await feld.fill(passwort);
  await rueckfrage.getByRole("button", { name: de["einstellungen.loeschen_bestaetigen"] }).click();
  await expect(page.getByRole("heading", { name: de["login.titel"] })).toBeVisible();
  expect((await page.request.get("/api/ich")).status()).toBe(401);
});
