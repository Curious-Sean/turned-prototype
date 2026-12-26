import type { Page } from "@playwright/test";
import { sessionSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 37: Countdown pro Frage, siehe 04-oberflaeche.md, "Timer und Energie", und 03-lernablauf.md. Er startet, wenn
// die Lernzielfrage erscheint. Nach Ablauf kann die Person weiter antworten, ihre Antwort trägt "Zeit abgelaufen". Plan
// und Gespräch kommen abgefangen, die Uhr der Seite ist gestellt.

const FRAGE = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";

async function sessionMitFrage(page: Page, nachrichten: Gespraech["nachrichten"] = []) {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  // Die Uhr steht, sonst läuft der Countdown in echter Zeit weiter.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "ACE-Hemmer", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten,
      offen: { art: "lernzielfrage", text: FRAGE, eigenschaften: [] },
      dokumente: [],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("ACE-Hemmer");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("ACE-Hemmer");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText(FRAGE)).toBeVisible();
}

test("ohne Einstellung kein Countdown an der Frage", async ({ person: { page } }) => {
  await sessionMitFrage(page);

  await expect(page.getByRole("timer", { name: de["countdown.laeuft"] })).toHaveCount(0);
  await expect(page.getByRole("timer", { name: de["countdown.abgelaufen"] })).toHaveCount(0);
});

test("Countdown an: läuft ab dem Erscheinen der Frage, danach bleibt die Antwort möglich", async ({ person: { page } }) => {
  expect((await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { countdown: true, countdownSekunden: 30 } })).status()).toBe(200);
  await sessionMitFrage(page);

  const laeuft = page.getByRole("timer", { name: de["countdown.laeuft"] });
  await expect(laeuft).toHaveText(/00:30$/);
  await page.clock.runFor(10_000);
  await expect(laeuft).toHaveText(/00:20$/);
  await page.clock.runFor(20_000);
  await expect(page.getByRole("timer", { name: de["countdown.abgelaufen"] })).toHaveText(/00:00$/);
  await expect(page.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeEnabled();
});

test("eine Antwort nach Ablauf trägt den Vermerk „Zeit abgelaufen“", async ({ person: { page } }) => {
  await sessionMitFrage(page, [
    {
      id: "00000000-0000-4000-8000-000000000001",
      rolle: "person",
      text: "Die Nachlast sinkt.",
      sicherheit: 70,
      zeitpunkt: new Date().toISOString(),
      zeitAbgelaufen: true,
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      rolle: "person",
      text: "Das Herz pumpt mit weniger Kraft.",
      sicherheit: 70,
      zeitpunkt: new Date().toISOString(),
    },
  ]);

  await expect(page.locator(".schritt-du").filter({ hasText: "Die Nachlast sinkt." }).getByText(de["countdown.vermerk"])).toBeVisible();
  await expect(page.locator(".schritt-du").filter({ hasText: "Das Herz pumpt" }).getByText(de["countdown.vermerk"])).toHaveCount(0);
});
