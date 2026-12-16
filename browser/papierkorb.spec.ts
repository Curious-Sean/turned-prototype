import type { Page } from "@playwright/test";
import { dokumentHochgeladenSchema, dokumentSchema, notizBildSchema, notizSchema, papierkorbEintragSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { pngBauen } from "../test/png";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 99: "Löschen" an einer Notiz fragt nach und legt sie in den Papierkorb. Der Papierkorb in der Seitenleiste
// holt sie zurück. Ein Link auf eine Notiz im Papierkorb zeigt "Im Papierkorb" mit "Wiederherstellen".

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function notizAnlegen(page: Page, titel: string, inhalt: unknown[] = []) {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  expect((await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel, inhalt } })).ok()).toBe(true);
  return notiz.id;
}

async function notizZeigen(page: Page, titel: string) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: new RegExp(`^${titel}`) }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue(titel);
}

test("Löschen legt die Notiz nach Rückfrage in den Papierkorb, von dort kommt sie zurück", async ({ person: { page } }) => {
  const zielId = await notizAnlegen(page, "Herzzyklus");
  const link = { type: "notizLink", props: { notizId: zielId, ueberschriftId: "" } };
  await notizAnlegen(page, "Lernplan", [{ id: "l", type: "paragraph", props: {}, content: [link], children: [] }]);
  await page.reload();
  await notizZeigen(page, "Herzzyklus");

  const kopf = page.locator(".notiz-kopf");
  await kopf.getByRole("button", { name: de["loeschen"] }).click();
  const rueckfrage = page.getByRole("alertdialog", { name: de["loeschen"] });
  await expect(rueckfrage).toContainText(de["notiz.loeschen_frage"]);
  await rueckfrage.getByRole("button", { name: de["loeschen.abbrechen"] }).click();
  await expect(rueckfrage).toBeHidden();
  await kopf.getByRole("button", { name: de["loeschen"] }).click();
  await rueckfrage.getByRole("button", { name: de["loeschen"] }).click();
  await expect(page.getByText(de["loeschen.geloescht"], { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toBeHidden();

  // Der Link in "Lernplan" zeigt das Ziel im Papierkorb und holt es zurück.
  await notizZeigen(page, "Lernplan");
  const imText = page.locator(".notiz-text .im-papierkorb");
  await expect(imText).toContainText(`Herzzyklus · ${de["link.im_papierkorb"]}`);
  await imText.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();
  await expect(page.locator(".notiz-text").getByRole("link", { name: "Herzzyklus" })).toBeVisible();

  // Wieder löschen, dann über den Papierkorb in der Seitenleiste zurückholen.
  expect((await page.request.delete(`/api/notizen/${zielId}`, { headers: ursprung })).status()).toBe(204);
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["papierkorb"] }).click();
  const liste = page.getByRole("main").getByRole("listitem");
  await expect(liste).toHaveCount(1);
  await expect(liste).toContainText("Herzzyklus");
  await liste.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();
  await expect(page.getByRole("main")).toContainText(de["papierkorb.leer"]);
  await notizZeigen(page, "Herzzyklus");
});

// Ticket 192: Ein Bild, das die Person aus dem Text einer Notiz löscht, steht im Papierkorb und kommt von dort zurück.
// Holt "Rückgängig" im Editor es zurück, verschwindet der Eintrag.
test("ein aus der Notiz gelöschtes Bild steht im Papierkorb, Rückgängig und Wiederherstellen holen es zurück", async ({ person: { page } }) => {
  const id = await notizAnlegen(page, "Herzklappen");
  const hochgeladen = await page.request.post(`/api/notizen/${id}/bilder`, {
    headers: ursprung,
    multipart: { datei: { name: "klappe.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(4, 4)) } },
  });
  const { url } = notizBildSchema.parse(await hochgeladen.json());
  const absatz = (text: string) => ({ id: text, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] });
  const bild = { id: "bild", type: "image", props: { url }, content: undefined, children: [] };
  expect((await page.request.patch(`/api/notizen/${id}`, { headers: ursprung, data: { inhalt: [absatz("davor"), bild, absatz("danach")] } })).ok()).toBe(true);
  const imPapierkorb = async () => papierkorbEintragSchema.array().parse(await (await page.request.get("/api/papierkorb")).json()).map((e) => e.art);
  const gespeichert = (mitBild: boolean) =>
    page.waitForResponse((r) => {
      const daten = r.request().postData() ?? "";
      return r.request().method() === "PATCH" && daten.includes('"inhalt"') && daten.includes(url) === mitBild;
    });
  await page.reload();
  await notizZeigen(page, "Herzklappen");
  const text = page.locator(".notiz-text");

  const geloescht = gespeichert(false);
  await text.locator("img").click();
  await page.keyboard.press("Backspace");
  await geloescht;
  await expect(text.locator("img")).toHaveCount(0);
  expect(await imPapierkorb()).toEqual(["bild"]);

  const rueckgaengig = gespeichert(true);
  await page.keyboard.press("ControlOrMeta+z");
  await rueckgaengig;
  await expect(text.locator("img")).toHaveCount(1);
  expect(await imPapierkorb()).toEqual([]);

  const wieder = gespeichert(false);
  await text.locator("img").click();
  await page.keyboard.press("Backspace");
  await wieder;

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["papierkorb"] }).click();
  const eintrag = page.getByRole("main").getByRole("listitem");
  await expect(eintrag).toHaveCount(1);
  await expect(eintrag).toContainText("Herzklappen");
  await expect(eintrag).toContainText(de["papierkorb.art.bild"]);
  await eintrag.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();
  await expect(page.getByRole("main")).toContainText(de["papierkorb.leer"]);

  await notizZeigen(page, "Herzklappen");
  await expect(text.locator("img")).toHaveAttribute("src", url);
  await expect(text).toContainText(/davor[\s\S]*danach/);
});

