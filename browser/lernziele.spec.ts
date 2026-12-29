import { terminSchema, themenUebersichtSchema } from "../src/shared/schemas";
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
  let anfragen = 0;
  let antworten = () => {};
  const frei = new Promise<void>((fertig) => {
    antworten = fertig;
  });
  await page.route("**/lernziele/vorschlag", async (route) => {
    anfragen += 1;
    await frei;
    await route.fulfill({ json: VORSCHLAG });
  });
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

  // Ticket 645: Turny sucht erst auf Klick, und solange steht da, dass er sucht.
  await expect(dialog.getByRole("button", { name: de["neue_session.vorschlagen"] })).toBeVisible();
  expect(anfragen).toBe(0);
  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "skript.txt" })).toBeInViewport();
  if (process.env["TURNED_BILDER"]) await page.screenshot({ path: "test-results/lernziele-laden.png" });
  antworten();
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
  await expect(dialog.getByRole("button", { name: de["lernziele.dokument_hochladen"] })).toBeVisible();
  await expect(dialog.getByRole("button", { name: de["lernziele.ohne_dokument"] })).toBeVisible();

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

  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();
  const marken = dialog.locator(".lernziel-marke");
  await expect(marken).toHaveCount(4);
  await expect(marken).toHaveText(["S. 1", "S. 1", "S. 1", "S. 1"]);
  const flaechen = await marken.evaluateAll((alle) => alle.map((m) => getComputedStyle(m).backgroundColor));
  // Ticket 255: die Farben zum Hervorheben in Notizen, zuerst Gelb, dann Orange.
  const gelb = "rgba(224, 172, 0, 0.28)";
  const orange = "rgba(236, 117, 0, 0.28)";
  expect(flaechen).toEqual([gelb, gelb, orange, "rgba(0, 0, 0, 0)"]);
});

// Ticket 561, entschieden am 27.12.2026 vom Gründer.
test("Zurück ab Lernziele: ein Thema mit neuem Namen und Termin, eigene Lernziele bleiben, ein Dokument bringt Vorschläge", async ({
  person: { page },
}) => {
  await page.route("**/lernziele/vorschlag", (route) => route.fulfill({ json: VORSCHLAG }));
  await page.route("**/kurzbeschreibung", (route) => route.fulfill({ status: 502, json: { code: "turny_fehler" } }));
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  const knopf = (name: string) => dialog.getByRole("button", { name, exact: true });
  const name = dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true });
  await name.fill("Hertz");
  await dialog.getByLabel(de["neues_thema.termin"], { exact: true }).fill("2099-05-01");
  for (let i = 0; i < 3; i++) await knopf(de["neues_thema.weiter"]).click();
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("ein EKG selbst befunden");

  for (let i = 0; i < 3; i++) await knopf(de["neues_thema.zurueck"]).click();
  await name.fill("Herz");
  for (let i = 0; i < 3; i++) await knopf(de["neues_thema.weiter"]).click();

  // Ohne Material führt der erste Weg über denselben Dialog zum Hochladen wie in "Neue Session".
  await knopf(de["lernziele.dokument_hochladen"]).click();
  const upload = page.getByRole("dialog", { name: de["upload.titel"] });
  await upload.getByLabel(de["upload.datei_waehlen"]).setInputFiles(SKRIPT);
  await upload.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await upload.getByRole("button", { name: de["upload.hochladen"], exact: true }).click();
  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();
  await expect(dialog.getByRole("checkbox", { name: /Ursachen der Herzinsuffizienz.*S\. 1/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /ein EKG selbst befunden/ })).toBeChecked();
  await knopf(de["neues_thema.zurueck"]).click();
  await expect(dialog.getByRole("list", { name: de["neues_thema.hochgeladen"] })).toContainText("skript.txt");
  await knopf(de["neues_thema.weiter"]).click();
  await knopf(de["neues_thema.anlegen"]).click();

  await expect(page.getByRole("heading", { level: 1, name: "Herz" })).toBeVisible();
  await expect(page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem")).toHaveCount(3);
  const { themen } = themenUebersichtSchema.parse(await (await page.request.get("/api/themen")).json());
  expect(themen.map((x) => x.name)).toEqual(["Herz"]);
  const termine = terminSchema.array().parse(await (await page.request.get("/api/termine")).json());
  expect(termine.map((x) => [x.name, x.datum])).toEqual([[de["neues_thema.termin_name"].replace("{name}", "Herz"), "2099-05-01"]]);
});
