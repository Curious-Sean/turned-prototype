import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 35: Themenseite komplett. Lernziele mit Stand, Spalte "Wichtig" und Haken "Kann ich", Plan der Lernziele,
// Minuten bis alles sitzt und Grafik "Sicherheit gegen Ergebnis", wie im Mockup.

const LERNZIELE = [
  { wortlaut: "die Ursachen der Herzinsuffizienz nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
  { wortlaut: "die Stadien nach NYHA einteilen", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] },
];

test("Lernziele mit Stand, Priorität per Klick, selbst abhaken, Plan und Minuten bis alles sitzt", async ({
  person: { page },
  baseURL,
}) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  const { id } = (await thema.json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: LERNZIELE } });
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();

  const lernziele = page.getByRole("region", { name: de["lernziele.titel"] });
  const zeilen = lernziele.getByRole("listitem");
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.nth(0)).toContainText(de["stand.open"]);
  // Zwei offene Lernziele zu je 15 Minuten.
  await expect(page.getByTitle(de["thema.bis_alles_sitzt"].replace("{zeit}", "30 min"))).toHaveText(/30 min/);

  const wichtig = zeilen.nth(0).getByRole("button", { name: new RegExp(de["lernziele.wichtig"]) });
  await expect(wichtig).toHaveText(de["prioritaet.normal"]);
  await wichtig.click();
  await expect(wichtig).toHaveText(de["prioritaet.hoch"]);
  await wichtig.click();
  await expect(wichtig).toHaveText(de["prioritaet.niedrig"]);

  const haken = zeilen.nth(0).getByRole("checkbox", { name: de["lernziele.kann_ich"] });
  await haken.click();
  await expect(haken).toBeChecked();
  await expect(zeilen.nth(0)).toContainText(de["stand.selbst"]);
  await expect(page.getByTitle(de["thema.bis_alles_sitzt"].replace("{zeit}", "15 min"))).toBeVisible();

  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  const zeilenNeu = page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem");
  await expect(zeilenNeu.nth(0).getByRole("button", { name: new RegExp(de["lernziele.wichtig"]) })).toHaveText(
    de["prioritaet.niedrig"],
  );
  await expect(zeilenNeu.nth(0).getByRole("checkbox", { name: de["lernziele.kann_ich"] })).toBeChecked();
  await zeilenNeu.nth(0).getByRole("checkbox", { name: de["lernziele.kann_ich"] }).click();
  await expect(zeilenNeu.nth(0)).toContainText(de["stand.open"]);

  // Plan: ein Kasten pro Lernziel, L2 baut auf L1 auf.
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  await expect(plan.getByText("L1 · offen")).toBeVisible();
  await expect(plan.getByText("L2 · offen")).toBeVisible();

  const grafik = page.getByRole("region", { name: de["sicherheit.titel"] });
  await expect(grafik.getByText(de["sicherheit.zu_wenig"])).toBeVisible();
});

// Ticket 168: Die Person bearbeitet den Plan wie im Mockup. Ziehen setzt einen Pfeil, antippen entfernt ihn, die Zahl
// ändert den Schritt, ohne Schritt liegt ein Lernziel in der Zwischenablage. "Vorschlag von Turny" setzt zurück.
test("Plan bearbeiten: Pfeil ziehen und entfernen, Schritt ändern, Zwischenablage, zurücksetzen", async ({
  person: { page },
  baseURL,
}) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Nephrologie" } });
  const { id } = (await thema.json()) as { id: string };
  const ohneGrundlagen = LERNZIELE.map((l) => ({ ...l, grundlagen: [] }));
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: ohneGrundlagen } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Nephrologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  const kasten = (kurz: string) => plan.locator("[data-lz]").filter({ hasText: `${kurz} · ` });
  const zurueck = page.getByRole("button", { name: de["lernziele.plan_zuruecksetzen"] });
  await expect(zurueck).toBeHidden();

  // L2 auf L1 ziehen: L1 baut auf L2 auf, hat aber den früheren Schritt. Der Pfeil zeigt rückwärts.
  const von = await kasten("L2").boundingBox();
  const nach = await kasten("L1").boundingBox();
  if (!von || !nach) throw new Error("Kein Kasten");
  await page.mouse.move(von.x + von.width / 2, von.y + von.height / 2);
  await page.mouse.down();
  await page.mouse.move(nach.x + nach.width / 2, nach.y + nach.height / 2, { steps: 5 });
  await page.mouse.up();
  const pfeil = plan.getByRole("button", { name: /L2 → L1/ });
  await expect(pfeil).toHaveAccessibleName(new RegExp(de["lernziele.plan_rueckwaerts"]));
  await expect(zurueck).toBeVisible();

  await pfeil.focus();
  await page.keyboard.press("Enter");
  await expect(pfeil).toHaveCount(0);

  // L2 in die Zwischenablage, nach dem Neuladen liegt es noch dort.
  await kasten("L2").getByRole("combobox", { name: de["lernziele.plan_schritt"] }).selectOption("");
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Nephrologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const ablage = page.getByRole("group", { name: de["lernziele.plan_zwischenablage"] });
  await expect(ablage.getByText(`L2 · ${de["lernziele.plan_ohne_schritt"]}`)).toBeVisible();

  await zurueck.click();
  await expect(ablage).toBeHidden();
  await expect(kasten("L2").getByRole("combobox", { name: de["lernziele.plan_schritt"] })).toHaveValue("2");
  await expect(zurueck).toBeHidden();
});
