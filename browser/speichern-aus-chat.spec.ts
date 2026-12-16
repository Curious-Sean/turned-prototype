import { de, expect, leisteOeffnen, sessionMitAntwort, test } from "./fixtures";

// Ticket 104: "Speichern" unter einer Antwort von Turny, siehe 03-lernablauf.md, "Nebenfrage und Visualisieren". Seit
// Ticket 186 nur noch unter einer Antwort mit Diagramm, Text geht in die Mitschrift. Der Plan kommt abgefangen. Turnys Antwort schreibt der Test direkt in die Datenbank,
// bevor die Ansicht das Gespräch zum ersten Mal liest, denn Turny ist im Browser-Test nicht erreichbar.

const ANTWORT = [
  "### Vorlast und Nachlast",
  "Die **Nachlast** ist der Druck, gegen den die Kammer auswirft.",
  "| Grösse | senkt sie |\n| --- | --- |\n| Nachlast | ACE-Hemmer |",
  "<frage>Was ändert sich für das Herz?</frage>",
].join("\n\n");

test("unter einer Antwort mit Text fehlt „Speichern“, Text geht in die Mitschrift (Ticket 186)", async ({ person: { page } }) => {
  await sessionMitAntwort(page, ANTWORT);
  const verlauf = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(verlauf.getByRole("button", { name: de["mitschrift.hinein"], exact: true })).toBeVisible();
  await expect(verlauf.getByRole("button", { name: de["notiz.speichern"], exact: true })).toHaveCount(0);
});

test("„Speichern“ unter einer Antwort mit Diagramm legt es unter Diagramme ab (Ticket 152)", async ({ person: { page } }) => {
  await sessionMitAntwort(page, "So hängt es zusammen:\n\n```mermaid\nflowchart LR\n  A[Vorlast] --> B[Schlagvolumen]\n```");
  const verlauf = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(verlauf.getByText("So hängt es zusammen:")).toBeVisible();

  await verlauf.getByRole("button", { name: de["notiz.speichern"], exact: true }).click();

  await expect(verlauf.getByText(de["notiz.gespeichert"], { exact: true })).toBeVisible();
  await expect(verlauf.getByText(de["diagramm.gespeichert_unter"])).toBeVisible();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: de["leiste.inhalte.diagramme"], exact: true }).click();
  const karte = page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.diagramme"] }).locator("> li");
  await expect(karte).toHaveCount(1);
  await expect(karte).toContainText(de["diagramm.aus_chat"]);
  await expect(karte.getByText(de["inhalte.diagramme.badge.gespeichert"], { exact: true })).toBeVisible();
  await expect(karte.getByRole("img", { name: de["diagramm.bild"] })).toBeVisible();
});

// Ticket 157: "Speichern" ist ein Umschalter (04-oberflaeche.md). Der zweite Klick nimmt das Speichern zurück.

/** Titel der eigenen Notizen der Person, wie der Server sie nennt. */
test("ein zweiter Klick unter einer Antwort mit Diagramm entfernt es aus Diagramme, ein geändertes erst nach der Warnung", async ({
  person: { page },
}) => {
  await sessionMitAntwort(page, "So hängt es zusammen:\n\n```mermaid\nflowchart LR\n  A[Vorlast] --> B[Schlagvolumen]\n```");
  const verlauf = page.getByRole("region", { name: de["schritt.gespraech"] });
  const speichern = verlauf.getByRole("button", { name: de["notiz.speichern"], exact: true });
  const gespeichert = verlauf.getByRole("button", { name: de["notiz.gespeichert"], exact: true });
  const diagramme = async () =>
    ((await (await page.request.get("/api/inhalte/diagramme")).json()) as { id: string; diagramm: { gespeichert: boolean } }[]).filter((e) => e.diagramm.gespeichert);
  await speichern.click();
  await expect(gespeichert).toBeVisible();

  await gespeichert.click();

  await expect(speichern).toBeVisible();
  await expect(verlauf.getByText(de["diagramm.gespeichert_unter"])).toBeHidden();
  expect(await diagramme()).toEqual([]);

  // Wieder speichern, das Diagramm ändern und über die Diagrammansicht zurück ins Gespräch.
  await speichern.click();
  await expect(gespeichert).toBeVisible();
  const [d] = await diagramme();
  const geaendert = await page.request.patch(`/api/diagramme/${d?.id ?? ""}`, {
    headers: { origin: process.env.TURNED_BROWSER_URL ?? "" },
    data: { titel: "Frank-Starling" },
  });
  expect(geaendert.status()).toBe(200);
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: de["leiste.inhalte.diagramme"], exact: true }).click();
  await page.getByRole("main").getByRole("button", { name: de["inhalte.oeffnen"] }).click();
  await page.getByRole("button", { name: de["notiz.herkunft"].replace("{session}", "Nachlast") }).click();
  await expect(gespeichert).toBeVisible();
  await expect(verlauf.getByText(de["diagramm.gespeichert_unter"])).toBeVisible();

  await gespeichert.click();

  const warnung = verlauf.getByRole("alertdialog");
  await expect(warnung).toContainText(de["diagramm.zuruecknehmen_frage"]);
  await warnung.getByRole("button", { name: de["speichern.zuruecknehmen_abbrechen"] }).click();
  await expect(gespeichert).toBeVisible();
  expect(await diagramme()).toHaveLength(1);
  await gespeichert.click();
  await warnung.getByRole("button", { name: de["speichern.zuruecknehmen_ja"] }).click();
  await expect(speichern).toBeVisible();
  expect(await diagramme()).toEqual([]);
});
