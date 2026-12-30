import type { Locator, Page } from "@playwright/test";
import { notizSchema, skizzeSchema } from "../src/shared/schemas";
import { pngBauen } from "../test/png";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 102: Skizze in einer eigenen Notiz. Über "/" kommt eine neue oder eine vorhandene Skizze in die Notiz. Die
// Notiz zeigt das Vorschaubild, ein Klick öffnet die Zeichenfläche. Die Skizze steht auch unter Inhalte, Skizzen.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
// Ticket 131: Nach dem Bearbeiten trägt die Adresse eine Versionsmarke, damit der Browser das neue Bild lädt.
const BILD_ADRESSE = /^\/api\/skizzen\/([0-9a-f-]{36})\/bild(?:\?v=\d+)?$/;

async function inhalteZeigen(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  return nav;
}

async function notizOeffnen(page: Page, titel: string, inhalt?: unknown[]) {
  const notiz = await notizAnlegen(page, titel, inhalt);
  await page.reload();
  return { text: await notizZeigen(page, titel), id: notiz.id };
}

async function notizAnlegen(page: Page, titel: string, inhalt?: unknown[]) {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  expect((await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel, inhalt } })).ok()).toBe(true);
  return notiz;
}

/** Öffnet die Notiz über Inhalte, Notizen in der Seitenleiste, ohne neues Laden der Seite. */
async function notizZeigen(page: Page, titel: string) {
  const nav = await inhalteZeigen(page);
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: titel }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue(titel);
  return page.locator(".notiz-text [contenteditable='true']");
}

/** Legt über die API eine Skizze unter Skizzen an, mit einem Rechteck und einem PNG dieser Grösse. */
async function skizzeAnlegen(page: Page, titel: string, breite: number, hoehe: number) {
  const angelegt = await page.request.post("/api/skizzen", {
    headers: ursprung,
    multipart: {
      titel,
      unterSkizzen: "true",
      szene: JSON.stringify({ elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 }], files: {} }),
      bild: { name: "skizze.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(breite, hoehe)) },
    },
  });
  return skizzeSchema.pick({ id: true }).parse(await angelegt.json()).id;
}

/** Breite des Bildes, wie der Browser es geladen hat. Zeigt, welche Fassung einer Skizze er hat. */
function bildBreite(bild: Locator) {
  return bild.evaluate((b: HTMLImageElement) => b.naturalWidth);
}

/** Der gespeicherte Inhalt der Notiz als JSON-Text. */
async function inhalt(page: Page, id: string) {
  return JSON.stringify(notizSchema.parse(await (await page.request.get(`/api/notizen/${id}`)).json()).inhalt);
}

/** Wartet, bis die Notiz mit `text` im Inhalt gespeichert ist. Vor der Änderung aufrufen. */
function gespeichert(page: Page, text: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/api/notizen/") && (r.request().postData() ?? "").includes(text),
  );
}

/** Öffnet im Menü "/" den Eintrag "Skizze". Der Cursor steht in einem leeren Absatz. */
async function skizzeWaehlen(page: Page) {
  await page.keyboard.type("/");
  const menue = page.getByRole("listbox");
  await menue.getByRole("option").filter({ has: page.getByText(de["notiz.menue.skizze"], { exact: true }) }).click();
  return page.getByRole("dialog", { name: de["skizze.einfuegen"] });
}

/** Zieht in der Zeichenfläche des Dialogs ein Rechteck auf, `versatz` Pixel nach rechts verschoben. */
async function rechteckZeichnen(page: Page, dialog: Locator, versatz = 0) {
  await dialog.getByTestId("toolbar-rectangle").click({ force: true });
  const flaeche = await dialog.locator("canvas.interactive").boundingBox();
  if (!flaeche) throw new Error("Zeichenfläche fehlt");
  await page.mouse.move(flaeche.x + 450 + versatz, flaeche.y + 150);
  await page.mouse.down();
  await page.mouse.move(flaeche.x + 550 + versatz, flaeche.y + 250, { steps: 8 });
  await page.mouse.up();
}

