import { de, expect, test } from "./fixtures";

// Ticket 11: Schritt "Lernziele" in "Neues Thema". Turny ist im Browser-Test nicht erreichbar, den Vorschlag liefert
// eine abgefangene Antwort. Gespeichert wird über den echten Server.

const SKRIPT = { name: "skript.txt", mimeType: "text/plain", buffer: Buffer.from("Herzinsuffizienz und ihre Therapie.") };

const VORSCHLAG = [
  {
    wortlaut: "die Ursachen der Herzinsuffizienz nennen",
    denkstufe: "remember",
    erkennbarAn: "Du zählst drei Ursachen auf.",
    fundstelle: "S. 1",
    grundlagen: [],
  },
  {
    wortlaut: "die Stadien nach NYHA einteilen",
    denkstufe: "apply",
    erkennbarAn: "Du ordnest einen Fall einem Stadium zu.",
    fundstelle: "S. 1",
    grundlagen: [0],
  },
];

test("Vorschlag abwählen, eigenes ergänzen, auf der Themenseite mit Kurznummer und erkennbar an", async ({
  person: { page },
}) => {
  await page.route("**/lernziele/vorschlag", (route) => route.fulfill({ json: VORSCHLAG }));
  await page.route("**/kurzbeschreibung", (route) => route.fulfill({ status: 502, json: { code: "turny_fehler" } }));
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Herzinsuffizienz");
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByLabel(de["neues_thema.material_datei"]).setInputFiles(SKRIPT);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();

  await expect(dialog.getByText(de["lernziele.aus_datei"].replace("{datei}", "skript.txt"))).toBeVisible();
  await dialog.getByRole("checkbox", { name: /die Stadien nach NYHA einteilen/ }).uncheck();
  const eigenes = dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] });
  await eigenes.fill("ein EKG selbst befunden");
  await eigenes.press("Enter");
  await expect(dialog.getByRole("checkbox", { name: /ein EKG selbst befunden/ })).toBeChecked();
  await expect(dialog.getByText(de["lernziele.eigenes"], { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: de["neues_thema.anlegen"] }).click();

  await expect(dialog).toBeHidden();
  const lernziele = page.getByRole("region", { name: de["lernziele.titel"] });
  const eintraege = lernziele.getByRole("listitem");
  await expect(eintraege).toHaveCount(2);
  await expect(eintraege.nth(0)).toContainText("L1");
  await expect(eintraege.nth(0)).toContainText("die Ursachen der Herzinsuffizienz nennen");
  await expect(eintraege.nth(0)).toContainText(de["lernziele.erkennbar"].replace("{text}", "Du zählst drei Ursachen auf."));
  await expect(eintraege.nth(1)).toContainText("L2");
  await expect(eintraege.nth(1)).toContainText(de["lernziele.erkennbar"].replace("{text}", de["lernziele.erkennbar_offen"]));
});

test("ohne Material: Schliessen in Schritt 4 behält das Thema ohne Lernziele", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Statistik");
  for (let i = 0; i < 3; i++) await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await expect(dialog.getByText(de["lernziele.keine"])).toBeVisible();
  await expect(dialog.getByRole("button", { name: de["lernziele.allgemein_holen"] })).toBeVisible();
  await expect(dialog.getByRole("button", { name: de["neues_thema.zurueck"] })).toHaveCount(0);

  await dialog.getByRole("button", { name: de["neues_thema.schliessen"] }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Statistik" })).toBeVisible();
  await expect(page.getByRole("region", { name: de["lernziele.titel"] }).getByText(de["lernziele.keine"])).toBeVisible();
});

test("zwei Dokumente: die Fundstelle trägt eine Farbe je Dokument, ohne Dokument sieht sie aus wie bisher, Ticket 196", async ({
  person: { page },
}) => {
  // "Neues Thema" nimmt eine Datei. Die abgefangene Antwort spielt ein Thema mit zwei Dokumenten.
  const ziel = (wortlaut: string, dokument?: number) => ({
    wortlaut,
    denkstufe: "remember",
    erkennbarAn: "Du nennst es.",
    fundstelle: "S. 1",
    ...(dokument === undefined ? {} : { dokument }),
    grundlagen: [],
  });
  const vorschlag = [ziel("Ursachen nennen", 0), ziel("Stadien nennen", 0), ziel("Digoxin erklären", 1), ziel("Symptome nennen")];
  await page.route("**/lernziele/vorschlag", (route) => route.fulfill({ json: vorschlag }));
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Herzinsuffizienz");
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByLabel(de["neues_thema.material_datei"]).setInputFiles(SKRIPT);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();

  const marken = dialog.locator(".lernziel-marke");
  await expect(marken).toHaveCount(4);
  await expect(marken).toHaveText(["S. 1", "S. 1", "S. 1", "S. 1"]);
  const flaechen = await marken.evaluateAll((alle) => alle.map((m) => getComputedStyle(m).backgroundColor));
  // Ticket 255: die Farben zum Hervorheben in Notizen, zuerst Gelb, dann Orange.
  const gelb = "rgba(224, 172, 0, 0.28)";
  const orange = "rgba(236, 117, 0, 0.28)";
  expect(flaechen).toEqual([gelb, gelb, orange, "rgba(0, 0, 0, 0)"]);
});
