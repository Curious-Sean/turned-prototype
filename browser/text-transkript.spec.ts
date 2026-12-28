import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 52: .txt und .md sind Text mit Seiten. Transkript sind sie nur mit Angabe beim Upload, dann mit Zeitstempelformat.

const woerter = (n: number, von = 0) => Array.from({ length: n }, (_, i) => `w${String(i + von)}`).join(" ");

/** Themenseite öffnen und den Dialog "Dokument hinzufügen" mit der Datei füllen, Häkchen gesetzt. */
async function dialogMitDatei(page: Page, thema: string, datei: { name: string; mimeType: string; buffer: Buffer }) {
  await themaVorbereiten(page, thema);
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: thema, exact: true }).click();
  await page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(datei);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  return dialog;
}

/** Lädt über den Dialog hoch, wartet aufs Einlesen und öffnet das Dokument. `hash` gilt beim Öffnen, wie ein Beleg. */
async function hochladenUndOeffnen(
  page: Page,
  datei: { name: string; mimeType: string; buffer: Buffer },
  transkript: boolean,
  hash = "",
) {
  const dialog = await dialogMitDatei(page, "Kardiologie", datei);
  if (transkript) await dialog.getByRole("checkbox", { name: de["upload.transkript"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  await expect(dialog).toBeHidden();
  const dokumente = page.getByRole("region", { name: de["dokumente.titel"] });
  const name = dokumente.getByRole("button", { name: datei.name });
  await expect(name).toBeVisible({ timeout: 15_000 });
  if (hash) {
    await page.evaluate((h) => {
      window.location.hash = h;
    }, hash);
  }
  await name.click();
  await expect(page.getByRole("heading", { level: 1, name: datei.name })).toBeVisible();
}

test("ein .md ohne Angabe ist Text: die Ansicht zeigt Seite 1, auch wenn eine Zeile mit 12:30 beginnt", async ({
  person: { page },
}) => {
  const md = "# Notizen\n\n12:30 Visite auf Station";
  await hochladenUndOeffnen(page, { name: "notizen.md", mimeType: "text/markdown", buffer: Buffer.from(md) }, false);

  const abschnitt = page.getByRole("article");
  await expect(abschnitt).toContainText("Seite 1");
  await expect(abschnitt).toContainText("12:30 Visite auf Station");
  await expect(page.getByRole("link", { name: "00:12:30" })).toHaveCount(0);
});

test("ein Beleg auf Seite 3 eines Texts öffnet die Textansicht an Seite 3", async ({ person: { page } }) => {
  // Zehn Seiten, damit Seite 3 nicht schon beim Öffnen im Bild ist.
  const text = woerter(5000);
  await hochladenUndOeffnen(page, { name: "lang.txt", mimeType: "text/plain", buffer: Buffer.from(text) }, false, "fundstelle=3");

  await expect(page.getByText("Seite 3", { exact: true })).toBeInViewport();
  await expect(page.getByText("Seite 1", { exact: true })).not.toBeInViewport();
});

test("beim Upload von .txt lässt sich Transkript angeben, dann erscheint die Auswahlliste mit Zeilenanfang", async ({
  person: { page },
}) => {
  const pdf = await dialogMitDatei(page, "Kardiologie", { name: "a.vtt", mimeType: "text/vtt", buffer: Buffer.from("WEBVTT") });
  // Bei .vtt gibt es nichts anzugeben, sie sind immer Transkripte.
  await expect(pdf.getByRole("checkbox", { name: de["upload.transkript"] })).toHaveCount(0);

  await pdf.getByLabel(de["upload.datei_waehlen"]).setInputFiles({ name: "v.txt", mimeType: "text/plain", buffer: Buffer.from("12:30 Text") });
  const auswahl = pdf.getByRole("combobox", { name: de["upload.zeitstempelformat"] });
  await expect(auswahl).toHaveCount(0);
  await pdf.getByRole("checkbox", { name: de["upload.transkript"] }).check();

  await expect(auswahl).toHaveValue("zeilenanfang");
  await expect(auswahl.locator("option:checked")).toHaveText(de["upload.zeitstempelformat.zeilenanfang"]);
  // Das eigene Format braucht ein Beispiel.
  await auswahl.selectOption("eigen");
  const hochladen = pdf.getByRole("button", { name: de["upload.hochladen"] });
  await expect(hochladen).toBeDisabled();
  await pdf.getByRole("textbox", { name: de["upload.zeitstempel_beispiel"] }).fill("<00:12:30>");
  await expect(hochladen).toBeEnabled();
});

test("findet der Code im gewählten Format keinen Stempel, sieht die Person nach dem Upload einen Hinweis", async ({
  person: { page },
}) => {
  const dialog = await dialogMitDatei(page, "Kardiologie", {
    name: "notizen.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Termin um 14:30 im Hörsaal"),
  });
  await dialog.getByRole("checkbox", { name: de["upload.transkript"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();

  await expect(page.getByRole("status")).toContainText(de["upload.hinweis.ohne_zeitmarken"]);
});

test("jede Zeitmarke ist in der Textansicht anspringbar, nicht nur die erste pro Seite", async ({ person: { page } }) => {
  // Alle 100 Wörter ein Stempel, 40 Stempel auf 8 Seiten. 00:00:38 ist auf Seite 8 der dritte.
  const zeilen = Array.from({ length: 40 }, (_, i) => `00:${String(i + 1).padStart(2, "0")} ${woerter(100, i * 100)}`);
  await hochladenUndOeffnen(
    page,
    { name: "vorlesung.txt", mimeType: "text/plain", buffer: Buffer.from(zeilen.join("\n")) },
    true,
    "zeitmarke=00:00:38",
  );

  const ziel = page.locator('[data-zeitmarke="00:00:38"]');
  await expect(ziel).toBeInViewport();
  await expect(ziel).toContainText("w3700");
  await expect(page.locator('[data-zeitmarke="00:00:01"]')).not.toBeInViewport();
  // Jede Zeitmarke ist ein Link auf sich selbst, auch die zweite und dritte einer Seite.
  await expect(page.getByRole("link", { name: /^00:00:\d\d$/ })).toHaveCount(40);
  await expect(page.getByRole("link", { name: "00:00:02" })).toHaveAttribute("href", "#zeitmarke=00:00:02");
});
