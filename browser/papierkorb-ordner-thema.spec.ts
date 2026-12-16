import { notizKurzSchema, notizSchema, ordnerSchema, themaSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 190: "Löschen" an einem Thema fragt nach, nennt, was immer mitgeht, und lässt wählen, was sonst mitgeht.
// × an einem Ordner legt ihn samt Inhalt in den Papierkorb. Im Papierkorb steht nur das Thema oder der Ordner.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("ein Thema mit gewählter Notiz in den Papierkorb legen und zurückholen", async ({ person: { page } }) => {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Niere" } })).json());
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel: "Nephron", themaId: thema.id } });
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Niere", exact: true }).click();

  await page.getByRole("main").getByRole("button", { name: de["loeschen"] }).click();
  const rueckfrage = page.getByRole("alertdialog", { name: de["loeschen"] });
  await expect(rueckfrage).toContainText(de["thema.loeschen_frage"].replace("{lernziele}", "0").replace("{termine}", "0").replace("{karten}", "0"));
  const wahl = rueckfrage.getByRole("checkbox", { name: de["thema.loeschen_notizen"].replace("{n}", "1") });
  await expect(wahl).not.toBeChecked();
  await wahl.check();
  await rueckfrage.getByRole("button", { name: de["loeschen"] }).click();
  await expect(page.getByText(de["thema.geloescht"].replace("{name}", "Niere"))).toBeVisible();

  const leiste = await leisteOeffnen(page);
  await expect(leiste.getByRole("button", { name: "Niere", exact: true })).toBeHidden();
  await leiste.getByRole("button", { name: de["papierkorb"] }).click();
  const liste = page.getByRole("main").getByRole("listitem");
  await expect(liste).toHaveCount(1);
  await expect(liste).toContainText(`Niere${de["papierkorb.art.thema"]}`);
  await liste.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();
  await expect(page.getByRole("main")).toContainText(de["papierkorb.leer"]);

  const notizen = notizKurzSchema.array().parse(await (await page.request.get("/api/notizen")).json());
  expect(notizen.map((n) => [n.id, n.themaId])).toEqual([[notiz.id, thema.id]]);
});

test("× am Ordner legt ihn nach Rückfrage samt Inhalt in den Papierkorb", async ({ person: { page } }) => {
  const ordner = ordnerSchema.parse(await (await page.request.post("/api/ordner", { headers: ursprung, data: { name: "Kardio" } })).json());
  await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz", ordnerId: ordner.id } });
  await page.reload();
  const nav = await leisteOeffnen(page);
  const zeile = nav.getByRole("button", { name: /Kardio/ }).locator("xpath=..");

  await zeile.getByRole("button", { name: de["leiste.ordner_loeschen"] }).click();
  const rueckfrage = nav.getByRole("alertdialog", { name: de["leiste.ordner_loeschen"] });
  await expect(rueckfrage).toContainText(de["leiste.ordner_loeschen_frage"].replace("{name}", "Kardio"));
  await rueckfrage.getByRole("button", { name: de["loeschen"] }).click();

  await expect(nav.getByRole("button", { name: /Kardio/ })).toBeHidden();
  await expect(nav.getByRole("button", { name: "Herz", exact: true })).toBeHidden();
  await nav.getByRole("button", { name: de["papierkorb"] }).click();
  const liste = page.getByRole("main").getByRole("listitem");
  await expect(liste).toHaveCount(1);
  await expect(liste).toContainText("Kardio");
});
