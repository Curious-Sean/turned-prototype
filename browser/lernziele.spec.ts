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
