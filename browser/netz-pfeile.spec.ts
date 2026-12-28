import type { Locator } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 438: Mit Pfad treten die grünen Pfeile in den Hintergrund. Ticket 434: Kein Pfad-Abschnitt schneidet einen fremden Kasten und kein Pfad-Abschnitt schneidet einen fremden Kasten.
// Ticket 424: Pfeile "Grundlage von" sind grün, nur der Pfad ist grau und trägt auf jedem Abschnitt eine Spitze.
// Zeigen zwei Lernziele aufeinander, liegen die Pfeile nebeneinander. Das Bildschirmfoto ist der Beleg für den Gründer.

const BILD = process.env.TURNED_BILD_438 ?? "browser/ergebnisse/bilder-438";

const LERNZIELE = [
  { wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
  { wortlaut: "die Stadien einteilen", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] },
  { wortlaut: "die Therapie wählen", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] },
  { wortlaut: "die Prognose abschätzen", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] },
];

test("Pfeile grün, Gegenpfeile nebeneinander, Pfad grau mit Spitze je Abschnitt", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } })).json()) as {
    id: string;
  };
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: LERNZIELE } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  const kasten = (kurz: string) => plan.locator("[data-lz]").filter({ hasText: new RegExp(`^${kurz} `) });

  // Gegenpfeil: L2 zeigt auf L1, obwohl L1 schon auf L2 zeigt.
  await kasten("L2").hover();
  const plus = await kasten("L2").locator("[data-punkt]").boundingBox();
  const nach = await kasten("L1").boundingBox();
  if (!plus || !nach) throw new Error("Kein Kasten");
  await page.mouse.move(plus.x + plus.width / 2, plus.y + plus.height / 2);
  await page.mouse.down();
  await page.mouse.move(nach.x + nach.width / 2, nach.y + nach.height / 2, { steps: 5 });
  await page.mouse.up();
  const hin = plan.getByRole("button", { name: /L1 → L2/ });
  const zurueck = plan.getByRole("button", { name: /L2 → L1/ });
  await expect(hin).toHaveCount(1);
  await expect(zurueck).toHaveCount(1);

  // Beide Linien liegen getrennt: Ihre Mittelpunkte liegen mindestens 8 Pixel auseinander.
  const mitte = async (b: typeof hin) => {
    const r = await b.boundingBox();
    if (!r) throw new Error("Kein Pfeil");
    return r.x + r.width / 2;
  };
  expect(Math.abs((await mitte(hin)) - (await mitte(zurueck)))).toBeGreaterThanOrEqual(8);

  // Pfeile grün, auch die Spitze.
  const gruen = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--gruen").trim());
  const farbe = (sel: string) =>
    plan.locator(sel).first().evaluate((e, prop) => getComputedStyle(e).getPropertyValue(prop), sel.includes("spitze") ? "fill" : "stroke");
  const rgb = await page.evaluate((hex) => {
    const c = document.createElement("span");
    c.style.color = hex;
    document.body.append(c);
    const v = getComputedStyle(c).color;
    c.remove();
    return v;
  }, gruen);
  expect(await farbe(".netz-linie")).toBe(rgb);
  expect(await farbe(".netz-spitze path")).toBe(rgb);

  const ohnePfad = await plan.locator(".netz-pfeil:not(.rueck) .netz-linie").first().evaluate((e) => Number(getComputedStyle(e).opacity));
  expect(ohnePfad).toBeGreaterThanOrEqual(0.85);
  await plan.screenshot({ path: `${BILD}/netz-pfeile-ohne-pfad.png` });

  // Pfad: grau, eine Strecke und eine Spitze je Abschnitt zwischen zwei Lernzielen (vier Lernziele, drei Abschnitte).
  await page.getByRole("button", { name: de["netz.ganzer_pfad"] }).click();
  const weg = plan.locator("path.netz-weg");
  await expect(weg).toHaveCount(3);
  for (const w of await weg.all()) await expect(w).toHaveAttribute("marker-end", /netz-spitze-weg/);
  expect(await farbe(".netz-weg")).not.toBe(rgb);

  // Ticket 438: Mit Pfad treten die grünen Pfeile in den Hintergrund, bleiben aber sichtbar.
  const deckkraft = await plan.locator(".netz-pfeil:not(.rueck) .netz-linie").first().evaluate((e) => Number(getComputedStyle(e).opacity));
  expect(deckkraft).toBeLessThanOrEqual(0.35);
  expect(deckkraft).toBeGreaterThanOrEqual(0.2);
  expect(deckkraft).toBeLessThan(ohnePfad);
  await kein_fremder_kasten(plan);

  await plan.screenshot({ path: `${BILD}/netz-pfeile-mit-pfad.png` });
});

// Jeder Abschnitt des Pfads, Punkt für Punkt gemessen, liegt ausserhalb aller Kästen, die nicht sein Anfang oder Ziel sind.
async function kein_fremder_kasten(plan: Locator): Promise<void> {
  const treffer = await plan.evaluate((wurzel) => {
    const kaesten = [...wurzel.querySelectorAll<HTMLElement>("[data-lz]")].map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }));
    const wege = [...wurzel.querySelectorAll<SVGPathElement>("path.netz-weg")];
    const hits: string[] = [];
    wege.forEach((w, i) => {
      const m = w.getScreenCTM();
      if (!m) return;
      const l = w.getTotalLength();
      const pt = (s: number) => new DOMPoint(w.getPointAtLength(s).x, w.getPointAtLength(s).y).matrixTransform(m);
      const [a, b] = [pt(0), pt(l)];
      for (let s = 0; s <= l; s += 2) {
        const p = pt(s);
        for (const k of kaesten) {
          const eigen = [a, b].some((e) => e.x >= k.r.left - 8 && e.x <= k.r.right + 8 && e.y >= k.r.top - 8 && e.y <= k.r.bottom + 8);
          if (!eigen && p.x > k.r.left && p.x < k.r.right && p.y > k.r.top && p.y < k.r.bottom) hits.push(`Abschnitt ${String(i)} in ${k.t.slice(0, 3)}`);
        }
      }
    });
    return hits;
  });
  expect(treffer).toEqual([]);
}

const GROSS = [
  ["Ursachen nennen", "remember", []],
  ["Symptome nennen", "remember", []],
  ["Stadien einteilen", "understand", [0]],
  ["Befunde deuten", "understand", [0, 1]],
  ["Risiken erklären", "understand", [1]],
  ["Therapie wählen", "apply", [2, 3]],
  ["Prognose abschätzen", "apply", [3, 4]],
  ["Verlauf planen", "apply", [2, 4]],
].map(([wortlaut, denkstufe, grundlagen]) => ({ wortlaut, denkstufe, erkennbarAn: "", grundlagen }));

test("Acht Lernziele auf drei Ebenen: Pfad umgeht fremde Kästen", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers: kopf, data: { name: "Onkologie" } })).json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: GROSS } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Onkologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"], exact: true }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  await page.getByRole("button", { name: de["netz.ganzer_pfad"] }).click();
  await expect(plan.locator("path.netz-weg")).not.toHaveCount(0);
  await kein_fremder_kasten(plan);
  await plan.screenshot({ path: `${BILD}/netz-acht-lernziele-mit-pfad.png` });
});
