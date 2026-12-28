import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 559: Die Themenseite zeigt höchstens 15 Lernziele, dazu jedes, das gerade neu oder in Arbeit ist.

test("ab dem 16. Lernziel klappt die Liste auf und zu, Neues und Bearbeitetes bleibt stehen", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  const { id } = (await thema.json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, {
    headers: kopf,
    data: {
      lernziele: Array.from({ length: 17 }, (_, i) => ({
        wortlaut: `Befund ${String(i + 1)} deuten`,
        denkstufe: "remember",
        erkennbarAn: "",
        grundlagen: [],
      })),
    },
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  const lernziele = page.getByRole("region", { name: de["lernziele.titel"] });
  const zeilen = lernziele.getByRole("listitem");
  const weniger = lernziele.getByRole("button", { name: "Weniger anzeigen" });

  await expect(zeilen).toHaveCount(15);
  await lernziele.getByRole("button", { name: "Alle 17 anzeigen" }).click();
  await expect(zeilen).toHaveCount(17);
  await weniger.press("Enter");
  await expect(zeilen).toHaveCount(15);

  // Ein neues Lernziel steht am Ende der Liste und trotzdem gleich da.
  await lernziele.getByRole("button", { name: de["lernziele.ergaenzen"] }).click();
  const dialog = page.getByRole("dialog", { name: de["lernziele.ergaenzen"] });
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("ein EKG selbst befunden");
  await dialog.getByRole("button", { name: de["karten.speichern"] }).click();
  await expect(zeilen).toHaveCount(16);
  await expect(zeilen.last()).toContainText("ein EKG selbst befunden");

  // Das 16. Lernziel ist in Arbeit, Zuklappen verwirft die Eingabe nicht.
  await lernziele.getByRole("button", { name: "Alle 18 anzeigen" }).press("Enter");
  await zeilen.nth(15).getByRole("button", { name: de["lernziele.bearbeiten"] }).click();
  const feld = zeilen.nth(15).getByRole("textbox", { name: de["lernziele.spalte.lernziel"] });
  await feld.fill("Befund 16 neu deuten");
  await weniger.click();
  await expect(zeilen).toHaveCount(17);
  await expect(feld).toHaveValue("Befund 16 neu deuten");
});
