import type { Page } from "@playwright/test";
import { antwortEinfuegen, de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 172: Nachfrage bei Stille (04-oberflaeche.md, "Heatmap"). Schreibt die Person 4 Minuten nichts, fragt Turny nach.
// Nach 3 Nachfragen ohne Reaktion pausiert die Session wie das Pausezeichen und führt aus ihr hinaus. Ist die Nachfrage aus, pausiert sie still
// nach 12 Minuten. Turny ist im Browser-Test nicht erreichbar, die Nachfrage liefert eine abgefangene Antwort. Die Uhr
// der Seite ist gestellt.

const ursprung = () => ({ origin: process.env.TURNED_BROWSER_URL ?? "" });

/** Fängt POST /nachfrage ab und zählt die Anfragen. Die Nachfrage steht danach wie vom Server gespeichert im Gespräch. */
async function nachfragenAbfangen(page: Page): Promise<{ anzahl: number }> {
  const zaehler = { anzahl: 0 };
  await page.route("**/api/sessions/*/nachfrage", async (route) => {
    zaehler.anzahl += 1;
    const text = `Bist du noch da? (${String(zaehler.anzahl)})`;
    await antwortEinfuegen(/\/api\/sessions\/([^/]+)\/nachfrage/.exec(route.request().url())?.[1] ?? "", text);
    const fertig = {
      art: "fertig",
      nachricht: { id: crypto.randomUUID(), rolle: "turny", text, zeitpunkt: new Date().toISOString() },
    };
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: `event: fertig\ndata: ${JSON.stringify(fertig)}\n\n` });
  });
  return zaehler;
}

/** Die offene Frage. Ohne sie gibt es keine Nachfrage, die Session pausiert still. */
const OFFEN = { art: "einschaetzung", text: "Schreibe alles auf, was du über „Nachlast“ weisst und wo du dich unsicher fühlst." } as const;

/** Ticket 479, entschieden am 24.12.2026 vom Gründer: Die Stille-Pause führt aus der Session, ohne Thema zur Übersicht. */
const pausiert = (page: Page) => page.getByRole("heading", { name: /^Hallo/ });

test("nach 4 Minuten Stille fragt Turny nach, 4 Minuten nach der dritten Nachfrage pausiert die Session", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  const nachfragen = await nachfragenAbfangen(page);
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();

  await page.clock.runFor("03:50");
  expect(nachfragen.anzahl).toBe(0);
  for (const n of [1, 2, 3]) {
    await page.clock.runFor(n === 1 ? "00:10" : "04:00");
    await expect(page.getByText(`Bist du noch da? (${String(n)})`)).toBeVisible();
  }
  await expect(pausiert(page)).toBeHidden();

  await page.clock.runFor("04:00");
  await expect(pausiert(page)).toBeVisible();
  expect(nachfragen.anzahl).toBe(3);
});

test("\"Ja, ich bin noch dran\" beginnt die Zählung der Nachfragen neu und verschwindet (Ticket 710)", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  const nachfragen = await nachfragenAbfangen(page);
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();
  const knopf = page.getByRole("button", { name: de["schritt.noch_dran"] });
  await expect(knopf).toHaveCount(0);

  for (const n of [1, 2, 3, 4]) {
    await page.clock.runFor("04:00");
    await expect(page.getByText(`Bist du noch da? (${String(n)})`)).toBeVisible();
    if (process.env.TURNED_BILDER && n === 1) await page.screenshot({ path: `${process.env.TURNED_BILDER}/710-noch-dran.png` });
    await knopf.click();
    await expect(knopf).toHaveCount(0);
  }
  await expect(pausiert(page)).toBeHidden();
  expect(nachfragen.anzahl).toBe(4);
});

test("Knopf und Escape brechen auch die Nachfrage ab, ohne Fehlermeldung (Ticket 740)", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  // Turny schweigt: Die Anfrage bleibt offen, bis die Seite sie abbricht.
  await page.route("**/api/sessions/*/nachfrage", () => new Promise(() => undefined));
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();
  const abbrechen = page.getByRole("button", { name: de["schritt.abbrechen"] });

  for (const abbruch of [() => abbrechen.click(), () => page.keyboard.press("Escape")]) {
    await page.clock.runFor("04:00");
    await expect(abbrechen).toBeVisible();
    await abbruch();
    await expect(abbrechen).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
});

