import type { Locator, Page } from "@playwright/test";
import { pdfBauen } from "../test/pdf";
import { notizSchema, sessionSchema, themaSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, hochladenBisBereit, imViewerOeffnen, test, zurSessionHolen } from "./fixtures";

// Ticket 219: Jeder Eintrag im Viewer der Session lässt sich im Vollbild ansehen und bearbeiten. Zurück aus dem
// Vollbild stehen Gespräch, Eingabe und der Eintrag wie vorher. Gespräch und Plan kommen abgefangen.

const TURNY = "ACE-Hemmer senken die Nachlast.";
const PDF_ZEILE = "Die Nachlast ist der Druck";
const ENTWURF = "Das Herz pumpt gegen weniger Widerstand";
const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Öffnet eine Session mit einem PDF, einer eigenen Notiz und einer offenen Lernfrage. */
async function sessionOeffnen(page: Page) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herzinsuffizienz" } })).json());
  await page.request.post(`/api/themen/${thema.id}/lernziele`, {
    headers: ursprung,
    data: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  const id = await hochladenBisBereit(page, `/api/themen/${thema.id}/dokumente`, { name: "skript.pdf", buffer: pdfBauen([{ zeilen: ["Kreislauf", `${PDF_ZEILE}.`] }]) });
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel: "Vorlast" } });
  await page.reload();

  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json());
    const plan: PlanSchritt[] = [{ nr: 1, name: "Nachlast", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const gespraech: Gespraech = {
    nachrichten: [{ id: "00000000-0000-4000-8000-000000000001", rolle: "turny", text: TURNY, sicherheit: null, zeitpunkt: new Date().toISOString() }],
    offen: { art: "lernzielfrage", text: "Was ändert sich für das Herz?", eigenschaften: [] },
    dokumente: [{ kurz: "D1", id, dateiname: "skript.pdf", art: "pdf" }],
    bewertungen: [],
    grobfragen: [],
    hinweise: [],
    nebenfragen: [],
  };
  await page.route("**/api/sessions/*/gespraech", (route) => route.fulfill({ json: gespraech }));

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
}

/** Der Viewer reicht im Vollbild von Rand zu Rand des Fensters, sonst steht er rechts neben dem Gespräch. */
async function breite(page: Page, viewer: Locator): Promise<"vollbild" | "rechts"> {
  const f = await viewer.boundingBox();
  const fenster = page.viewportSize();
  if (!f || !fenster) throw new Error("Viewer ohne Fläche");
  return f.x <= 1 && f.width >= fenster.width - 1 ? "vollbild" : "rechts";
}

test("eine Notiz im Vollbild bearbeiten; Escape führt zurück, Entwurf der Antwort und Notiz stehen wie vorher", async ({ person: { page } }) => {
  await sessionOeffnen(page);
  const antwort = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  await antwort.fill(ENTWURF);

  // Ticket 244: Der Viewer zeigt nur, was in der Session liegt. Die ältere Notiz kommt erst hinein.
  await zurSessionHolen(page, "Vorlast");
  const viewer = await imViewerOeffnen(page, "Vorlast");
  expect(await breite(page, viewer)).toBe("rechts");
  await viewer.getByRole("button", { name: de["viewer.vollbild"] }).click();
  expect(await breite(page, viewer)).toBe("vollbild");
  // Die obere Leiste mit dem Pomodoro bleibt sichtbar und bedienbar.
  await expect(page.getByRole("banner")).toBeInViewport();

  const titel = viewer.getByRole("textbox", { name: de["notiz.titel"] });
  await titel.fill("Vorlast und Nachlast");
  await titel.blur();
  await page.keyboard.press("Escape");

  expect(await breite(page, viewer)).toBe("rechts");
  await expect(viewer.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Vorlast und Nachlast");
  await expect(page.getByText(TURNY)).toBeInViewport();
  await page.getByRole("tab", { name: de["schritt.reiter.antwort"] }).click();
  await expect(page.getByRole("textbox", { name: de["schritt.eingabe"] })).toHaveValue(ENTWURF);
});

test("im Vollbild lässt sich im PDF markieren; der Knopf führt zurück zum selben Dokument", async ({ person: { page } }) => {
  await sessionOeffnen(page);
  const viewer = await imViewerOeffnen(page, "skript.pdf");
  await viewer.getByRole("button", { name: de["viewer.vollbild"] }).click();
  expect(await breite(page, viewer)).toBe("vollbild");

  const zeile = page.locator(".textLayer span", { hasText: PDF_ZEILE });
  await zeile.scrollIntoViewIfNeeded();
  const z = await zeile.boundingBox();
  if (!z) throw new Error("Zeile ohne Fläche");
  await page.mouse.move(z.x + 1, z.y + z.height / 2);
  await page.mouse.down();
  await page.mouse.move(z.x + z.width - 1, z.y + z.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.locator(".anstreichleiste").getByRole("button", { name: de["markierung.farbe.gruen"] }).click();
  await expect(viewer.locator(".markierung").first()).toBeVisible();

  // Escape schliesst zuerst nur, was über dem Vollbild offen ist; der Knopf verlässt es.
  await viewer.getByRole("button", { name: de["viewer.vollbild_verlassen"] }).click();
  expect(await breite(page, viewer)).toBe("rechts");
  await expect(viewer.getByRole("heading", { name: "skript.pdf", exact: true })).toBeVisible();
  await expect(viewer.locator(".markierung").first()).toBeVisible();
});
