import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import type { Page } from "@playwright/test";
import { de, expect, kartenEinfuegen, test } from "./fixtures";

// Ticket 626: Schach gegen den Bot, von der Streak-Seite bis zum ausgeführten Zug (03-lernablauf.md, "Schach").

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const BILDER = process.env.TURNED_BILDER ? `${homedir()}/bilder-626` : null;

async function bild(page: Page, name: string) {
  if (!BILDER) return;
  mkdirSync(BILDER, { recursive: true });
  await page.screenshot({ path: `${BILDER}/${name}.png` });
}

test("eine Karte schaltet den Zug frei, die Partie bleibt nach dem Neuladen", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Niere" } })).json()) as { id: string };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: { lernziele: [{ wortlaut: "die Filtration erklären", denkstufe: "understand", erkennbarAn: "" }] },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const [karte] = (await kartenEinfuegen(ziele, [{ frage: "Was treibt die Filtration an?", antwort: "Der Filtrationsdruck." }])) as { id: string }[];
  await page.request.patch(`/api/karten/${karte?.id ?? ""}`, { headers: ORIGIN, data: { gesperrt: true } });

  async function schachOeffnen() {
    await page.reload();
    await page.locator(".streak-knopf").click();
    await bild(page, "1-streak");
    await page.getByRole("button", { name: de["schach.spielen"], exact: true }).click();
  }
  const feld = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });

  await schachOeffnen();
  await expect(page.getByRole("button", { name: de["schach.beginnen"] })).toBeVisible();
  await bild(page, "2-wahl");
  await page.getByRole("button", { name: "3 Min", exact: true }).click();
  await page.getByRole("button", { name: de["schach.beginnen"] }).click();
  await feld("e2").click();
  await bild(page, "3-gewaehlt");
  // Mit der Tastatur zwei Felder nach oben.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Was treibt die Filtration an?")).toBeVisible();
  await bild(page, "4-karte");

  await schachOeffnen();
  await page.getByRole("textbox", { name: de["wiederholen.antwort"] }).fill("Der Druck");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("100");
  await page.getByRole("button", { name: de["wiederholen.senden"] }).click();
  await bild(page, "5-aufgedeckt");
  await page.setViewportSize({ width: 390, height: 800 });
  await bild(page, "6-handy-karte");
  await page.getByRole("button", { name: de["wiederholen.ergebnis.richtig"] }).click();
  await expect(page.getByRole("heading", { name: de["schach.am_zug"] })).toBeVisible();
  await expect(feld("e4")).toHaveAccessibleName(/Bauer weiss/);
  await bild(page, "7-handy-brett");
  await page.setViewportSize({ width: 1280, height: 800 });
  await bild(page, "8-nach-zug");

  await page.getByRole("button", { name: de["schach.aufgeben"] }).click();
  await page.getByRole("button", { name: de["schach.aufgeben_sicher"] }).click();
  await expect(page.getByRole("heading", { name: /Verloren/ })).toBeVisible();
});
