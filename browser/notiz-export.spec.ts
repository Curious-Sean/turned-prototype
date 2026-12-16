import type { Page } from "@playwright/test";
import { notizSchema } from "../src/shared/schemas";
import { de, expect, leiste, leisteOeffnen, test } from "./fixtures";

// Ticket 107: Export einer eigenen Notiz. "Als PDF" öffnet das Drucken des Browsers, gedruckt wird nur die Notiz ohne
// Kopfleiste, Seitenleiste und Knöpfe. "Als MD und PNG" (Ticket 153) lädt ein ZIP mit dem Titel der Notiz als Namen herunter.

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

  await page.getByRole("button", { name: de["notiz.als_pdf"] }).click();

  expect(await page.evaluate(() => (window as unknown as { gedruckt: number }).gedruckt)).toBe(1);
  await leisteOeffnen(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toBeVisible();
  await expect(page.getByText("Systole vor Diastole")).toBeVisible();
  await expect(page.locator("header.kopf")).toBeHidden();
  await expect(leiste(page)).toBeHidden();
  await expect(page.getByRole("button", { name: de["notiz.als_pdf"] })).toBeHidden();
  await expect(page.getByRole("link", { name: "Als MD und PNG" })).toBeHidden();
  await expect(page.getByText(de["notiz.art"])).toBeHidden();
});

test("Als MD und PNG lädt die Notiz als ZIP mit ihrem Titel herunter", async ({ person: { page } }) => {
  await notizOeffnen(page, "Herzzyklus", "Systole");

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Als MD und PNG" }).click();

  expect((await download).suggestedFilename()).toBe("Herzzyklus.zip");
});