// Ticket 197: Liegt ein Dokument im Papierkorb, zeigt ein Link auf eine seiner Seiten "Im Papierkorb" mit
// "Wiederherstellen". Wiederhergestellt führt er wieder auf die Seite.
/** Lädt ein PDF mit drei Seiten unter "Nicht zugeordnet" hoch und wartet, bis es eingelesen ist. */
async function pdfHochladen(page: Page) {
  const daten = pdfBauen([{ zeilen: ["Herz"] }, { zeilen: ["Niere"] }, { zeilen: ["Lunge"] }]);
  const upload = await page.request.post("/api/dokumente", {
    headers: ursprung,
    multipart: { datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(daten) }, nichtVertraulich: "true" },
  });
  const { id } = dokumentHochgeladenSchema.parse(await upload.json());
  await expect
    .poll(async () => dokumentSchema.parse(((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: unknown }).dokument).status, {
      timeout: 30_000,
    })
    .toBe("bereit");
  return id;
}

test("ein Link auf eine Seite eines Dokuments im Papierkorb holt das Dokument zurück und führt dann auf die Seite", async ({ person: { page } }) => {
  const dokumentId = await pdfHochladen(page);
  const link = { type: "zielLink", props: { art: "dokumentseite", zielId: dokumentId, seite: 2 } };
  await notizAnlegen(page, "Lernplan", [{ id: "l", type: "paragraph", props: {}, content: [link], children: [] }]);
  expect((await page.request.delete(`/api/dokumente/${dokumentId}`, { headers: ursprung })).status()).toBe(204);
  await page.reload();
  await notizZeigen(page, "Lernplan");

  const imText = page.locator(".notiz-text .im-papierkorb");
  await expect(imText).toContainText(`skript.pdf, S. 2 · ${de["link.im_papierkorb"]}`);
  await imText.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();

  await page.locator(".notiz-text").getByRole("link", { name: "skript.pdf, S. 2" }).click();
  await expect(page.getByRole("heading", { name: "skript.pdf" })).toBeVisible();
  await expect(page.locator(".viewer")).toContainText("S. 2 / 3");
});

test("der Seitenlink einer Skizze aus Seite skizzieren zeigt das Dokument im Papierkorb und holt es zurück", async ({ person: { page } }) => {
  const dokumentId = await pdfHochladen(page);
  const angelegt = await page.request.post("/api/skizzen", {
    headers: ursprung,
    multipart: {
      titel: "Niere skizziert",
      unterSkizzen: "true",
      dokumentId,
      seite: "2",
      szene: JSON.stringify({ elements: [{ id: "t1", type: "text", x: 0, y: 0, text: "Nephron" }], files: {} }),
      bild: { name: "skizze.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(40, 20)) },
    },
  });
  expect(angelegt.status()).toBe(201);
  expect((await page.request.delete(`/api/dokumente/${dokumentId}`, { headers: ursprung })).status()).toBe(204);
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.skizzen"]}`) }).click();
  await page.getByRole("main").getByRole("button", { name: de["skizze.bearbeiten"] }).click();

  const dialog = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"] });
  const geloescht = dialog.locator(".im-papierkorb");
  await expect(geloescht).toContainText(`skript.pdf S. 2 · ${de["link.im_papierkorb"]}`);
  await geloescht.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();

  await dialog.getByRole("button", { name: "skript.pdf S. 2" }).click();
  await expect(page.getByRole("heading", { name: "skript.pdf" })).toBeVisible();
  await expect(page.locator(".viewer")).toContainText("S. 2 / 3");
});
