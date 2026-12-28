import type { Locator, Page } from "@playwright/test";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 216: Ein Griff zwischen Gespräch und rechtem Bereich zieht die Breite des rechten Bereichs, wie im Mockup.

const breite = (bereich: Locator) => bereich.evaluate((b) => Math.round(b.getBoundingClientRect().width));

async function sessionOeffnen(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand, gegen den das Herz pumpt.");
  const seite = page.getByRole("tablist", { name: de["schritt.reiter"] }).locator("xpath=..");
  const griff = page.getByRole("separator", { name: de["schritt.breite"] });
  await expect(griff).toBeVisible();
  return { seite, griff };
}

test("Ziehen am Griff macht den rechten Bereich breiter und schmaler, beide Seiten bleiben lesbar", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const vorher = await breite(seite);

  const kasten = await griff.boundingBox();
  if (!kasten) throw new Error("Griff ohne Kasten");
  const y = kasten.y + kasten.height / 2;
  await page.mouse.move(kasten.x + kasten.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(kasten.x - 150, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => breite(seite)).toBeGreaterThan(vorher + 100);

  // Ganz nach links gezogen: Das Gespräch bleibt lesbar breit.
  const breit = await griff.boundingBox();
  if (!breit) throw new Error("Griff ohne Kasten");
  await page.mouse.move(breit.x + breit.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(0, y, { steps: 5 });
  await page.mouse.up();
  expect(await breite(gespraech)).toBeGreaterThanOrEqual(300);

  // Ganz nach rechts gezogen: Der rechte Bereich bleibt lesbar breit.
  const schmal = await griff.boundingBox();
  if (!schmal) throw new Error("Griff ohne Kasten");
  await page.mouse.move(schmal.x + schmal.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(1399, y, { steps: 5 });
  await page.mouse.up();
  expect(await breite(seite)).toBe(240);
});

test("die gewählte Breite gilt nach dem Neuladen in einer neuen Session weiter", async ({ person: { page } }) => {
  const erste = await sessionOeffnen(page);
  await erste.griff.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const gewaehlt = await breite(erste.seite);

  await page.reload();
  const zweite = await sessionOeffnen(page);
  await expect.poll(() => breite(zweite.seite)).toBe(gewaehlt);
});

test("mit den Pfeiltasten ändert der Griff die Breite", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  const vorher = await breite(seite);
  await griff.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => breite(seite)).toBe(vorher + 20);
  await expect(griff).toHaveAttribute("aria-valuenow", String(vorher + 20));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => breite(seite)).toBe(vorher - 20);
});

// Ticket 485: Man fährt in der Session dauernd über die Grenze. Dabei darf weder die Linie noch der Mauszeiger wechseln.
test("der Griff erscheint erst nach kurzem Verweilen, beim Ziehen und mit der Tastatur sofort", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  const linie = griff.locator("span");
  const kasten = await griff.boundingBox();
  if (!kasten) throw new Error("Griff ohne Kasten");
  const x = kasten.x + kasten.width / 2;
  const y = kasten.y + kasten.height / 2;
  // Die Uhr steht still, damit ein langsamer Prüflauf aus dem Darüberfahren kein Verweilen macht.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);

  // Nur darübergefahren: Es erscheint nichts, auch nicht verspätet.
  await page.mouse.move(x, y);
  await page.clock.runFor(40);
  await expect(griff).not.toHaveCSS("cursor", "col-resize");
  await expect(linie).toHaveCSS("opacity", "0");
  await page.mouse.move(x - 200, y);
  await page.clock.runFor(1000);
  await expect(linie).toHaveCSS("opacity", "0");

  // Verweilt: Linie und Mauszeiger kommen zusammen, deutlich vor den 0,2 Sekunden, die dem Gründer zu lang waren.
  await page.mouse.move(x, y);
  await page.clock.runFor(100);
  await expect(griff).toHaveCSS("cursor", "col-resize");
  await expect(linie).toHaveCSS("opacity", "1");
  await page.mouse.move(x - 200, y);
  await expect(griff).not.toHaveCSS("cursor", "col-resize");
  await expect(linie).toHaveCSS("opacity", "0");

  // Ziehen ohne Wartezeit. Die Linie bleibt, auch wenn die Maus dem Griff an der Grenze davonläuft.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(linie).toHaveCSS("opacity", "1");
  await page.mouse.move(1399, y, { steps: 5 });
  expect(await breite(seite)).toBe(240);
  await expect(linie).toHaveCSS("opacity", "1");
  await page.mouse.up();
  await expect(linie).toHaveCSS("opacity", "0");

  await page.keyboard.press("Tab");
  await griff.focus();
  await expect(linie).toHaveCSS("opacity", "1");
});

// Ticket 526: Unter 760 px Breite bliebe dem Gespräch neben dem rechten Bereich zu wenig Platz.
test("am Handy steht der rechte Bereich unter dem Gespräch, ab 760 px daneben", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const lage = async () => {
    const [g, s] = [await gespraech.boundingBox(), await seite.boundingBox()];
    if (!g || !s) throw new Error("Bereich ohne Kasten");
    return s.y >= g.y + g.height ? "darunter" : "daneben";
  };
  await page.setViewportSize({ width: 760, height: 844 });
  await expect(griff).toBeVisible();
  expect(await lage()).toBe("daneben");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(griff).toBeHidden();
  expect(await lage()).toBe("darunter");
  expect(await breite(gespraech)).toBeGreaterThanOrEqual(300);
  expect(await breite(seite)).toBeGreaterThanOrEqual(330);
});

test("der Griff am rechten Rand macht die Session breiter, auch nach dem Neuladen, unabhängig von der Übersicht", async ({ person: { page } }) => {
  const { seite, griff } = await sessionOeffnen(page);
  await page.setViewportSize({ width: 1920, height: 900 });
  const schritt = page.locator(".schritt");
  const rand = page.getByRole("separator", { name: de["session.breite"], exact: true });
  await expect.poll(() => breite(schritt)).toBe(1240);
  const rechts = await breite(seite);

  const kasten = await rand.boundingBox();
  if (!kasten) throw new Error("Griff ohne Kasten");
  const y = kasten.y + kasten.height / 2;
  await page.mouse.move(kasten.x + kasten.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(1915, y, { steps: 5 });
  await page.mouse.up();
  // Auf beiden Seiten bleiben 28 px, nichts läuft hinaus. Den Platz verteilt der Griff in der Mitte.
  await expect.poll(() => breite(schritt)).toBe(1864);
  expect(await breite(seite)).toBe(rechts);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await griff.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
  expect(await breite(seite)).toBe(rechts + 400);
  if (process.env.BILDER) {
    await page.screenshot({ path: `${process.env.BILDER}/1920.png` });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: `${process.env.BILDER}/1280.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.BILDER}/390.png` });
    await page.setViewportSize({ width: 1920, height: 900 });
  }

  await page.setViewportSize({ width: 980, height: 900 });
  await expect(rand).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  await page.setViewportSize({ width: 1920, height: 900 });
  expect(await page.evaluate(() => [localStorage.getItem("turned.session.breite"), localStorage.getItem("turned.uebersicht.breite")])).toEqual(["1864", null]);
  await page.reload();
  await sessionOeffnen(page);
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect.poll(() => breite(schritt)).toBe(1864);
  await rand.dblclick();
  await expect.poll(() => breite(schritt)).toBe(1240);
});