async function skizzeImText(text: Locator) {
  const bild = text.getByRole("img", { name: de["skizze.bild"] });
  await expect(bild).toBeVisible();
  await expect.poll(() => bild.evaluate((b: HTMLImageElement) => b.naturalWidth)).toBeGreaterThan(0);
  const id = BILD_ADRESSE.exec((await bild.getAttribute("src")) ?? "")?.[1];
  if (!id) throw new Error("Bild ohne Adresse einer Skizze");
  return { bild, id };
}

test("neue Skizze über / zeichnen, per Klick bearbeiten, nach neuem Laden da und unter Inhalte, Skizzen", async ({
  person: { page },
}) => {
  const { text, id: notizId } = await notizOeffnen(page, "Herz");
  await text.click();

  const wahl = await skizzeWaehlen(page);
  await wahl.getByRole("button", { name: de["skizze.neu"] }).click();
  const neu = page.getByRole("dialog", { name: de["skizze.titel"] });
  await neu.getByRole("textbox", { name: de["skizze.name"] }).fill("Herzzyklus");
  await rechteckZeichnen(page, neu);
  const ersteGespeichert = gespeichert(page, '"skizze"');
  await neu.getByRole("button", { name: de["skizze.speichern"] }).click();
  await expect(neu).toBeHidden();
  await ersteGespeichert;
  const erste = await skizzeImText(text);

  // Ein Klick aufs Bild öffnet die Zeichenfläche mit der Skizze. Ticket 131: Speichern überschreibt die Skizze, die
  // Notiz zeigt sofort das neue Bild.
  const ersteBreite = await bildBreite(erste.bild);
  await erste.bild.click();
  const bearbeiten = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"] });
  await expect(bearbeiten.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("Herzzyklus");
  await expect(bearbeiten.locator("canvas.interactive")).toBeVisible();
  await rechteckZeichnen(page, bearbeiten, 200);
  await bearbeiten.getByRole("button", { name: de["skizze.speichern"] }).click();
  await expect(bearbeiten).toBeHidden();
  await expect.poll(async () => bildBreite((await skizzeImText(text)).bild)).toBeGreaterThan(ersteBreite);
  expect((await skizzeImText(text)).id).toBe(erste.id);
  const ergaenzt = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${erste.id}`)).json());
  expect(ergaenzt.szene.elements.map((e) => e.type)).toEqual(["rectangle", "rectangle"]);
  await expect.poll(() => inhalt(page, notizId)).toContain(erste.id);

  await page.reload();
  const nav = await inhalteZeigen(page);
  const skizzen = nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.skizzen"]}`) });
  await expect(skizzen).toContainText("1");
  await skizzen.click();
  const raster = page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.skizzen"] });
  await expect(raster.getByRole("listitem")).toHaveCount(1);
  await expect(raster.getByRole("listitem")).toContainText("Herzzyklus");
  await (await inhalteZeigen(page)).getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: "Herz" }).click();
  expect((await skizzeImText(page.locator(".notiz-text [contenteditable='true']"))).id).toBe(erste.id);
});

test("eine vorhandene Skizze über / wählen", async ({ person: { page } }) => {
  const id = await skizzeAnlegen(page, "Nephron", 40, 20);
  const { text } = await notizOeffnen(page, "Niere");
  await text.click();

  const wahl = await skizzeWaehlen(page);
  const fertig = gespeichert(page, id);
  await wahl.getByRole("button", { name: "Nephron" }).click();
  await fertig;

  await expect(wahl).toBeHidden();
  expect((await skizzeImText(text)).id).toBe(id);
});

