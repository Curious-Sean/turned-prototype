import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 62: Die Textansicht bricht lange Zeilen an denselben Stellen zwischen Wörtern um wie die Seitenzählung.

/** Lädt eine .txt-Datei als Text hoch und öffnet sie in der Textansicht. */
async function textOeffnen(page: Page, name: string, text: string) {
  await themaVorbereiten(page, "Kardiologie");
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  await expect(dialog).toBeHidden();
  const knopf = page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name });
  await expect(knopf).toBeVisible({ timeout: 15_000 });
  await knopf.click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/**
 * Die Zeilen, wie sie auf dem Bildschirm stehen: die Zeichen jeder Seite nach ihrer Höhe im Fenster gruppiert, ohne
 * Leerraum. So zählt jeder Umbruch, ob ihn der Text oder der Browser setzt.
 */
async function sichtbareZeilen(page: Page, seite: number): Promise<string[]> {
  const absatz = page.locator(`article[data-seite="${String(seite)}"] p`);
  await expect(absatz).toBeVisible();
  return absatz.evaluate((p) => {
    const zeilen = new Map<number, string>();
    const gang = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const bereich = document.createRange();
    for (let knoten = gang.nextNode(); knoten; knoten = gang.nextNode()) {
      const text = knoten.textContent ?? "";
      for (let i = 0; i < text.length; i++) {
        if (/\s/.test(text[i] ?? "")) continue;
        bereich.setStart(knoten, i);
        bereich.setEnd(knoten, i + 1);
        const oben = Math.round(bereich.getBoundingClientRect().top);
        zeilen.set(oben, (zeilen.get(oben) ?? "") + (text[i] ?? ""));
      }
    }
    return [...zeilen.entries()].sort(([a], [b]) => a - b).map(([, z]) => z);
  });
}

test("eine lange Zeile bricht in der Textansicht zwischen Wörtern um, in jedem Fenster gleich", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  // Nach genau 80 Zeichen geschnitten stünde "y" in beiden Zeilen. Zwischen Wörtern umgebrochen sind es drei Zeilen.
  const lang = `${"x".repeat(70)} ${"y".repeat(70)} ${"z".repeat(10)}`;
  // Ein Wort über 80 Zeichen wird geteilt.
  const wort = `Anfang ${"i".repeat(170)}`;
  await textOeffnen(page, "notizen.txt", [lang, "", wort].join("\n"));

  const erwartet = ["x".repeat(70), "y".repeat(70), "z".repeat(10), "Anfang", "i".repeat(80), "i".repeat(80), "i".repeat(10)];
  expect(await sichtbareZeilen(page, 1)).toEqual(erwartet);
  await page.setViewportSize({ width: 600, height: 900 });
  expect(await sichtbareZeilen(page, 1)).toEqual(erwartet);
});

test("eine Zeile aus breiten Buchstaben ragt nicht über den Seitenrand, in jedem Fenster gleich", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  // 80 Zeichen, die als Zeile zählen, aber in einer Schrift mit verschieden breiten Buchstaben breiter sind als 80ch.
  const breit = Array.from({ length: 16 }, () => "WMWM").join(" ");
  await textOeffnen(page, "breit.txt", `${breit}\n\nkurz`);

  const absatz = page.locator('article[data-seite="1"] p');
  await expect(absatz).toBeVisible();
  const ragtUeber = () => absatz.evaluate((p) => p.scrollWidth > p.clientWidth);
  expect(await ragtUeber()).toBe(false);
  const zeilenBreit = await sichtbareZeilen(page, 1);
  await page.setViewportSize({ width: 600, height: 900 });
  expect(await ragtUeber()).toBe(false);
  expect(await sichtbareZeilen(page, 1)).toEqual(zeilenBreit);
});
