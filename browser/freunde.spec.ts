import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 39: Freunde per Einladungslink (04-oberflaeche.md, "Freunde"). Die eine Person lädt auf der Seite "Streak"
// ein, die andere öffnet den Link, sieht nur den Benutzernamen und bestätigt. Danach stehen beide unter
// "Freunde · diese Woche", mit Streak, XP und ob das Lernzeitziel erreicht ist (Ticket 182). "Blockieren" im XP-Verlauf
// beendet die Freundschaft.

test("Einladen per Link, Bestätigen, Freunde sehen einander, Blockieren trennt beide", async ({ person, zweitePerson }) => {
  const a = person;
  const b = await zweitePerson();

  await a.page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  const freundeA = a.page.getByRole("region", { name: de["profil.freunde"] });
  await freundeA.getByRole("button", { name: de["freunde.einladen"] }).click();
  const link = await freundeA.getByRole("textbox", { name: de["freunde.link"] }).inputValue();
  expect(link).toMatch(/\/einladung\/[A-Za-z0-9_-]+$/);
  await expect(freundeA).toContainText("Gilt 7 Tage und einmal");

  await b.page.goto(link);
  await expect(b.page.getByRole("heading", { name: `${a.benutzername} lädt dich als Freund ein` })).toBeVisible();
  await expect(b.page.getByText(de["freunde.hinweis"])).toBeVisible();
  await b.page.getByRole("button", { name: de["freunde.bestaetigen"] }).click();

  // Nach dem Bestätigen geht es auf die Seite "Streak", mit der einladenden Person unter Freunde.
  const freundeB = b.page.getByRole("region", { name: de["profil.freunde"] });
  await expect(freundeB.getByRole("button", { name: new RegExp(a.benutzername) })).toBeVisible();
  await expect(b.page).toHaveURL(/\/$/);

  await a.page.reload();
  await a.page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  const zeileB = a.page.getByRole("region", { name: de["profil.freunde"] }).getByRole("button", { name: new RegExp(b.benutzername) });
  await expect(zeileB).toContainText("0 XP");
  await expect(zeileB).toContainText(de["freunde.ziel_nicht_erreicht"]);
  await zeileB.click();

  await expect(a.page.getByRole("heading", { name: `XP-Verlauf von ${b.benutzername}` })).toBeVisible();
  await a.page.getByRole("button", { name: de["freunde.blockieren"], exact: true }).click();
  await expect(a.page.getByText("Du kannst es in den Einstellungen unter Konto zurücknehmen", { exact: false })).toBeVisible();
  await a.page.getByRole("button", { name: de["freunde.blockieren_ja"] }).click();

  await expect(a.page.getByRole("status")).toHaveText(`${b.benutzername} ist blockiert`);
  await expect(a.page.getByRole("region", { name: de["profil.freunde"] })).not.toContainText(b.benutzername);
  await b.page.reload();
  await b.page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(b.page.getByRole("region", { name: de["profil.freunde"] }).getByRole("button", { name: /Du/ })).toBeVisible();
  await expect(b.page.getByRole("region", { name: de["profil.freunde"] })).not.toContainText(a.benutzername);

  // Ticket 182: Wer blockiert hat, nimmt es in den Einstellungen zurück. Freunde werden beide erst mit neuer Einladung.
  const nav = await leisteOeffnen(a.page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = a.page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("button", { name: de["einstellungen.konto"] }).click();
  const liste = fenster.getByRole("list", { name: de["einstellungen.blockiert"] });
  await expect(liste).toContainText(b.benutzername);
  await liste.getByRole("button", { name: `${de["einstellungen.blockieren_zuruecknehmen"]} ${b.benutzername}` }).click();
  await expect(a.page.getByRole("status")).toHaveText(`${b.benutzername} ist nicht mehr blockiert`);
  await expect(fenster.getByRole("list", { name: de["einstellungen.blockiert"] })).toBeHidden();
});

test("ein Link, der nicht mehr gilt, sagt das und zeigt keinen Namen", async ({ person: { page } }) => {
  await page.goto("/einladung/gibt-es-nicht");
  await expect(page.getByText(de["freunde.ungueltig"])).toBeVisible();
  await expect(page.getByRole("button", { name: de["freunde.bestaetigen"] })).toBeHidden();
});
