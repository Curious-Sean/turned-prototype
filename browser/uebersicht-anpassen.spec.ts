import { mkdirSync } from "node:fs";
import { de, expect, test, themaVorbereiten } from "./fixtures";

// Ticket 290: Das Dokument-Symbol neben "Gemeinsam lernen" öffnet ein Menü zum Erstellen, und die Person blendet
// Kästen der Übersicht aus und wieder ein. Die Auswahl gilt nach dem Neuladen.

/** Bilder für den Nutzer, nur wenn `TURNED_BILDER_290` gesetzt ist. */
const BILDER = process.env.TURNED_BILDER_290;

test("das Menü zum Erstellen bietet Notiz bis Todo, ein ausgeblendeter Kasten bleibt nach dem Neuladen weg", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  if (BILDER) mkdirSync(BILDER, { recursive: true });
  await themaVorbereiten(page, "Kardiologie");
  const themen = page.getByRole("region", { name: de["start.themen"] });
  await expect(themen).toBeVisible();
  if (BILDER) await page.screenshot({ path: `${BILDER}/uebersicht.png` });

  await page.getByRole("button", { name: de["start.erstellen"] }).click();
  const menue = page.getByRole("menu", { name: de["start.erstellen"] });
  await expect(menue.getByRole("menuitem")).toHaveText([
    de["start.erstellen.dokument"],
    de["start.erstellen.notiz"],
    de["start.erstellen.diagramm"],
    de["start.erstellen.skizze"],
  ]);
  if (BILDER) await page.screenshot({ path: `${BILDER}/menue.png` });
  await menue.getByRole("menuitem", { name: de["start.erstellen.dokument"] }).click();
  await expect(page.getByRole("dialog", { name: de["upload.titel"] })).toBeVisible();
  await page.getByRole("button", { name: de["upload.schliessen"] }).click();

  await page.getByRole("button", { name: de["start.kaesten"] }).click();
  await page.getByRole("checkbox", { name: de["start.themen"] }).uncheck();
  await expect(themen).toBeHidden();
  if (BILDER) await page.screenshot({ path: `${BILDER}/kaesten.png` });
  await expect.poll(async () => ((await (await page.request.get("/api/ich")).json()) as { uebersichtAusgeblendet: string[] }).uebersichtAusgeblendet).toEqual(["themen"]);
  await page.reload();
  await expect(page.getByRole("region", { name: de["start.weitermachen"] })).toBeVisible();
  await expect(themen).toBeHidden();
});
