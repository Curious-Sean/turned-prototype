import type { Page } from "@playwright/test";
import { diagrammSchema, linkZieleSchema, notizSchema, sessionSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 220: In eine eigene Notiz bettet die Person über "/" oder "![[" eine Mitschrift ein, ganz oder einen Abschnitt
// ab einer Überschrift, und ein gespeichertes Diagramm. Wie bei der eingebetteten Notiz (Ticket 106) zeigt der Block
// den aktuellen Stand, bearbeitet wird am Ursprung.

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
  return page.locator(".notiz-text [contenteditable='true']").first();
}

const leer = (id: string) => ({ id, type: "paragraph", props: {}, content: [], children: [] });

/** Klickt in den leeren Absatz mit dieser Block-ID. */
async function inAbsatz(page: Page, id: string) {
  await page.locator(`.notiz-text [data-id="${id}"] .bn-inline-content`).click();
}

function gespeichert(page: Page, text: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/api/notizen/") && (r.request().postData() ?? "").includes(text),
  );
}

/** Eine Session "Nachlast" ohne Thema mit Mitschrift; gibt Session und ID der Mitschrift zurück. */
async function mitschriftAnlegen(page: Page) {
  const session = sessionSchema.parse(
    await (await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: null, schwerpunkt: "Nachlast" } })).json(),
  );
  const mitschrift = await page.request.patch(`/api/sessions/${session.id}/mitschrift`, {
    headers: ursprung,
    data: { markdown: "## Konzepte\n### Afterload\nDruck, gegen den das Herz pumpt\n\n## Fakten\nKammer wirft 70 ml aus" },
  });
  expect(mitschrift.ok()).toBe(true);
  const ziele = linkZieleSchema.parse(await (await page.request.get("/api/links/ziele")).json());
  return { sessionId: session.id, mitschriftId: ziele.mitschriften.find((m) => m.sessionId === session.id)?.id ?? "" };
}

async function diagrammAnlegen(page: Page, titel: string, mermaid: string) {
  const d = diagrammSchema.parse(await (await page.request.post("/api/diagramme", { headers: ursprung, data: {} })).json());
  expect((await page.request.patch(`/api/diagramme/${d.id}`, { headers: ursprung, data: { titel, mermaid } })).ok()).toBe(true);
  return d.id;
}

