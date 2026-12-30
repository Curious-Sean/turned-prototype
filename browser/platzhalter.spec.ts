import { de, expect, test } from "./fixtures";

// Ticket 698: Die App hat nur ein Konto (ADR 0016). Was ein zweites braucht, steht als blasser Platzhalter mit "Später" am
// gewohnten Ort und sagt nach dem Klick, dass es die Funktion noch nicht gibt.

/** Ordner für Bilder zu Ticket 698. */
const BILDER = process.env.TURNED_BILDER_698;

for (const farben of ["light", "dark"] as const) {
  test(`Freunde, Challenge und Link öffnen sind Platzhalter (${farben})`, async ({ person: { page } }) => {
    await page.emulateMedia({ colorScheme: farben });
    const bild = async (name: string) => {
      if (BILDER) await page.screenshot({ path: `${BILDER}/${name}-${farben}.png`, fullPage: true });
    };
    const platzhalter = async (text: string) => {
      const knopf = page.getByRole("button", { name: `${text} ${de["attrappe.spaeter"]}`, exact: true });
      await knopf.click();
      await expect(page.getByRole("status")).toHaveText("Diese Funktion gibt es noch nicht.");
      await page.getByRole("button", { name: de["attrappe.schliessen"], exact: true }).click();
    };

    await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
    await expect(page.getByRole("region", { name: de["profil.freunde"] })).toContainText(de["attrappe.spaeter"]);
    await bild("profil");
    await platzhalter(de["freunde.einladen"]);

    await page.getByRole("button", { name: de["profil.zurueck"] }).click();
    await page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
    await expect(page.getByRole("button", { name: de["e_learning.erstellen"] })).toBeEnabled();
    await bild("gemeinsam");
    await platzhalter(de["challenge.titel"]);
    await page.getByRole("button", { name: `${de["e_learning.link_oeffnen"]} ${de["attrappe.spaeter"]}` }).click();
    await expect(page.getByRole("status")).toBeVisible();
    await bild("gemeinsam-geklickt");
  });
}

test("Ein Einladungslink und ein Link zu einem E-Learning sagen, dass es die Funktion noch nicht gibt", async ({ person: { page } }) => {
  for (const pfad of ["/einladung/abc", "/e/abc"]) {
    await page.goto(pfad);
    await expect(page.getByText(de["attrappe.hinweis"])).toBeVisible();
    await page.getByRole("button", { name: de["freunde.zur_uebersicht"] }).click();
    await expect(page).toHaveURL(/\/$/);
  }
});
