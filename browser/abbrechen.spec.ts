import type { Page } from "@playwright/test";
import { lernzielListeSchema, sessionSchema, themaSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 379: Solange Turny antwortet, steht statt des Pfeils ein Viereck zum Abbrechen, und Escape bricht ebenso ab.
// Turny antwortet hier nie, der Test bricht ab. Plan und Gespräch kommen abgefangen.

const ursprung = () => ({ origin: process.env.TURNED_BROWSER_URL ?? "" });
const FRAGE = "Gib in eigenen Worten wieder, was die Nachlast ist.";
const ANTWORT = "Die Nachlast ist der Widerstand, gegen den das Herz auswirft.";

async function sessionMitSchweigendemTurny(page: Page) {
  const thema = themaSchema.parse(
    await (await page.request.post("/api/themen", { headers: ursprung(), data: { name: "Herzinsuffizienz" } })).json(),
  );
  lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung(),
        data: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  await page.reload();
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Der Kreislauf", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const gespraech: Gespraech = {
    nachrichten: [{ id: "00000000-0000-4000-8000-000000000001", rolle: "turny", text: `<frage>${FRAGE}</frage>`, sicherheit: null, zeitpunkt: new Date().toISOString() }],
    offen: { art: "erklaerung", text: FRAGE },
    dokumente: [],
    bewertungen: [],
    grobfragen: [],
    hinweise: [],
  };
  await page.route("**/api/sessions/*/gespraech", (route) => route.fulfill({ json: gespraech }));
  // Turny schweigt: Die Anfrage bleibt offen, bis die Seite sie abbricht.
  const abgebrochen: string[] = [];
  page.on("requestfailed", (anfrage) => {
    if (anfrage.url().endsWith("/turny")) abgebrochen.push(anfrage.url());
  });
  await page.route("**/api/sessions/*/turny", () => new Promise(() => undefined));
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const zug = page.getByRole("tabpanel");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill(ANTWORT);
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  return { zug, abgebrochen };
}

test("das Viereck bricht Turnys Antwort ab, die Person schreibt gleich weiter", async ({ person: { page } }) => {
  const { zug, abgebrochen } = await sessionMitSchweigendemTurny(page);
  await expect(zug.getByRole("button", { name: de["schritt.senden"] })).toHaveCount(0);

  await zug.getByRole("button", { name: de["schritt.abbrechen"] }).click();

  await expect(zug.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
  await expect(zug.getByRole("button", { name: de["schritt.abbrechen"] })).toHaveCount(0);
  expect(abgebrochen).toHaveLength(1);
});

test("Escape bricht Turnys Antwort ebenso ab", async ({ person: { page } }) => {
  const { zug } = await sessionMitSchweigendemTurny(page);
  await expect(zug.getByRole("button", { name: de["schritt.abbrechen"] })).toBeVisible();

  await page.keyboard.press("Escape");

  await expect(zug.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
});

test("ein offenes Menü oder Fenster nimmt Escape zuerst, Turnys Antwort läuft weiter (Ticket 454)", async ({ person: { page } }) => {
  const { zug, abgebrochen } = await sessionMitSchweigendemTurny(page);
  const abbrechen = zug.getByRole("button", { name: de["schritt.abbrechen"] });
  await expect(abbrechen).toBeVisible();

  await page.getByRole("button", { name: de["anpassen.knopf"] }).click();
  const dialog = page.getByRole("dialog", { name: de["anpassen.titel"] });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: de["anpassen.schliessen"] }).click();
  await expect(abbrechen).toBeVisible();

  await page.getByRole("button", { name: de["session.umbenennen"] }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: de["session.name"] })).toHaveCount(0);
  await expect(abbrechen).toBeVisible();
  expect(abgebrochen).toHaveLength(0);

  await page.keyboard.press("Escape");
  await expect(abbrechen).toHaveCount(0);
});
