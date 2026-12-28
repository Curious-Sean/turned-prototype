import { pdfBauen } from "../test/pdf";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 07: Upload über den Dialog "Dokument hinzufügen" und Einlesen über die echte Warteschlange mit pg-boss.

const SKRIPT = { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfBauen([{ zeilen: ["Herzinsuffizienz"] }, { zeilen: ["Therapie"] }])) };

test("PDF hochladen: erst mit Datei und Häkchen, danach in der Liste", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  const dokumente = page.getByRole("region", { name: de["dokumente.titel"] });

  await dokumente.getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  const hochladen = dialog.getByRole("button", { name: de["upload.hochladen"] });
  await expect(hochladen).toBeDisabled();
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(SKRIPT);
  await expect(dialog.getByText("skript.pdf")).toBeVisible();
  await expect(hochladen).toBeDisabled();
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await hochladen.click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("PDF hinzugefügt · 2 S. · geht ganz in den Kontext");
  await expect(dokumente.getByText("skript.pdf")).toBeVisible();
  // Bis der Worker fertig ist, steht "wird eingelesen" dahinter. Die Liste fragt alle 2 s nach.
  await expect(dokumente.getByText("PDF · 2 S.", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("ein gescanntes PDF ohne Textschicht zeigt eine Meldung", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Radiologie");
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Radiologie", exact: true }).click();
  const dokumente = page.getByRole("region", { name: de["dokumente.titel"] });

  await dokumente.getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  const scan = Buffer.from(pdfBauen([{ bild: true }]));
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: scan });
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();

  // Der Worker liest im Hintergrund ein. Die Liste fragt nach, bis er fertig ist.
  await expect(dokumente.getByRole("alert")).toHaveText(de["dokumente.status.ohne_textschicht"], { timeout: 15_000 });
});

test("Neues Thema mit Material: das Dokument steht danach auf der Themenseite", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Pharmakologie");
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();

  // Turny ist im Browser-Test nicht erreichbar. Der Vorschlag bleibt leer, das Dokument zählt hier allein.
  await page.route("**/lernziele/vorschlag", (route) => route.fulfill({ json: [] }));

  await dialog.getByLabel(de["neues_thema.material_datei"]).setInputFiles(SKRIPT);
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await expect(dialog.getByRole("alert")).toHaveText(de["neues_thema.nicht_vertraulich_fehlt"]);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await expect(dialog.getByText(de["lernziele.aus_datei"].replace("{datei}", "skript.pdf"))).toBeVisible();
  await dialog.getByRole("button", { name: de["neues_thema.anlegen"] }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Pharmakologie" })).toBeVisible();
  await expect(page.getByRole("region", { name: de["dokumente.titel"] }).getByText("skript.pdf")).toBeVisible();
});
