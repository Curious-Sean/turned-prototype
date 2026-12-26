import type { Page } from "@playwright/test";
import { aktivitaetSchema } from "../src/shared/schemas";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 172: Eine Minute zählt als Lernzeit, solange eine Session oder das Wiederholen offen und nicht pausiert ist
// (04-oberflaeche.md, "Heatmap"). Das ersetzt die Regel "getippt, geklickt oder gescrollt" aus Ticket 37. Die Uhr der
// Seite ist gestellt.

/** Zählt die Meldungen der Oberfläche an POST /api/aktivitaet. */
function meldungenZaehlen(page: Page): { anzahl: number } {
  const zaehler = { anzahl: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/aktivitaet") zaehler.anzahl += 1;
  });
  return zaehler;
}

async function minuten(page: Page) {
  return aktivitaetSchema.parse(await (await page.request.get("/api/aktivitaet")).json()).minuten;
}

test("in einer offenen Session zählt jede Minute ohne Eingabe, auch im Hintergrund, ausserhalb und unterbrochen keine", async ({
  person: { page },
}) => {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  const zaehler = meldungenZaehlen(page);

  // Auf "Heute" zählt auch Tippen nicht.
  await page.getByRole("searchbox", { name: de["lernsuche.feld"] }).pressSequentially("abc");
  await page.clock.fastForward("01:00");
  expect(zaehler.anzahl).toBe(0);

  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.");
  await expect.poll(() => zaehler.anzahl).toBe(1);
  await page.clock.fastForward("01:00");
  await expect.poll(() => zaehler.anzahl).toBe(2);

  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  });
  await page.clock.fastForward("01:00");
  await expect.poll(() => zaehler.anzahl).toBe(3);
  // Die Minute setzt der Server nach seiner echten Uhr, darum können es auch zwei sein.
  await expect.poll(async () => (await minuten(page)).length).toBeGreaterThanOrEqual(1);

  // Ticket 252: Das Pausezeichen im Pomodoro unterbricht die Session und führt zur Übersicht.
  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("button", { name: de["start.fortsetzen"] })).toBeVisible();
  await page.clock.fastForward("02:00");
  expect(zaehler.anzahl).toBe(3);
});
