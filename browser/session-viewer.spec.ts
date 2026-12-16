import { notizSchema } from "../src/shared/schemas";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 217: Rechts neben dem Gespräch stehen nur "Deine Antwort" und "Viewer". Der Viewer ersetzt die Reiter
// "Mitschrift", "Dokumente" und "Notizen": zuerst eine Übersicht, ein Klick öffnet den Eintrag im ganzen Feld.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("zwei Reiter; der Viewer zeigt Mitschrift, Dokumente und Notizen untereinander und öffnet eine Notiz im ganzen Feld", async ({
  person: { page },
}) => {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel: "Vorlast" } });
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");

  const reiter = page.getByRole("tablist", { name: de["schritt.reiter"] }).getByRole("tab");
  await expect(reiter).toHaveText([de["schritt.reiter.antwort"], de["schritt.reiter.viewer"]]);
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"] }).click();

  const viewer = page.getByRole("tabpanel");
  const abschnitte = viewer.getByRole("region");
  await expect(abschnitte).toHaveCount(3);
  await expect(abschnitte.nth(0)).toHaveAccessibleName(de["viewer.mitschrift"]);
  await expect(abschnitte.nth(1)).toHaveAccessibleName(de["kontext.titel"]);
  await expect(abschnitte.nth(2)).toHaveAccessibleName(de["notizen.reiter.liste"]);
  await expect(viewer.getByRole("button", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();
  await expect(viewer.getByRole("button", { name: de["kontext.hinzufuegen"] })).toBeVisible();

  await abschnitte.nth(2).getByRole("button", { name: "Vorlast", exact: true }).click();
  await expect(viewer.getByRole("region", { name: de["notizen.reiter.liste"] })).toBeHidden();
  await expect(viewer.getByRole("heading", { name: "Vorlast", exact: true })).toBeVisible();
  await expect(viewer.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Vorlast");

  await viewer.getByRole("button", { name: de["viewer.zur_uebersicht"] }).click();
  await expect(abschnitte).toHaveCount(3);
});

test("die Kopfzeile bietet die zuletzt geöffneten Einträge: ein Klick wechselt zwischen Notiz und Mitschrift", async ({
  person: { page },
}) => {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel: "Vorlast" } });
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"] }).click();
  const viewer = page.getByRole("tabpanel");

  await viewer.getByRole("button", { name: de["viewer.mitschrift_eintrag"] }).click();
  await expect(viewer.locator(".mitschrift-text")).toBeVisible();
  await viewer.getByRole("button", { name: de["viewer.zur_uebersicht"] }).click();
  await viewer.getByRole("button", { name: "Vorlast", exact: true }).click();

  const zuletzt = viewer.getByRole("group", { name: de["viewer.zuletzt"] });
  await zuletzt.getByRole("button", { name: de["viewer.mitschrift_eintrag"] }).click();
  await expect(viewer.getByRole("heading", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();
  await expect(viewer.locator(".mitschrift-text")).toBeVisible();

  await zuletzt.getByRole("button", { name: "Vorlast", exact: true }).click();
  await expect(viewer.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Vorlast");
});
