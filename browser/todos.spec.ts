import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 108: Todos unter Inhalte, Rubrik "Todos". Ein Klick auf den Ring schaltet den Zustand weiter, ein Todo mit
// Datum steht im Kalender.

/** Das Datum in `tage` Tagen als JJJJ-MM-TT, in Ortszeit wie im Browser. */
function inTagen(tage: number): string {
  const d = new Date();
  d.setDate(d.getDate() + tage);
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

test("Todo anlegen, weiterschalten und im Kalender finden", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.todos"]}`) }).click();
  const seite = page.getByRole("main");
  await expect(seite.getByRole("heading", { level: 1, name: de["leiste.inhalte.todos"] })).toBeVisible();

  await seite.getByRole("button", { name: de["todo.neu"] }).click();
  await seite.getByRole("textbox", { name: de["todo.titel"] }).fill("Skript drucken");
  await seite.getByRole("radio", { name: de["todo.prioritaet.hoch"] }).click();
  await seite.getByLabel(de["todo.faellig"]).fill(inTagen(1));
  await seite.getByRole("button", { name: de["todo.speichern"] }).click();

  const liste = seite.getByRole("list", { name: de["leiste.inhalte.todos"] });
  await expect(liste.getByText("Skript drucken")).toBeVisible();
  await expect(liste.getByRole("img", { name: /Hoch/ })).toBeVisible();
  await liste.getByRole("button", { name: new RegExp(`^${de["todo.zustand.offen"]}`) }).click();
  await expect(liste.getByRole("button", { name: new RegExp(`^${de["todo.zustand.in_bearbeitung"]}`) })).toBeVisible();

  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await kalender.locator(".kalender-tag").filter({ has: page.locator(".kalender-marke.todo") }).click();
  await expect(kalender.getByText("Skript drucken")).toBeVisible();
  await kalender.getByRole("button", { name: new RegExp(`^${de["todo.zustand.in_bearbeitung"]}`) }).click();
  await expect(kalender.getByRole("button", { name: new RegExp(`^${de["todo.zustand.erledigt"]}`) })).toBeVisible();
});
