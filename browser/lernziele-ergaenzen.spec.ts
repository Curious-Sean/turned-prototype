import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 274: Auf der Themenseite ergänzt die Person Lernziele in einem bestehenden Thema, selbst oder aus Turnys
// Vorschlag. Turny ist im Browser-Test nicht erreichbar, den Vorschlag liefert eine abgefangene Antwort.

const WEITERE = [
  { wortlaut: "die Stadien nach NYHA einteilen", denkstufe: "apply", erkennbarAn: "Du ordnest einen Fall einem Stadium zu.", fundstelle: "S. 1", grundlagen: [] },
  { wortlaut: "die Wirkung von Diuretika erklären", denkstufe: "understand", erkennbarAn: "Du erklärst die Vorlast.", fundstelle: null, grundlagen: [0] },
];

test("eigenes Lernziel und Turnys Vorschlag ergänzen, erst Speichern legt sie an", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  const { id } = (await thema.json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, {
    headers: kopf,
    data: { lernziele: [{ wortlaut: "Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  let aufrufe = 0;
  await page.route("**/lernziele/vorschlag", (route) => {
    aufrufe += 1;
    return route.fulfill({ json: WEITERE });
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  const lernziele = page.getByRole("region", { name: de["lernziele.titel"] });
  const eintraege = lernziele.getByRole("listitem");
  await expect(eintraege).toHaveCount(1);

  // Abbrechen lässt nichts im Thema zurück.
  await lernziele.getByRole("button", { name: de["lernziele.ergaenzen"] }).click();
  const dialog = page.getByRole("dialog", { name: de["lernziele.ergaenzen"] });
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("verworfen");
  await dialog.getByRole("button", { name: de["karten.abbrechen"] }).click();
  await expect(dialog).toBeHidden();
  await expect(eintraege).toHaveCount(1);

  await lernziele.getByRole("button", { name: de["lernziele.ergaenzen"] }).click();
  const eigenes = dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] });
  await expect(eigenes).toHaveValue("");
  await eigenes.fill("ein EKG selbst befunden");
  await eigenes.press("Enter");
  await expect(dialog.getByRole("checkbox", { name: /ein EKG selbst befunden/ })).toBeChecked();
  // Turny schlägt erst auf Klick vor.
  expect(aufrufe).toBe(0);
  await dialog.getByRole("button", { name: de["lernziele.weitere_vorschlagen"] }).click();
  await expect(dialog.getByRole("checkbox", { name: /die Stadien nach NYHA einteilen/ })).toBeVisible();
  await dialog.getByRole("checkbox", { name: /die Wirkung von Diuretika erklären/ }).uncheck();
  await expect(eintraege).toHaveCount(1);
  await dialog.getByRole("button", { name: de["karten.speichern"] }).click();

  await expect(dialog).toBeHidden();
  await expect(eintraege).toHaveCount(3);
  await expect(eintraege.nth(1)).toContainText("L2");
  await expect(eintraege.nth(1)).toContainText("die Stadien nach NYHA einteilen");
  await expect(eintraege.nth(2)).toContainText("ein EKG selbst befunden");
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  // Der Plan kürzt lange Wortlaute.
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  await expect(plan.getByText("ein EKG selbst befunden")).toBeVisible();
  await expect(plan.getByText("die Stadien nach NYHA")).toBeVisible();
});

test("findet Turny nichts Weiteres, sagt das Fenster es", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  await page.route("**/lernziele/vorschlag", (route) => route.fulfill({ json: [] }));
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("button", { name: de["lernziele.ergaenzen"] }).click();
  const dialog = page.getByRole("dialog", { name: de["lernziele.ergaenzen"] });
  await dialog.getByRole("button", { name: de["lernziele.weitere_vorschlagen"] }).click();
  await expect(dialog.getByText(de["lernziele.weitere_keine"])).toBeVisible();
});
