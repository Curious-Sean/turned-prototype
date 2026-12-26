import type { Page } from "@playwright/test";
import { notizSchema } from "../src/shared/schemas";
import { de, expect, leiste, leisteOeffnen, test } from "./fixtures";

// Ticket 107: Export einer eigenen Notiz. "Als PDF" öffnet das Drucken des Browsers, gedruckt wird nur die Notiz ohne
// Kopfleiste, Seitenleiste und Knöpfe. "Als MD und PNG" (Ticket 153) lädt ein ZIP mit dem Titel der Notiz als Namen herunter.
// Ticket 257: Beides steht hinter einem Icon zum Herunterladen, die Wahl zeigt zwei Icons mit Namen.

/** Öffnet die Wahl hinter dem Icon zum Herunterladen. */
async function wahlOeffnen(page: Page) {
  const knopf = page.getByRole("button", { name: de["notiz.herunterladen"], exact: true });
  await expect(knopf).toHaveText("");
  await expect(knopf).toHaveAttribute("title", de["notiz.herunterladen"]);
  await knopf.click();
  return page.getByRole("group", { name: de["notiz.herunterladen"] });
}

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

const absatz = (text: string) => ({ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] });

/** Legt die Notiz über die API an und öffnet sie über Inhalte, Notizen in der Seitenleiste. */
async function notizOeffnen(page: Page, titel: string, text: string) {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  const inhalt = [absatz(text)];
  expect((await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel, inhalt } })).ok()).toBe(true);
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: titel }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue(titel);
}

test("Als PDF druckt nur die Notiz, ohne Kopfleiste, Seitenleiste und Knöpfe", async ({ person: { page } }) => {
  await notizOeffnen(page, "Herz", "Systole vor Diastole");
  // Das Drucken des Browsers ist ein eigenes Fenster, das der Test nicht bedienen kann. Gezählt wird nur der Aufruf.
  await page.evaluate(() => {
    const fenster = window as unknown as { gedruckt: number };
    fenster.gedruckt = 0;
    window.print = () => {
      fenster.gedruckt++;
    };
  });

  // Vor dem Klick stehen die Formate nicht da, nur das Icon.
  await expect(page.getByRole("button", { name: de["notiz.als_pdf"] })).toHaveCount(0);
  await expect(page.getByText(de["notiz.als_md_png"])).toHaveCount(0);
  const wahl = await wahlOeffnen(page);
  await expect(wahl.getByRole("link", { name: de["notiz.als_md_png"] })).toHaveAttribute("title", de["notiz.als_md_png"]);
  await expect(wahl.getByRole("link", { name: de["notiz.als_md_png"] })).toHaveText("");
  await expect(wahl.getByRole("button", { name: de["notiz.als_pdf"] })).toHaveAttribute("title", de["notiz.als_pdf"]);
  await wahl.getByRole("button", { name: de["notiz.als_pdf"] }).click();
  await expect(wahl).toBeHidden();

  expect(await page.evaluate(() => (window as unknown as { gedruckt: number }).gedruckt)).toBe(1);
  await leisteOeffnen(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toBeVisible();
  await expect(page.getByText("Systole vor Diastole")).toBeVisible();
  await expect(page.locator("header.kopf")).toBeHidden();
  await expect(leiste(page)).toBeHidden();
  await expect(page.getByRole("button", { name: de["notiz.herunterladen"] })).toBeHidden();
  await expect(page.getByText(de["notiz.art"])).toBeHidden();
});

test("Als MD und PNG lädt die Notiz als ZIP mit ihrem Titel herunter", async ({ person: { page } }) => {
  await notizOeffnen(page, "Herzzyklus", "Systole");

  const wahl = await wahlOeffnen(page);
  const download = page.waitForEvent("download");
  await wahl.getByRole("link", { name: de["notiz.als_md_png"] }).click();

  expect((await download).suggestedFilename()).toBe("Herzzyklus.zip");
});

test("Escape und ein Klick daneben schliessen die Wahl, ohne etwas herunterzuladen", async ({ person: { page } }) => {
  await notizOeffnen(page, "Niere", "Filtration");

  const wahl = await wahlOeffnen(page);
  await page.keyboard.press("Escape");
  await expect(wahl).toBeHidden();
  await expect(page.getByRole("button", { name: de["notiz.herunterladen"] })).toBeFocused();
  await wahlOeffnen(page);
  await page.mouse.click(5, 400);
  await expect(wahl).toBeHidden();
});
