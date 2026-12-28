import type { Locator, Page } from "@playwright/test";
import { profilSchema, themenUebersichtSchema } from "../src/shared/schemas";
import { de, expect, test, themaVorbereiten } from "./fixtures";

// Ticket 567: die Übersicht bei mittlerer Fensterbreite. Bilder für den Nutzer nur, wenn `TURNED_BILDER_567` gesetzt ist.
const BILDER = process.env.TURNED_BILDER_567;

const kasten = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function rahmen(ort: Locator) {
  const b = await ort.boundingBox();
  if (!b) throw new Error("Stelle fehlt");
  return { links: b.x, rechts: b.x + b.width, oben: b.y, unten: b.y + b.height, breite: b.width, hoehe: b.height };
}

test("mittlere Breite: kein Termin bricht im Wort um, Symbole neben der Suche, Kästen anpassen zuletzt", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Brotbacken");
  const themaId = themenUebersichtSchema.parse(await (await page.request.get("/api/themen")).json()).themen[0]?.id ?? "";
  const datum = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const termin = await page.request.post("/api/termine", {
    headers: { origin: new URL(page.url()).origin },
    data: { themaId, name: "Brunch mit Freunden", art: "meilenstein", datum },
  });
  expect(termin.ok()).toBe(true);
  // Dreistelliger Streak und fünfstellige XP, die breiteste Kopfzeile, die vorkommt.
  const profil = profilSchema.parse(await (await page.request.get("/api/profil")).json());
  await page.route("**/api/profil", async (route) => {
    if (route.request().method() === "GET") await route.fulfill({ json: { ...profil, streak: 365, xpGesamt: 54321 } });
    else await route.fallback();
  });
  await page.reload();
  const name = kasten(page, de["termine.titel"]).getByText("Brunch mit Freunden");

  for (const breite of [1240, 1050, 920, 890, 700, 390]) {
    await page.setViewportSize({ width: breite, height: 900 });
    await expect(name).toBeVisible();
    // Eine Zeile Text ist etwa 20 px hoch. Bricht der Name Buchstabe für Buchstabe um, wird er Hunderte Pixel hoch.
    expect((await rahmen(name)).hoehe, `bei ${String(breite)} px`).toBeLessThan(30);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `bei ${String(breite)} px`).toBeLessThanOrEqual(breite);
    if (BILDER) await page.screenshot({ path: `${BILDER}/uebersicht-${String(breite)}.png`, fullPage: true });
  }

  // Von 621 bis 900 px stehen Streak, XP und die Symbole rechts neben der Suche, in einer Zeile.
  for (const breite of [890, 700, 621]) {
    await page.setViewportSize({ width: breite, height: 900 });
    const suche = await rahmen(page.locator(".lernfeld-zeile"));
    const streak = await rahmen(page.getByRole("button", { name: de["profil.oeffnen"] }));
    const gemeinsam = await rahmen(page.getByRole("button", { name: de["gemeinsam.oeffnen"] }));
    expect(streak.links, `bei ${String(breite)} px`).toBeGreaterThan(suche.rechts);
    expect(Math.abs(gemeinsam.oben - streak.oben), `bei ${String(breite)} px`).toBeLessThan(20);
  }

  // "Kästen anpassen" steht unter dem letzten Kasten und kommt per Tabulator nach ihm.
  for (const breite of [890, 390]) {
    await page.setViewportSize({ width: breite, height: 900 });
    const todos = kasten(page, de["leiste.inhalte.todos"]);
    const knopf = page.getByRole("button", { name: de["start.kaesten"] });
    expect((await rahmen(knopf)).oben).toBeGreaterThan((await rahmen(todos)).unten);
    const danach = await todos.evaluate((t, k) => (t.compareDocumentPosition(k as Node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, await knopf.elementHandle());
    expect(danach, `bei ${String(breite)} px`).toBe(true);
  }
});