test("Schläft der Computer, ist die Session nach dem Aufwachen pausiert, ohne Nachfrage (Ticket 703)", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  const nachfragen = await nachfragenAbfangen(page);
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();

  // `fastForward` springt wie das Aufklappen eines Laptops, `runFor` lässt jeden Takt laufen.
  await page.clock.fastForward("01:00:00");
  await expect(pausiert(page)).toBeVisible();
  expect(nachfragen.anzahl).toBe(0);
});

test("Tippen im Antwortfeld setzt die Uhr der Stille zurück", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  const nachfragen = await nachfragenAbfangen(page);
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();

  await page.clock.runFor("03:00");
  await page.getByRole("textbox", { name: de["schritt.eingabe"] }).pressSequentially("Die Nach");
  await page.clock.runFor("03:00");
  expect(nachfragen.anzahl).toBe(0);
  await page.clock.runFor("01:00");
  await expect(page.getByText("Bist du noch da? (1)")).toBeVisible();
});

test("Tippen in der Nebenfrage zählt nicht als Stille, und der Text bleibt beim Schliessen und Andocken (Ticket 668)", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  const nachfragen = await nachfragenAbfangen(page);
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();
  const oeffnen = async () => {
    await page.getByRole("tabpanel").getByRole("button", { name: de["turny_fragen.knopf"] }).click();
    await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  };
  const karte = page.getByRole("region", { name: de["nebenfrage.titel"] });
  const feld = page.getByRole("textbox", { name: de["nebenfrage.eingabe"] });

  await oeffnen();
  await page.clock.runFor("03:00");
  await feld.pressSequentially("Was ist die Nach");
  await page.clock.runFor("03:00");
  expect(nachfragen.anzahl).toBe(0);

  await karte.getByRole("button", { name: de["karte.schliessen"] }).click();
  await expect(feld).toHaveCount(0);
  await oeffnen();
  await expect(feld).toHaveValue("Was ist die Nach");
  await karte.getByRole("button", { name: de["karte.anheften"] }).click();
  await expect(karte).toHaveCount(0);
  await expect(feld).toHaveValue("Was ist die Nach");
});

test("ist die Nachfrage aus, pausiert die Session ohne Nachfrage nach 12 Minuten", async ({ person: { page } }) => {
  expect((await page.request.patch("/api/ich", { headers: ursprung(), data: { nachfrageBeiStille: false } })).ok()).toBe(true);
  await page.clock.install();
  await page.reload();
  const nachfragen = await nachfragenAbfangen(page);
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();

  await page.clock.runFor("11:50");
  expect(nachfragen.anzahl).toBe(0);
  await expect(pausiert(page)).toBeHidden();
  await page.clock.runFor("00:10");
  await expect(pausiert(page)).toBeVisible();
  expect(nachfragen.anzahl).toBe(0);
});

// Ticket 479, entschieden am 24.12.2026 vom Gründer: Die Stille-Pause verlässt die Session und kostet Turny die Socke,
// ersetzt Ticket 227.
test("die Stille-Pause kostet Turny seine angefangene Socke", async ({ person: { page } }) => {
  expect((await page.request.patch("/api/ich", { headers: ursprung(), data: { nachfrageBeiStille: false } })).ok()).toBe(true);
  await page.clock.install();
  await page.reload();
  await sessionMitAntwort(page, "ACE-Hemmer senken die Nachlast.", OFFEN);
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();

  await page.clock.runFor("12:00");
  await expect(pausiert(page)).toBeVisible();
  // Ticket 338: Beim Abbruch geht Turnys Fenster von selbst auf, er sagt es in seiner Sprechblase.
  await expect(page.getByText(de["pomodoro.blase.weg"])).toBeVisible();
});
