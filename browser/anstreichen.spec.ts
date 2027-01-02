import type { Page } from "@playwright/test";
import { pdfBauen } from "../test/pdf";
import { mitschriftSchema, notizSchema, sessionSchema, themaSchema, type Gespraech, type PlanSchritt, type Zitat } from "../src/shared/schemas";
import { de, expect, imViewerOeffnen, test, zurSessionHolen } from "./fixtures";

// Ticket 263: Wer in einer Session Text anstreicht, bekommt die Leiste mit "Zitieren" und "In die Mitschrift", siehe
// 03-lernablauf.md, "Text anstreichen". Gespräch und Turny kommen abgefangen, Mitschrift, Notiz und PDF vom Server.

const TURNY = "ACE-Hemmer senken die Nachlast.";
const EIGENE = "Dann muss das Herz weniger Kraft aufwenden.";
/** Ohne den Punkt, den die Maus am Zeilenende nicht sicher trifft. */
const PDF_ZEILE = "Die Nachlast ist der Druck";
const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Öffnet eine Session mit einem PDF, einer eigenen Notiz und je einer Nachricht von Turny und der Person. */
async function sessionOeffnen(page: Page) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herzinsuffizienz" } })).json());
  await page.request.post(`/api/themen/${thema.id}/lernziele`, {
    headers: ursprung,
    data: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  const upload = await page.request.post(`/api/themen/${thema.id}/dokumente`, {
    headers: ursprung,
    multipart: {
      datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfBauen([{ zeilen: ["Kreislauf", `${PDF_ZEILE}.`] }])) },
      nichtVertraulich: "true",
    },
  });
  const { id } = (await upload.json()) as { id: string };
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: { status: string } }).dokument.status, { timeout: 15_000 })
    .toBe("bereit");
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, {
    headers: ursprung,
    data: {
      titel: "Vorlast",
      inhalt: [{ id: "n1", type: "paragraph", props: {}, content: [{ type: "text", text: "Füllung am Ende der Diastole", styles: {} }], children: [] }],
    },
  });
  await page.reload();

  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json());
    const plan: PlanSchritt[] = [{ nr: 1, name: "Nachlast", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const gespraech: Gespraech = {
    nachrichten: [
      { id: "00000000-0000-4000-8000-000000000001", rolle: "turny", text: TURNY, sicherheit: null, zeitpunkt: new Date().toISOString() },
      { id: "00000000-0000-4000-8000-000000000002", rolle: "person", text: EIGENE, sicherheit: 70, zeitpunkt: new Date().toISOString() },
    ],
    offen: { art: "lernzielfrage", text: "Was ändert sich für das Herz?", eigenschaften: [] },
    dokumente: [{ kurz: "D1", id, dateiname: "skript.pdf", art: "pdf" }],
    bewertungen: [],
    grobfragen: [],
    hinweise: [],
    nebenfragen: [],
  };
  await page.route("**/api/sessions/*/gespraech", (route) => route.fulfill({ json: gespraech }));
  /** Der Text, den die Person schickte, je Ziel. Die Nachricht steht danach im Gespräch, wie der Server sie liefert. */
  const geschickt: { ziel: "turny" | "nebenfragen"; text: string; zitate: string[] }[] = [];
  for (const ziel of ["turny", "nebenfragen"] as const)
    await page.route(`**/api/sessions/*/${ziel}`, async (route) => {
      const { text, zitate } = route.request().postDataJSON() as { text: string; zitate: Zitat[] };
      geschickt.push({ ziel, text: text.trim(), zitate: zitate.map((z) => z.text) });
      const nachricht = { id: crypto.randomUUID(), rolle: "turny" as const, text: "Gut erkannt.", sicherheit: null, zeitpunkt: new Date().toISOString() };
      if (ziel === "turny") gespraech.nachrichten.push({ ...nachricht, id: crypto.randomUUID(), rolle: "person", text, zitate }, nachricht);
      else gespraech.nebenfragen?.push({ id: crypto.randomUUID(), frage: text, rueckfrage: nachricht.text, gedanke: null, antwort: null, zitate, zeitpunkt: nachricht.zeitpunkt });
      await route.fulfill({
        headers: { "content-type": "text/event-stream" },
        body: `event: fertig\ndata: ${JSON.stringify({ art: "fertig", nachricht })}\n\n`,
      });
    });

  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  // Ticket 707: Lernziele ohne Dokument wählen keines vor.
  await dialog.getByRole("button", { name: /skript\.pdf/ }).click();
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText(TURNY)).toBeVisible();
  return geschickt;
}

/** Die Leiste. Im PDF trägt sie auch die Farben zum Markieren und heisst danach. */
const leiste = (page: Page) => page.locator(".anstreichleiste");

/** Streicht die ganze Zeile mit einem Dreifachklick an. */
async function anstreichen(page: Page, text: string) {
  // Rückt die Seite während des Klicks noch zurecht, reicht die Auswahl in den Knopf darunter. Dann noch einmal.
  await expect(async () => {
    await page.getByText(text).first().click({ clickCount: 3 });
    await expect(leiste(page)).toBeVisible({ timeout: 1500 });
  }).toPass();
}

