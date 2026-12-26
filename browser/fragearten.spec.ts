import type { Locator, Page } from "@playwright/test";
import { themaSchema } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 254: Die Fragearten in "Neue Session" und "Session anpassen": Hauptziel direkt darüber, drei Zeilen zum
// Aufklappen, neun Regler, Erklärung in einer festen Zeile unter der Überschrift. "Session anpassen" nutzt dieselbe
// Komponente, das Speichern dort prüft schritt.spec.ts.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Öffnet "Neue Session" für ein Thema mit einem Lernziel und geht zum zweiten Schritt, wo die Fragearten stehen. */
async function zuDenFragearten(page: Page) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Zinsrechnen" } })).json());
  await page.request.post(`/api/themen/${thema.id}/lernziele`, {
    headers: ursprung,
    data: { lernziele: [{ wortlaut: "einen Zins berechnen", denkstufe: "apply", erkennbarAn: "", grundlagen: [] }] },
  });
  await page.reload();
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Zinsrechnen" });
  await expect(dialog.getByText("1 Lernziele gewählt")).toBeVisible();
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  return dialog;
}

test("Das Hauptziel setzt die Regler, drei Zeilen nennen zugeklappt ihre Werte, ein geänderter Regler ist benannt und lässt sich zurücksetzen", async ({
  person: { page },
}) => {
  const dialog = await zuDenFragearten(page);

  const hauptziel = dialog.getByRole("radiogroup", { name: "Hauptziel", exact: true });
  await expect(hauptziel.getByRole("radio", { name: /^Verstehen/ })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByRole("radiogroup", { name: "Ziel", exact: true })).toHaveCount(0);

  // Zugeklappt: kein Regler, jede Zeile nennt ihre Werte in Worten, die betonte trägt eine Marke.
  await expect(dialog.getByRole("slider")).toHaveCount(0);
  const wissen = dialog.getByRole("button", { name: /^Wissen und verstehen/ });
  const arbeiten = dialog.getByRole("button", { name: /^Damit arbeiten/ });
  const bau = dialog.getByRole("button", { name: /^Wie ist die Frage gebaut\?/ });
  await expect(wissen).toHaveAttribute("aria-expanded", "false");
  await expect(wissen).toContainText("beide maximal");
  await expect(wissen).toContainText("vom Hauptziel betont");
  await expect(arbeiten).toContainText("alle Standard");
  await expect(arbeiten).not.toContainText("vom Hauptziel betont");
  await expect(bau).toContainText("Integrativ Standard · Transfer Standard · Freie Antwort maximal");
  // Ohne Änderung steht kein Satz und kein "Zurücksetzen" da.
  await expect(dialog.getByRole("button", { name: "Zurücksetzen" })).toHaveCount(0);
  await expect(dialog.getByText(/Regler geändert/)).toHaveCount(0);

  await hauptziel.getByRole("radio", { name: /^Anwenden/ }).click();
  await expect(wissen).toContainText("beide Standard");
  await expect(arbeiten).toContainText("alle maximal");
  await expect(arbeiten).toContainText("vom Hauptziel betont");

  await bau.click();
  await expect(bau).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("slider")).toHaveCount(3);
  const transfer = dialog.getByRole("slider", { name: "Transfer" });
  await transfer.fill("0");
  await expect(dialog.getByText("Du hast 1 Regler geändert: Transfer.")).toBeVisible();
  await expect(dialog.getByText("Hauptziel: Standard")).toBeVisible();
  await arbeiten.click();
  await dialog.getByRole("slider", { name: "Analysieren" }).fill("3");
  await expect(dialog.getByText("Du hast 2 Regler geändert: Analysieren, Transfer.")).toBeVisible();

  await dialog.getByRole("button", { name: "Zurücksetzen" }).click();
  await expect(transfer).toHaveValue("2");
  await expect(dialog.getByRole("slider", { name: "Analysieren" })).toHaveValue("4");
  await expect(dialog.getByText(/Regler geändert/)).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Zurücksetzen" })).toHaveCount(0);
});

/** Wahr, wenn sich die Flächen der beiden Elemente auf dem Bildschirm schneiden. */
async function ueberlappt(a: Locator, b: Locator): Promise<boolean> {
  const [x, y] = [await a.boundingBox(), await b.boundingBox()];
  if (!x || !y) throw new Error("Element ohne Fläche");
  return x.x < y.x + y.width && y.x < x.x + x.width && x.y < y.y + y.height && y.y < x.y + x.height;
}

/** Ticket 282: Bilder der Erklärung, nur wenn `TURNED_BILDER_282` gesetzt ist. */
const BILDER_282 = process.env.TURNED_BILDER_282 ?? "browser/ergebnisse/bilder-282";

