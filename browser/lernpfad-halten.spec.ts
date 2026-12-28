import type { Locator } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 571: am Handy ein Lernziel im Lernpfad halten und verschieben. Wischen scrollt nur.
test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test("Halten und ziehen ändert die Reihenfolge, wischen nicht", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } })).json()) as { id: string };
  const lernziele = ["Ursachen nennen", "Stadien einteilen", "Therapie begründen"].map((wortlaut) => ({ wortlaut, denkstufe: "apply", erkennbarAn: "", grundlagen: [] }));
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  await page.getByRole("button", { name: /^L2: / }).click();
  const pfad = page.getByRole("group", { name: de["netz.pfad"] });
  await expect(pfad.getByText(de["netz.pfad_hinweis_finger"])).toBeVisible();
  const zeile = (nr: number, kurz: string) => pfad.getByRole("listitem", { name: new RegExp(`^${String(nr)}\\. ${kurz} `) });

  const cdp = await page.context().newCDPSession(page);
  const mitte = async (l: Locator) => {
    const b = await l.boundingBox();
    if (!b) throw new Error("Keine Zeile");
    return { x: b.x + b.width / 3, y: b.y + b.height / 2, h: b.height };
  };
  /** Vom ersten zum letzten Lernziel fahren, vorher so lange still halten. */
  async function fahren(halten: number, bild?: string) {
    await zeile(2, "L2").scrollIntoViewIfNeeded();
    const von = await mitte(zeile(1, "L1"));
    const nach = await mitte(zeile(3, "L3"));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: von.x, y: von.y }] });
    await page.waitForTimeout(halten);
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: von.x, y: von.y + ((nach.y + nach.h / 3 - von.y) * i) / 8 }] });
      await page.waitForTimeout(30);
    }
    if (bild) {
      await expect(pfad.locator(".gehalten")).toHaveCount(1);
      if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/${bild}.png` });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  await fahren(0);
  await expect(zeile(1, "L1")).toBeVisible();
  await expect(pfad.locator(".gehalten")).toHaveCount(0);
  await fahren(600, "halten");
  await expect(zeile(3, "L1")).toBeVisible();
  await expect(zeile(1, "L2")).toBeVisible();
  await expect(pfad.locator(".gehalten")).toHaveCount(0);
});

// Ticket 605: Der Plan lässt sich ohne Stift ändern. Wischen darf trotzdem nichts ändern, auch nicht ab einem Pfeil.
test("Wischen ab einem Pfeil oder Punkt scrollt nur, antippen entfernt den Pfeil", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } })).json()) as { id: string };
  const lernziele = Array.from({ length: 12 }, (_, i) => ({
    wortlaut: `Befund ${String(i + 1)} deuten`,
    denkstufe: "apply",
    erkennbarAn: "",
    grundlagen: i === 0 ? [] : [i - 1],
  }));
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  await page.getByRole("button", { name: de["netz.vergroessern"] }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"], exact: true });
  const pfeile = plan.locator(".netz-griff");
  const zurueck = page.getByRole("button", { name: de["netz.zurueck"] });
  const kasten = (kurz: string) => plan.locator("[data-lz]").filter({ hasText: new RegExp(`^${kurz} `) });
  await expect(pfeile).toHaveCount(11);

  const cdp = await page.context().newCDPSession(page);
  const rolle = page.locator(".netz-rolle");
  const stand = () => rolle.evaluate((e) => e.scrollTop);
  async function wischen(l: Locator) {
    await rolle.evaluate((e) => {
      e.scrollTop = 0;
    });
    const b = await l.boundingBox();
    if (!b) throw new Error("Nicht im Bild");
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 20 * i }] });
      await page.waitForTimeout(30);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(stand).toBeGreaterThan(50);
  }
  await wischen(plan.getByRole("button", { name: /^L3 → L4/ }));
  await wischen(kasten("L3").locator("[data-punkt]"));
  await wischen(kasten("L3"));
  await expect(pfeile).toHaveCount(11);
  await expect(zurueck).toHaveCount(0);

  await rolle.evaluate((e) => {
    e.scrollTop = 0;
  });
  await kasten("L2").tap();
  await expect(kasten("L2")).toHaveAttribute("aria-pressed", "true");
  await expect(zurueck).toHaveCount(0);
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/handy-gewaehlt.png` });
  await kasten("L2").locator("[data-punkt]").tap();
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/handy-verbinden.png` });
  await kasten("L4").tap();
  await expect(plan.getByRole("button", { name: /^L2 → L4/ })).toHaveCount(1);
  await plan.getByRole("button", { name: /^L3 → L4/ }).tap();
  await expect(plan.getByRole("button", { name: /^L3 → L4/ })).toHaveCount(0);
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/handy-pfeil-entfernt.png` });
  await zurueck.tap();
  await expect(plan.getByRole("button", { name: /^L3 → L4/ })).toHaveCount(1);
});