/** Zieht im PDF mit der Maus über die ganze Zeile. */
async function imPdfAnstreichen(page: Page, text: string) {
  const zeile = page.locator(".textLayer span", { hasText: text });
  await zeile.scrollIntoViewIfNeeded();
  const z = await zeile.boundingBox();
  if (!z) throw new Error(`Zeile ${text} ohne Fläche`);
  await page.mouse.move(z.x + 1, z.y + z.height / 2);
  await page.mouse.down();
  await page.mouse.move(z.x + z.width - 1, z.y + z.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(leiste(page)).toBeVisible();
}

async function zitieren(page: Page, ziel: "hauptchat" | "nebenfrage") {
  await leiste(page).getByRole("button", { name: de["zitat.zitieren"] }).click();
  await leiste(page).getByRole("button", { name: de[`zitat.ziel.${ziel}`] }).click();
  await expect(leiste(page)).toBeHidden();
}

test("Zitate aus Antwort, eigener Nachricht, Notiz und PDF stehen als Kärtchen im gewählten Feld, je mit Platz für eine Bemerkung", async ({
  person: { page },
}) => {
  const geschickt = await sessionOeffnen(page);
  const feld = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  await expect(page.getByText(de["schritt.neue_zeile"])).toBeVisible();

  // Nach dem Zitieren steht der Cursor hinter dem Kärtchen, die Person schreibt gleich weiter.
  await anstreichen(page, TURNY);
  await zitieren(page, "hauptchat");
  await expect(feld).toBeFocused();
  await page.keyboard.type("keine Ahnung");
  await anstreichen(page, EIGENE);
  await zitieren(page, "hauptchat");
  await expect(feld).toBeFocused();
  await page.keyboard.type("stimmt das?");

  // Aus der Notiz im Viewer: Nach dem Zitieren steht das Feld wieder da.
  await zurSessionHolen(page, "Vorlast");
  await imViewerOeffnen(page, "Vorlast");
  await anstreichen(page, "Füllung am Ende der Diastole");
  await zitieren(page, "hauptchat");
  await expect(feld).toBeFocused();
  await page.keyboard.type("und das?");
  const kaertchen = feld.locator(".zitat-chip");
  await expect(kaertchen).toHaveText([TURNY, EIGENE, "Füllung am Ende der Diastole"]);
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await page.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(feld).toHaveText("");

  // Aus dem PDF in die Nebenfrage, die sich dafür selbst öffnet. Der Server bekommt Dokument und Seite.
  await imViewerOeffnen(page, "skript.pdf");
  await imPdfAnstreichen(page, PDF_ZEILE);
  await expect(leiste(page).getByRole("button", { name: de["markierung.farbe.gruen"] })).toBeVisible();
  await zitieren(page, "nebenfrage");
  const neben = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(neben.getByRole("textbox", { name: de["nebenfrage.eingabe"] })).toBeFocused();
  await page.keyboard.type("Welcher Druck?");
  await neben.getByRole("button", { name: de["nebenfrage.fragen"], exact: true }).click();

  await expect.poll(() => geschickt).toEqual([
    { ziel: "turny", text: "[Zitat 1] keine Ahnung\n[Zitat 2] stimmt das?\n[Zitat 3] und das?", zitate: [TURNY, EIGENE, "Füllung am Ende der Diastole"] },
    { ziel: "nebenfragen", text: "[Zitat 1] Welcher Druck?", zitate: [PDF_ZEILE] },
  ]);
});

test("„In die Mitschrift“ öffnet die Mitschrift an der neuen Stelle, der Zurück-Knopf nimmt Klick für Klick die letzte Änderung zurück", async ({
  person: { page },
}) => {
  await sessionOeffnen(page);
  const inDieMitschrift = async () => {
    await leiste(page).getByRole("button", { name: de["mitschrift.hinein"] }).click();
    await leiste(page).getByRole("button", { name: de["mitschrift.weg.woertlich"] }).click();
  };
  const editor = page.locator(".mitschrift-text");
  const zurueck = page.getByRole("button", { name: de["mitschrift.zurueck"], exact: true });

  await anstreichen(page, EIGENE);
  await inDieMitschrift();
  await expect(editor.getByText(EIGENE)).toBeInViewport();

  await imViewerOeffnen(page, "skript.pdf");
  await imPdfAnstreichen(page, PDF_ZEILE);
  await inDieMitschrift();
  await expect(editor.getByText(`${PDF_ZEILE} [skript.pdf S. 1]`)).toBeInViewport();

  // In der Mitschrift steht dieselbe Leiste.
  await editor.getByText(EIGENE).click({ clickCount: 3 });
  await expect(leiste(page).getByRole("button", { name: de["mitschrift.hinein"] })).toBeVisible();
  await page.keyboard.press("Escape");

  // Von Hand geschrieben: Zurück nimmt zuerst das zurück, dann Einfügen um Einfügen.
  const gespeichert = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/mitschrift"));
  await editor.locator(".bn-inline-content").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" von Hand");
  mitschriftSchema.parse(await (await gespeichert).json());
  await zurueck.click();
  await expect(editor).not.toContainText("von Hand");
  await expect(editor).toContainText(PDF_ZEILE);
  await zurueck.click();
  await expect(editor).not.toContainText(PDF_ZEILE);
  await zurueck.click();
  await expect(editor).not.toContainText(EIGENE);
  await expect(zurueck).toBeDisabled();
});
