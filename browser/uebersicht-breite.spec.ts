import type { Locator, Page } from "@playwright/test";
import { de, expect, test } from "./fixtures";

// Ticket 486: Zwei Griffe auf der Übersicht, einer zwischen den Spalten, einer am rechten Rand. Aussehen und Wartezeit
// der Linie prüft seitenbreite.spec.ts.

const spaltengriff = (page: Page) => page.getByRole("separator", { name: de["start.breite_spalten"] });
const start = (page: Page) => page.getByRole("region", { name: de["start.weitermachen"], exact: true });

async function kasten(ort: Locator) {
  const b = await ort.boundingBox();
  if (!b) throw new Error("Stelle fehlt");
  return { links: b.x, rechts: b.x + b.width, breite: b.width, mitteX: b.x + b.width / 2, mitteY: b.y + Math.min(b.height, 400) / 2 };
}

/** Zieht den Griff mit der Maus um `dx` Pixel. */
async function ziehen(page: Page, griff: Locator, dx: number) {
  const g = await kasten(griff);
  await page.mouse.move(g.mitteX, g.mitteY);
  await page.mouse.down();
  await page.mouse.move(g.mitteX + dx, g.mitteY, { steps: 5 });
  await page.mouse.up();
}

/** Breite des Startkastens, sie zeigt die Breite der linken Spalte. */
const links = async (page: Page) => (await kasten(start(page))).breite;

test("der Griff zwischen den Spalten: Maus, Grenzen, Tastatur, Neuladen und Doppelklick", async ({ person: { page } }) => {
  // Bei 1296 px Breite sind beide Spalten zusammen 1240 px breit, ohne den Abstand von 20 px also 1220 px.
  await page.setViewportSize({ width: 1296, height: 900 });
  const griff = spaltengriff(page);
  expect(await links(page)).toBeCloseTo(813.3, 0);

  // Der Griff folgt der Maus.
  await ziehen(page, griff, -100);
  expect(await links(page)).toBeCloseTo(713.3, 0);

  // Weiter als 45 und 75 Prozent geht es nicht.
  await ziehen(page, griff, -600);
  expect(await links(page)).toBeCloseTo(549, 0);
  await expect(griff).toHaveAttribute("aria-valuenow", "45");
  await ziehen(page, griff, 700);
  expect(await links(page)).toBeCloseTo(915, 0);
  await expect(griff).toHaveAttribute("aria-valuenow", "75");

  await griff.focus();
  await page.keyboard.press("ArrowLeft");
  expect(await links(page)).toBeLessThan(910);
  await page.keyboard.press("Home");
  expect(await links(page)).toBeCloseTo(549, 0);

  await page.reload();
  await expect(start(page)).toBeVisible();
  expect(await links(page)).toBeCloseTo(549, 0);

  await griff.dblclick();
  expect(await links(page)).toBeCloseTo(813.3, 0);
  await page.reload();
  await expect(start(page)).toBeVisible();
  expect(await links(page)).toBeCloseTo(813.3, 0);
});

const randgriff = (page: Page) => page.getByRole("separator", { name: de["start.breite"], exact: true });

/** Linker und rechter Rand der ganzen Übersicht: links die Suche, rechts der Kasten mit den Terminen. */
async function raender(page: Page) {
  const l = await kasten(start(page));
  const r = await kasten(page.locator(".start-kopfzeile"));
  return { links: Math.round(l.links), rechts: Math.round(r.rechts) };
}
const seitlich = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("der Griff am rechten Rand: Maus, Grenzen, Tastatur, Neuladen, schmaleres Fenster und Doppelklick", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  const griff = randgriff(page);
  expect(await raender(page)).toEqual({ links: 340, rechts: 1580 });

  // Die Übersicht wächst nach beiden Seiten, der rechte Rand folgt der Maus. Das Verhältnis der Spalten bleibt.
  await ziehen(page, griff, 100);
  expect(await raender(page)).toEqual({ links: 240, rechts: 1680 });
  expect(await links(page)).toBeCloseTo((1420 * 2) / 3, 0);

  // Bis an den Rand des Fensters gezogen bleiben auf beiden Seiten 28 px, nichts läuft seitlich hinaus.
  await ziehen(page, griff, 230);
  expect(await raender(page)).toEqual({ links: 28, rechts: 1892 });
  expect(await seitlich(page)).toBe(0);

  // Im schmaleren Fenster passt sie sich an. Ein Druck nach aussen ändert dort nichts und behält die gewählte Breite.
  await page.reload();
  await expect(start(page)).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(() => raender(page)).toEqual({ links: 28, rechts: 1252 });
  await expect(griff).toHaveAttribute("aria-valuenow", "1224");
  expect(await seitlich(page)).toBe(0);
  await griff.focus();
  await page.keyboard.press("ArrowRight");
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect.poll(() => raender(page)).toEqual({ links: 28, rechts: 1892 });

  // Eine Taste beginnt bei der sichtbaren Breite, auch wenn die gespeicherte grösser ist.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => raender(page)).toEqual({ links: 38, rechts: 1242 });

  // Schmaler als 900 px geht es nicht.
  await ziehen(page, griff, -500);
  expect(await raender(page)).toEqual({ links: 190, rechts: 1090 });
  await expect(griff).toHaveAttribute("aria-valuenow", "900");

  await page.setViewportSize({ width: 1920, height: 900 });
  await griff.dblclick();
  expect(await raender(page)).toEqual({ links: 340, rechts: 1580 });
  await page.reload();
  await expect(start(page)).toBeVisible();
  expect(await raender(page)).toEqual({ links: 340, rechts: 1580 });
});

test("stehen die Spalten untereinander, gibt es keinen Griff", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 901, height: 900 });
  await expect(spaltengriff(page)).toBeVisible();
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(page.getByRole("separator")).toHaveCount(0);
});