test('"![[" bettet eine Mitschrift ganz oder ab einem Abschnitt ein; ein Klick öffnet sie, und sie nennt die Notiz in "Verlinkt von"', async ({
  person: { page },
}) => {
  await mitschriftAnlegen(page);
  await notizAnlegen(page, "Zusammenfassung", [leer("a"), leer("b")]);
  await page.reload();
  await notizZeigen(page, "Zusammenfassung");

  await inAbsatz(page, "a");
  await page.keyboard.type("![[Nachl");
  const menue = page.locator(".bn-suggestion-menu");
  await expect(menue.locator(".bn-suggestion-menu-label")).toHaveText([de["link.gruppe.mitschriften"]]);
  await expect(menue.getByRole("option")).toHaveText(["Nachlast"]);
  let eingebettet = gespeichert(page, "mitschriftEinbettung");
  await page.keyboard.press("Enter");
  await eingebettet;

  const kaesten = page.locator(".notiz-text .einbettung");
  await expect(kaesten.first()).toContainText("Druck, gegen den das Herz pumpt");
  await expect(kaesten.first()).toContainText("Kammer wirft 70 ml aus");
  await expect(kaesten.first().locator("[contenteditable='true']")).toHaveCount(0);

  await inAbsatz(page, "b");
  await page.keyboard.type("![[Nachlast#");
  await expect(menue.getByRole("option")).toContainText([de["mitschrift.konzepte"], "Afterload", de["mitschrift.fakten"]]);
  eingebettet = gespeichert(page, "ueberschriftId");
  await menue.getByRole("option", { name: de["mitschrift.konzepte"] }).click();
  await eingebettet;

  const abschnitt = kaesten.nth(1);
  await expect(abschnitt).toContainText("Druck, gegen den das Herz pumpt");
  await expect(abschnitt).not.toContainText("Kammer wirft 70 ml aus");

  // Die Mitschrift steht in ihrer Session; "Verlinkt von" darunter prüft test/notiz-links.test.ts.
  await abschnitt.getByText("Druck, gegen den das Herz pumpt").click();
  await expect(page.getByRole("heading", { name: "Nachlast", level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveCount(0);
});

test('"/" und "Einbetten" bettet ein gespeichertes Diagramm gezeichnet ein, ein kaputtes als Quelltext; ein Klick öffnet es mit "Verlinkt von"', async ({
  person: { page },
}) => {
  const gut = await diagrammAnlegen(page, "Frank-Starling", "flowchart LR\n  A[Vorlast] --> B[Schlagvolumen]");
  const kaputt = await diagrammAnlegen(page, "Kaputt", "kein mermaid {{");
  await notizAnlegen(page, "Zusammenfassung", [leer("a"), leer("b")]);
  await page.reload();
  await notizZeigen(page, "Zusammenfassung");

  await inAbsatz(page, "a");
  await page.keyboard.type("/einbett");
  await page.keyboard.press("Enter");
  const menue = page.locator(".bn-suggestion-menu");
  await expect(menue.locator(".bn-suggestion-menu-label")).toHaveText([de["link.gruppe.notizen"], de["link.gruppe.diagramme"]]);
  let eingebettet = gespeichert(page, gut);
  await menue.getByRole("option", { name: "Frank-Starling" }).click();
  await eingebettet;

  await inAbsatz(page, "b");
  await page.keyboard.type("![[Kaputt");
  await expect(menue.getByRole("option")).toHaveText(["Kaputt"]);
  eingebettet = gespeichert(page, kaputt);
  await page.keyboard.press("Enter");
  await eingebettet;

  const kaesten = page.locator(".notiz-text .einbettung");
  await expect(kaesten.first().getByRole("img", { name: de["diagramm.bild"] })).toContainText("Schlagvolumen");
  await expect(kaesten.nth(1).locator(".diagramm-quelltext")).toHaveText("kein mermaid {{");

  await kaesten.first().getByRole("img").click();
  await expect(page.getByRole("textbox", { name: de["diagrammansicht.titel"] })).toHaveValue("Frank-Starling");
  const verlinkt = page.getByRole("region", { name: de["notiz.verlinkt_von"] });
  await expect(verlinkt.getByRole("button")).toHaveText(["Zusammenfassung"]);
});

test('Liegt das Ziel im Papierkorb, steht "Im Papierkorb"; Wiederherstellen holt das Diagramm oder die Session der Mitschrift zurück', async ({
  person: { page },
}) => {
  const { sessionId, mitschriftId } = await mitschriftAnlegen(page);
  const diagrammId = await diagrammAnlegen(page, "Frank-Starling", "flowchart LR\n  A[Vorlast] --> B[Schlagvolumen]");
  await notizAnlegen(page, "Zusammenfassung", [
    { id: "m", type: "mitschriftEinbettung", props: { mitschriftId, ueberschriftId: "" }, children: [] },
    { id: "d", type: "diagrammEinbettung", props: { diagrammId }, children: [] },
  ]);
  expect((await page.request.delete(`/api/diagramme/${diagrammId}`, { headers: ursprung })).ok()).toBe(true);
  expect((await page.request.delete(`/api/sessions/${sessionId}`, { headers: ursprung, data: { mitschrift: true } })).ok()).toBe(true);
  await page.reload();
  await notizZeigen(page, "Zusammenfassung");

  const kaesten = page.locator(".notiz-text .einbettung");
  await expect(kaesten.first()).toContainText(`${de["link.mitschrift"].replace("{name}", "Nachlast")} · ${de["link.im_papierkorb"]}`);
  await expect(kaesten.first()).not.toContainText("Druck, gegen den das Herz pumpt");
  await expect(kaesten.nth(1)).toContainText(`Frank-Starling · ${de["link.im_papierkorb"]}`);

  await kaesten.nth(1).getByRole("button", { name: de["papierkorb.wiederherstellen"] }).click();
  await expect(kaesten.nth(1).getByRole("img", { name: de["diagramm.bild"] })).toBeVisible();
  await kaesten.first().getByRole("button", { name: de["einbettung.wiederherstellen.session"].replace("{name}", "Nachlast") }).click();
  await expect(kaesten.first()).toContainText("Druck, gegen den das Herz pumpt");
});
