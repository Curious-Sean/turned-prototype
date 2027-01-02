import { de, expect, test } from "./fixtures";

// Ticket 758: In "Neue Session" wählt die Person ganze Lernzielgruppen an und ab.
test("Gruppe an- und abwählen, Zwischenstand, alle abwählen", async ({ person: { page }, baseURL }) => {
  const headers = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers, data: { name: "Kardiologie" } })).json()) as { id: string };
  const lernziele = ["Ursachen", "Stadien", "Therapie", "Prognose", "Notfall"].map((n) => ({ wortlaut: `${n} erklären`, denkstufe: "understand", erkennbarAn: "", grundlagen: [] }));
  await page.request.post(`/api/themen/${id}/lernziele`, { headers, data: { lernziele } });
  const ids = ((await (await page.request.get(`/api/themen/${id}/lernziele`)).json()) as { id: string }[]).map((l) => l.id);
  const gruppen = [
    { id: crypto.randomUUID(), name: "Behandlung", lernziele: ids.slice(2, 5) },
    { id: crypto.randomUUID(), name: "Grundlagen", lernziele: ids.slice(0, 2) },
  ];
  const antwort = await page.request.put(`/api/themen/${id}/lernzielplan`, { headers, data: { schritte: {}, pfeile: [], gruppen } });
  expect(antwort.ok()).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Kardiologie" });
  const kasten = (name: string) => dialog.getByRole("checkbox", { name });
  const liste = dialog.locator(".ziel-wahl");
  await expect(liste.getByRole("listitem")).toHaveText([/Behandlung/, /Therapie/, /Prognose/, /Notfall/, /Grundlagen/, /Ursachen/, /Stadien/]);
  await expect(kasten("Behandlung")).toBeChecked();

  await kasten("Therapie erklären").uncheck();
  await expect(kasten("Behandlung")).toBeChecked({ indeterminate: true });
  await dialog.screenshot({ path: `${process.env.TURNED_BILD_758 ?? "browser/ergebnisse/bilder-758"}/gruppen.png` });
  await kasten("Behandlung").click();
  await expect(kasten("Therapie erklären")).toBeChecked();
  await kasten("Behandlung").click();
  await expect(kasten("Notfall erklären")).not.toBeChecked();
  await expect(kasten("Ursachen erklären")).toBeChecked();
  await dialog.getByRole("button", { name: de["neue_session.alle_abwaehlen"] }).click();
  await expect(liste.getByRole("checkbox", { checked: true })).toHaveCount(0);
});