// Ticket 131: Eine Skizze in zwei Notizen ist dieselbe. Wer sie in einer bearbeitet, sieht in der anderen die neue
// Fassung, ohne neues Laden und danach.
test("Skizze in zwei Notizen, in einer bearbeitet, die andere zeigt die neue Fassung", async ({ person: { page } }) => {
  const id = await skizzeAnlegen(page, "Nephron", 40, 20);
  const block = { id: "s", type: "skizze", props: { skizzeId: id }, children: [] };
  await notizAnlegen(page, "Niere", [block]);
  await notizAnlegen(page, "Harn", [block]);
  await page.reload();
  const niere = await skizzeImText(await notizZeigen(page, "Niere"));
  expect(await bildBreite(niere.bild)).toBe(40);

  const harn = await skizzeImText(await notizZeigen(page, "Harn"));
  await harn.bild.click();
  const bearbeiten = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"] });
  await expect(bearbeiten.locator("canvas.interactive")).toBeVisible();
  await rechteckZeichnen(page, bearbeiten, 200);
  await bearbeiten.getByRole("button", { name: de["skizze.speichern"] }).click();
  await expect(bearbeiten).toBeHidden();
  await expect.poll(async () => bildBreite((await skizzeImText(page.locator(".notiz-text [contenteditable='true']"))).bild)).not.toBe(40);
  const neueBreite = await bildBreite((await skizzeImText(page.locator(".notiz-text [contenteditable='true']"))).bild);

  const wieder = await skizzeImText(await notizZeigen(page, "Niere"));
  expect(wieder.id).toBe(id);
  await expect.poll(() => bildBreite(wieder.bild)).toBe(neueBreite);
  await page.reload();
  const nachLaden = await skizzeImText(await notizZeigen(page, "Niere"));
  await expect.poll(() => bildBreite(nachLaden.bild)).toBe(neueBreite);
});

// Ticket 652: Der Notizeditor stellte die ganze Seite auf dunkel, sobald das Betriebssystem dunkel ist. Felder und Knöpfe
// ohne eigene Schriftfarbe wurden weiss auf hell.
test("mit dunklem Betriebssystem bleibt die Schrift dunkel, beim Zeichnen ist der Zeiger zu sehen", async ({ person: { page } }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { text } = await notizOeffnen(page, "Herz");
  await text.click();
  const wahl = await skizzeWaehlen(page);
  await wahl.getByRole("button", { name: de["skizze.neu"] }).click();
  const dialog = page.getByRole("dialog", { name: de["skizze.titel"] });
  await dialog.getByTestId("toolbar-rectangle").click({ force: true });
  const zeiger = await dialog.locator("canvas.interactive").evaluate((c) => getComputedStyle(c).cursor);
  await dialog.locator(".dialog-fuss").getByRole("button", { name: de["skizze.abbrechen"] }).click();

  const farbe = (el: Element) => getComputedStyle(el).color;
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.ordner"] }).click();
  await nav.getByRole("button", { name: de["leiste.neu.ordner"], exact: true }).or(nav.getByRole("button", { name: de["leiste.erster_ordner"], exact: true })).first().click();
  const ordnername = nav.getByRole("textbox", { name: de["leiste.ordnername"] });
  await ordnername.fill("Vorklinik");
  const ordnerFarbe = await ordnername.evaluate(farbe);
  if (process.env.TURNED_BILDER_652) await page.screenshot({ path: `${process.env.TURNED_BILDER_652}/ordner.png` });
  await page.keyboard.press("Escape");
  await nav.getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await nav.getByRole("button", { name: de["leiste.suche.filter"], exact: true }).click();
  const filter = nav.getByRole("button", { name: de["leiste.suche.filter.dokumente"] });
  const filterFarbe = await filter.evaluate(farbe);
  if (process.env.TURNED_BILDER_652) await page.screenshot({ path: `${process.env.TURNED_BILDER_652}/filter.png` });

  await page.reload();
  await page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  await page.getByRole("button", { name: de["e_learning.erstellen"] }).click();
  const ziel = page.getByRole("textbox", { name: de["e_learning.feld_titel"] });
  await ziel.fill("Herz");
  if (process.env.TURNED_BILDER_652) await page.screenshot({ path: `${process.env.TURNED_BILDER_652}/e-learning.png` });
  // Schwarz ist die Schriftfarbe des Browsers für helle Felder ohne eigene Angabe.
  for (const f of [ordnerFarbe, filterFarbe, await ziel.evaluate(farbe)]) expect(["rgb(0, 0, 0)", "rgb(31, 29, 24)"]).toContain(f);
  expect(zeiger).toContain("url(");
});