// Ticket 282, entschieden am 20.12.2026 vom Gründer: Die Erklärung erscheint bei der Frageart, über der die Maus steht,
// und verdeckt weder die anderen Fragearten noch das Hauptziel noch die Knöpfe des Fensters. Unter 960 px fehlt neben
// dem Dialog der Platz, dort steht sie klein über der Frageart, und die Nachbarn bleiben klickbar.
for (const breite of [1280, 1000, 390]) {
  test(`Die Erklärung steht bei der Frageart unter der Maus und verdeckt nichts, bei ${String(breite)} px`, async ({ person: { page } }) => {
    await page.setViewportSize({ width: breite, height: 900 });
    const dialog = await zuDenFragearten(page);
    const erklaerung = dialog.getByRole("tooltip");
    await page.mouse.move(0, 0);
    await expect(erklaerung).toHaveCount(0);
    // Die feste Zeile unter der Überschrift gibt es nicht mehr.
    await expect(dialog.getByText("Fahr über einen Namen")).toHaveCount(0);

    for (const name of [/^Wissen und verstehen/, /^Damit arbeiten/, /^Wie ist die Frage gebaut\?/]) await dialog.getByRole("button", { name }).click();
    await expect(dialog.getByRole("slider")).toHaveCount(9);
    const zeilen = dialog.locator(".fragearten-zeile");
    const regler = dialog.locator(".fragearten-teile label");
    const feste = [dialog.getByRole("radiogroup", { name: "Hauptziel" }), dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] })];
    const seitlich = breite >= 960;
    async function nichtsVerdeckt(ausser: Locator) {
      if (!seitlich) return;
      for (const teil of [...(await zeilen.all()), ...(await regler.all()), ...feste]) {
        if ((await teil.evaluate((e, a) => e === a, await ausser.elementHandle()))) continue;
        expect(await ueberlappt(erklaerung, teil)).toBe(false);
      }
      await expect(erklaerung).toBeInViewport({ ratio: 1 });
    }
    /** Breit: auf der Höhe der Frageart. Schmal: direkt über ihr, höchstens so breit wie sie. */
    async function amOrt(ort: Locator) {
      const [e, o] = [await erklaerung.boundingBox(), await ort.boundingBox()];
      if (!e || !o) throw new Error("Element ohne Fläche");
      if (seitlich) {
        expect(e.y).toBeLessThanOrEqual(o.y + o.height);
        expect(e.y + e.height).toBeGreaterThanOrEqual(o.y);
        expect(e.x).toBeGreaterThan(o.x + o.width);
      } else {
        expect(e.y + e.height).toBeLessThanOrEqual(o.y + 8);
        expect(e.y + e.height).toBeGreaterThanOrEqual(o.y - 8);
        expect(e.x).toBeGreaterThanOrEqual(o.x);
        expect(e.x + e.width).toBeLessThanOrEqual(o.x + o.width + 1);
      }
    }

    // Die erste Frageart.
    const erster = regler.first();
    await erster.hover();
    await expect(erklaerung).toHaveText(de["neue_session.regler.remember_hilfe"]);
    await amOrt(erster);
    await nichtsVerdeckt(erster);
    await page.screenshot({ path: `${BILDER_282}/erste-${String(breite)}.png` });

    // Die letzte Frageart.
    const letzter = regler.last();
    await letzter.hover();
    await expect(erklaerung).toHaveCount(1);
    await expect(erklaerung).toHaveText(de["neue_session.regler.freieAntwort_hilfe"]);
    await amOrt(letzter);
    await nichtsVerdeckt(letzter);
    await page.screenshot({ path: `${BILDER_282}/letzte-${String(breite)}.png` });

    // Eine Zeile, und während ihre Erklärung offen ist, bleibt die Nachbarzeile klickbar.
    const wissen = dialog.getByRole("button", { name: /^Wissen und verstehen/ });
    await wissen.hover();
    await expect(erklaerung).toHaveText(de["fragearten.gruppe.wissen_hilfe"]);
    await amOrt(wissen);
    await nichtsVerdeckt(wissen);
    const arbeiten = dialog.getByRole("button", { name: /^Damit arbeiten/ });
    await arbeiten.click();
    await expect(arbeiten).toHaveAttribute("aria-expanded", "false");
    await arbeiten.click();

    // Mit der Tastatur: Der Fokus zeigt dieselbe Erklärung, Escape schliesst sie.
    // Der Klick hat der Zeile den Fokus gegeben, darum zeigt sie ihre Erklärung, bis der Fokus weg ist.
    await arbeiten.blur();
    await page.mouse.move(0, 0);
    await expect(erklaerung).toHaveCount(0);
    const transfer = dialog.getByRole("slider", { name: "Transfer" });
    await transfer.focus();
    await expect(erklaerung).toHaveText(de["neue_session.regler.transfer_hilfe"]);
    await nichtsVerdeckt(regler.nth(7));
    await page.keyboard.press("Escape");
    await expect(erklaerung).toHaveCount(0);
  });
}
