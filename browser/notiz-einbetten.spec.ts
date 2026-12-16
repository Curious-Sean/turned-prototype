import type { Page } from "@playwright/test";
import { notizSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 106: Über "/" oder "![[" bettet die Person eine eigene Notiz, einen Abschnitt ab einer Überschrift oder eine
// Seite eines PDFs ein. Eingebettetes zeigt den aktuellen Stand, nur lesend; bearbeitet wird am Ursprung.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function notizAnlegen(page: Page, titel: string, inhalt?: unknown[]) {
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
  return page.locator(".notiz-text [contenteditable='true']").first();
}

function gespeichert(page: Page, text: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/api/notizen/") && (r.request().postData() ?? "").includes(text),
  );
}

function absatz(id: string, text: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] };
}

function ueberschrift(id: string, text: string, ebene = 2) {
  return { id, type: "heading", props: { level: ebene }, content: [{ type: "text", text, styles: {} }], children: [] };
}

const einbettung = (notizId: string, ueberschriftId = "") => ({ id: `e-${notizId}-${ueberschriftId}`, type: "notizEinbettung", props: { notizId, ueberschriftId }, children: [] });

test('"![[" bettet eine Notiz ein: nur lesend, mit aktuellem Stand, ein Klick öffnet sie', async ({ person: { page } }) => {
  const zielId = await notizAnlegen(page, "Herzzyklus", [absatz("a", "Systole folgt der Diastole")]);
  await notizAnlegen(page, "Lernplan", []);
  await page.reload();
  const text = await notizZeigen(page, "Lernplan");

  await text.click();
  await page.keyboard.type("![[herz");
  await expect(page.locator(".bn-suggestion-menu").getByRole("option")).toHaveText(["Herzzyklus"]);
  const eingebettet = gespeichert(page, "notizEinbettung");
  await page.keyboard.press("Enter");
  await eingebettet;

  const kasten = page.locator(".notiz-text .einbettung");
  await expect(kasten).toContainText("Systole folgt der Diastole");
  await expect(kasten.locator("[contenteditable='true']")).toHaveCount(0);

  await page.request.patch(`/api/notizen/${zielId}`, { headers: ursprung, data: { inhalt: [absatz("a", "Neu: Austreibung")] } });
  await page.reload();
  await notizZeigen(page, "Lernplan");
  await expect(kasten).toContainText("Neu: Austreibung");

  await kasten.getByText("Neu: Austreibung").click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Herzzyklus");
});

test('"![[Titel#" bettet den Abschnitt ab der Überschrift bis zur nächsten gleich hohen ein', async ({ person: { page } }) => {
  await notizAnlegen(page, "Herzzyklus", [
    ueberschrift("h1", "Diastole"),
    absatz("a", "Kammer füllt sich"),
    ueberschrift("h2", "Systole"),
    absatz("b", "Kammer zieht sich zusammen"),
  ]);
  await notizAnlegen(page, "Lernplan", []);
  await page.reload();
  const text = await notizZeigen(page, "Lernplan");

  await text.click();
  await page.keyboard.type("![[Herzzyklus#");
  await expect(page.locator(".bn-suggestion-menu").getByRole("option")).toHaveText(["Diastole", "Systole"]);
  const eingebettet = gespeichert(page, "h1");
  await page.keyboard.press("Enter");
  await eingebettet;

  const kasten = page.locator(".notiz-text .einbettung");
  await expect(kasten).toContainText("Kammer füllt sich");
  await expect(kasten).not.toContainText("Systole");
});

const SKRIPT = pdfBauen([{ zeilen: ["Herz"] }, { zeilen: ["Niere"] }, { zeilen: ["Lunge"] }]);

async function pdfHochladen(page: Page) {
  const thema = (await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Kardiologie" } })).json()) as { id: string };
  const upload = await page.request.post(`/api/themen/${thema.id}/dokumente`, {
    headers: ursprung,
    multipart: { datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) }, nichtVertraulich: "true" },
  });
  const { id } = (await upload.json()) as { id: string };
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: { status: string } }).dokument.status, {
      timeout: 15_000,
    })
    .toBe("bereit");
  return id;
}

test('"/" und "Einbetten" bettet eine PDF-Seite als Bild ein, ein Klick öffnet den Viewer dort', async ({ person: { page } }) => {
  await pdfHochladen(page);
  await notizAnlegen(page, "Lernplan", []);
  await page.reload();
  const text = await notizZeigen(page, "Lernplan");

  await text.click();
  await page.keyboard.type("/einbett");
  await page.keyboard.press("Enter");
  const menue = page.locator(".bn-suggestion-menu");
  await menue.getByRole("option", { name: "skript.pdf" }).click();
  await expect(menue.getByRole("option")).toHaveText(["Seite 1", "Seite 2", "Seite 3"]);
  const eingebettet = gespeichert(page, "seitenEinbettung");
  await menue.getByRole("option", { name: "Seite 2" }).click();
  await eingebettet;

  const seite = page.locator(".notiz-text").getByRole("button", { name: "skript.pdf, S. 2" });
  await expect.poll(() => seite.locator("canvas").evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(100);
  await seite.click();
  await expect(page.getByRole("heading", { name: "skript.pdf" })).toBeVisible();
  await expect(page.locator(".viewer")).toContainText("S. 2 / 3");
});

test("Keine Schleife: Eine Notiz, die sich selbst oder über eine andere einbettet, zeigt einen Hinweis", async ({ person: { page } }) => {
  const a = await notizAnlegen(page, "Herz", []);
  const b = await notizAnlegen(page, "Niere", [absatz("n", "Text der Niere"), einbettung(a)]);
  await page.request.patch(`/api/notizen/${a}`, { headers: ursprung, data: { inhalt: [absatz("h", "Text des Herzens"), einbettung(a), einbettung(b)] } });
  await page.reload();
  await notizZeigen(page, "Herz");

  const text = page.locator(".notiz-text");
  // Die Einbettung von sich selbst und die von "Herz" in "Niere" zeigen den Hinweis, "Niere" selbst ihren Text.
  await expect(text.getByText(de["einbettung.schleife"])).toHaveCount(2);
  await expect(text.locator(".einbettung").getByText("Text der Niere")).toBeVisible();
  await expect(text.getByText("Text des Herzens")).toHaveCount(1);
});

test('Liegt die eingebettete Notiz im Papierkorb, steht dort "Im Papierkorb"; Wiederherstellen zeigt sie wieder', async ({ person: { page } }) => {
  const zielId = await notizAnlegen(page, "Herzzyklus", [absatz("a", "Systole")]);
  await notizAnlegen(page, "Lernplan", [einbettung(zielId)]);
  expect((await page.request.delete(`/api/notizen/${zielId}`, { headers: ursprung })).ok()).toBe(true);
  await page.reload();
  await notizZeigen(page, "Lernplan");

  const kasten = page.locator(".notiz-text .einbettung");
  await expect(kasten).toContainText(`Herzzyklus · ${de["link.im_papierkorb"]}`);
  await expect(kasten).not.toContainText("Systole");
  await kasten.getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();
  await expect(kasten).toContainText("Systole");
});
