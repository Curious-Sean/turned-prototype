import type { Page } from "@playwright/test";
import { dokumentHochgeladenSchema, dokumentSchema, ordnerSchema, sessionSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, test } from "./fixtures";

// Ticket 191: "Neue Session" bietet bei Thema "Keine" unter den Dokumenten von "Nicht zugeordnet" auch die Dokumente in
// Ordnern an, als zugeklappten Baum wie im Reiter "Ordner" (03-lernablauf.md, "Session starten").

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function ordnerAnlegen(page: Page, name: string, oberordnerId: string | null = null) {
  const antwort = await page.request.post("/api/ordner", { headers: ursprung, data: { name, oberordnerId } });
  return ordnerSchema.parse(await antwort.json());
}

/** Lädt ein PDF über die API hoch, wartet, bis es eingelesen ist, und legt es in den Ordner oder lässt es unter "Nicht zugeordnet". */
async function dokumentAblegen(page: Page, name: string, ordnerId: string | null): Promise<string> {
  const daten = pdfBauen([{ zeilen: ["Herzinsuffizienz"] }]);
  const antwort = await page.request.post("/api/dokumente", {
    headers: ursprung,
    multipart: { datei: { name, mimeType: "application/pdf", buffer: Buffer.from(daten) }, nichtVertraulich: "true" },
  });
  const { id } = dokumentHochgeladenSchema.parse(await antwort.json());
  await expect
    .poll(
      async () => dokumentSchema.parse(((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: unknown }).dokument).status,
      { timeout: 30_000 },
    )
    .toBe("bereit");
  if (ordnerId !== null) {
    await page.request.patch(`/api/dokumente/${id}`, { headers: ursprung, data: { ordnerId } });
  }
  return id;
}

test("Neue Session ohne Thema: Ordner mit Dokumenten stehen zugeklappt unter dem Material, ein gewähltes Dokument wird Material der Session", async ({
  person: { page },
}) => {
  await dokumentAblegen(page, "lose.pdf", null);
  const jahr = await ordnerAnlegen(page, "3. Jahr");
  const herz = await ordnerAnlegen(page, "Herz", jahr.id);
  await ordnerAnlegen(page, "Leer");
  const skript = await dokumentAblegen(page, "skript.pdf", jahr.id);
  await dokumentAblegen(page, "ekg.pdf", herz.id);
  await page.reload();

  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });

  // Ticket 399: "Nicht zugeordnet" steht zuerst als zugeklappte Zeile, nichts ist vorausgewählt.
  const loseZeile = dialog.getByRole("button", { name: new RegExp(`^${de["leiste.nicht_zugeordnet"]}`) });
  await expect(loseZeile).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByRole("button", { name: /lose\.pdf/ })).toHaveCount(0);
  // Das Suchfeld klappt Treffer auf, auch in Ordnern.
  const suche = dialog.getByRole("searchbox", { name: de["neue_session.material_suche"] });
  await suche.fill("ekg");
  await expect(dialog.getByRole("button", { name: /ekg\.pdf/ })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByRole("button", { name: /lose\.pdf/ })).toHaveCount(0);
  await suche.fill("lose");
  await expect(dialog.getByRole("button", { name: /lose\.pdf/ })).toHaveAttribute("aria-pressed", "false");
  await suche.fill("");
  await expect(loseZeile).toHaveAttribute("aria-expanded", "false");
  // Darunter nur Ordner mit Dokumenten, zugeklappt.
  const jahrZeile = dialog.getByRole("button", { name: /^3\. Jahr/ });
  await expect(jahrZeile).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByRole("button", { name: /^Leer/ })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /skript\.pdf/ })).toHaveCount(0);

  // Aufklappen zeigt Unterordner und Dokumente, nicht vorausgewählt. Der Unterordner ist selbst zugeklappt.
  await jahrZeile.click();
  await expect(jahrZeile).toHaveAttribute("aria-expanded", "true");
  const skriptKnopf = dialog.getByRole("button", { name: /skript\.pdf/ });
  await expect(skriptKnopf).toHaveAttribute("aria-pressed", "false");
  const herzZeile = dialog.getByRole("button", { name: /^Herz/ });
  await expect(herzZeile).toHaveAttribute("aria-expanded", "false");
  await herzZeile.click();
  await expect(dialog.getByRole("button", { name: /ekg\.pdf/ })).toHaveAttribute("aria-pressed", "false");

  await skriptKnopf.click();
  await expect(skriptKnopf).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("Herzinsuffizienz");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("Herzinsuffizienz");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  const ablenkung = page.getByRole("dialog", { name: de["ablenkung.titel"] });
  await ablenkung.getByRole("button", { name: de["ablenkung.trotzdem"] }).click();

  const session = sessionSchema.parse(await (await gestartet).json());
  expect(session.dokumentIds).toEqual([skript]);
});
