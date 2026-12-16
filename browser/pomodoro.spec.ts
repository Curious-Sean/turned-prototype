import type { Page } from "@playwright/test";
import { ichSchema, profilSchema, sessionSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 37: Pomodoro und Lernzeit-Batterie in der oberen Leiste, siehe 04-oberflaeche.md, "Timer und Energie".
// Die Uhr der Seite ist gestellt, so laufen Minuten in Millisekunden. Turny ist nicht erreichbar: Plan und Gespräch
// liefern abgefangene Antworten, die Session speichert der echte Server.

/** Stellt die Uhr der Seite, lädt neu und hält sie an. Danach laufen Timer nur mit `page.clock.runFor`. */
async function uhrStellen(page: Page) {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);
}

/** Startet über "Neue Session" eine Session ohne Thema. Plan und Gespräch kommen abgefangen. */
async function sessionStarten(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Das EKG", status: "laeuft", voraussetzungen: [], lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [],
      offen: { art: "einschaetzung", text: "Wie gut kannst du „Das EKG“ schon?" },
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
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText("Wie gut kannst du „Das EKG“ schon?")).toBeVisible();
}

const timer = (page: Page) => page.getByRole("timer", { name: de["pomodoro.timer"] });
const minutenFeld = (page: Page) => page.getByRole("textbox", { name: de["pomodoro.minuten"] });
const fenster = (page: Page) => page.getByRole("dialog", { name: de["pomodoro.titel"] });

async function fensterOeffnen(page: Page) {
  await page.getByRole("button", { name: de["pomodoro.oeffnen"] }).click();
  await expect(fenster(page)).toBeVisible();
  return fenster(page);
}

test("startet mit dem Lernen in einer Session und stoppt beim Verlassen", async ({ person: { page } }) => {
  await uhrStellen(page);
  await expect(minutenFeld(page)).toHaveValue("25:00");
  await page.clock.runFor(60_000);
  await expect(minutenFeld(page)).toHaveValue("25:00");

  await sessionStarten(page);
  await expect(page.getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();
  await expect(minutenFeld(page)).toHaveCount(0);
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("24:00");

  await page.getByTitle(de["kopf.uebersicht"]).click();
  await expect(page.getByRole("button", { name: de["pomodoro.starten"] })).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(minutenFeld(page)).toHaveValue("24:00");
});

test("Minuten direkt im Timer eintippbar, solange er nicht läuft", async ({ person: { page } }) => {
  await uhrStellen(page);

  await minutenFeld(page).fill("40");
  await minutenFeld(page).press("Enter");
  await expect(minutenFeld(page)).toHaveValue("40:00");

  await page.getByRole("button", { name: de["pomodoro.starten"] }).click();
  await expect(minutenFeld(page)).toHaveCount(0);
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("39:00");
});

test("Pausenlänge: gespeichert, nach dem Lernblock läuft die Pause so lange", async ({ person: { page } }) => {
  await uhrStellen(page);
  const f = await fensterOeffnen(page);
  await expect(f.getByText("5 Min", { exact: true })).toBeVisible();
  await f.getByRole("button", { name: de["pomodoro.pause_mehr"] }).click();
  await expect(f.getByText("6 Min", { exact: true })).toBeVisible();
  await expect.poll(async () => ichSchema.parse(await (await page.request.get("/api/ich")).json()).pomodoroPause).toBe(6);

  await page.reload();
  await expect((await fensterOeffnen(page)).getByText("6 Min", { exact: true })).toBeVisible();

  await minutenFeld(page).fill("1");
  await minutenFeld(page).press("Enter");
  await page.getByRole("button", { name: de["pomodoro.starten"] }).first().click();
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("06:00");
  await expect(page.getByRole("banner").getByText(de["pomodoro.pause"], { exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Zeit für 6 Min Pause" })).toBeVisible();
});

test("Lernzeit-Batterie: die Person tippt an, wie sie sich fühlt, sie sinkt beim Lernen und lädt in der Pause", async ({
  person: { page },
}) => {
  await uhrStellen(page);
  await minutenFeld(page).fill("1");
  await minutenFeld(page).press("Enter");
  const f = await fensterOeffnen(page);
  const energie = f.getByRole("group", { name: de["pomodoro.energie"] });
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.voll"]);

  await energie.getByRole("button", { name: "60 %" }).click();
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.gut"]);

  await f.getByRole("button", { name: de["pomodoro.starten"] }).click();
  await page.clock.runFor(60_000);
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.mittel"]);
  await page.clock.runFor(60_000);
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.gut"]);
});

test("bei tiefem Stand rät Turny zur nächsten Pause", async ({ person: { page } }) => {
  await uhrStellen(page);
  const f = await fensterOeffnen(page);
  await expect(f.getByText(de["pomodoro.tief"])).toHaveCount(0);

  await f.getByRole("group", { name: de["pomodoro.energie"] }).getByRole("button", { name: "20 %" }).click();
  await f.getByRole("button", { name: de["pomodoro.starten"] }).click();
  await page.clock.runFor(2_000);

  await expect(f.getByText(de["pomodoro.tief"])).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.tief"] })).toBeVisible();
});

/** Die Uhrzeit der Seite in `minuten` Minuten, als "hh:mm" wie im Fenster. */
async function uhrzeitIn(page: Page, minuten: number): Promise<string> {
  return page.evaluate((m) => {
    const d = new Date(Date.now() + m * 60_000);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }, minuten);
}

// Ticket 228: Abschnitt "Lernzeit" wie im Mockup, die Lernzeit ist in Lernblöcke und Pausen geteilt.
test("Lernzeit: Gesamtzeit mit 15 Minuten weniger und mehr, nächste Pause und Ende mit Uhrzeit", async ({ person: { page } }) => {
  await uhrStellen(page);
  const f = await fensterOeffnen(page);
  const lernzeit = f.getByRole("group", { name: de["pomodoro.lernzeit"] });
  await expect(lernzeit.getByText("1 h 30", { exact: true })).toBeVisible();
  await expect(lernzeit.getByTitle(de["pomodoro.naechste_pause"])).toHaveText(await uhrzeitIn(page, 25));
  await expect(lernzeit.getByTitle(de["pomodoro.ende"])).toHaveText(await uhrzeitIn(page, 90));

  await lernzeit.getByRole("button", { name: de["pomodoro.lernzeit_mehr"] }).click();
  await expect(lernzeit.getByText("1 h 45", { exact: true })).toBeVisible();
  await expect(lernzeit.getByTitle(de["pomodoro.ende"])).toHaveText(await uhrzeitIn(page, 105));
  await lernzeit.getByRole("button", { name: de["pomodoro.lernzeit_weniger"] }).click();
  await lernzeit.getByRole("button", { name: de["pomodoro.lernzeit_weniger"] }).click();
  await lernzeit.getByRole("button", { name: de["pomodoro.lernzeit_weniger"] }).click();
  await expect(lernzeit.getByText("1 h", { exact: true })).toBeVisible();
});

test("Lernzeit: am Ende hält der Timer an, Turny meldet es, Neu starten beginnt von vorn", async ({ person: { page } }) => {
  await uhrStellen(page);
  await minutenFeld(page).fill("10");
  await minutenFeld(page).press("Enter");
  const f = await fensterOeffnen(page);
  const lernzeit = f.getByRole("group", { name: de["pomodoro.lernzeit"] });
  for (let i = 0; i < 5; i++) await lernzeit.getByRole("button", { name: de["pomodoro.lernzeit_weniger"] }).click();
  await expect(lernzeit.getByText("15 Min", { exact: true })).toBeVisible();

  await f.getByRole("button", { name: de["pomodoro.starten"] }).click();
  await page.clock.runFor(15 * 60_000);
  await expect(f.getByText(de["pomodoro.lernzeit_um"])).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.lernzeit_um_meldung"] })).toBeVisible();
  await expect(minutenFeld(page)).toHaveValue("00:00");

  await f.getByRole("button", { name: de["pomodoro.neu_starten"] }).click();
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("09:00");
});

// Ticket 227: Turny strickt, solange der Pomodoro in einer Session läuft. Ein Abbruch vor Ablauf kostet ihn das Stück,
// ausser die Batterie ist tief (04-oberflaeche.md, "Timer und Energie").
const strickstueck = (page: Page) => fenster(page).getByRole("progressbar", { name: de["pomodoro.strickstueck"] });

async function lernblockSetzen(page: Page, minuten: string) {
  await minutenFeld(page).fill(minuten);
  await minutenFeld(page).press("Enter");
}

async function strickstuecke(page: Page): Promise<number> {
  return profilSchema.parse(await (await page.request.get("/api/profil")).json()).strickstuecke;
}

test("Turny strickt, das Stück folgt der Zeit und ist mit dem Ablauf fertig, das Profil zählt es", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "2");
  await sessionStarten(page);
  await page.clock.runFor(60_000);
  await fensterOeffnen(page);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(strickstueck(page)).toHaveAttribute("aria-valuetext", "zu 50 % gestrickt");
  await expect(fenster(page).locator(".pomodoro-blase")).toHaveText(de["pomodoro.strickt"]);
  await expect(fenster(page).locator(".pomodoro-strick, [role=progressbar]:not(svg)")).toHaveCount(0);

  await page.clock.runFor(60_000);
  await expect(fenster(page).locator(".pomodoro-blase")).toContainText(de["pomodoro.blase.fertig"]);
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.stueck_fertig"] })).toBeVisible();
  await expect.poll(() => strickstuecke(page)).toBe(1);

  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"] }).click();
  await page.getByTitle(de["kopf.uebersicht"]).click();
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(page.getByText(de["profil.strickstuecke"].replace("{n}", "1"))).toBeVisible();
});

test("Unterbrechen vor Ablauf: Turny ist traurig, das angefangene Stück ist weg", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "2");
  await sessionStarten(page);
  await page.clock.runFor(60_000);

  await page.getByRole("button", { name: de["abschluss.unterbrechen"] }).click();
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.stueck_weg"] })).toBeVisible();
  const f = await fensterOeffnen(page);
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.blase.weg"]);
  await expect(strickstueck(page)).toHaveCount(0);
  expect(await strickstuecke(page)).toBe(0);
});

test("bei tiefer Batterie nimmt Unterbrechen Turny die Arbeit nicht", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "2");
  await (await fensterOeffnen(page)).getByRole("group", { name: de["pomodoro.energie"] }).getByRole("button", { name: "20 %" }).click();
  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"] }).click();
  await sessionStarten(page);
  await page.clock.runFor(60_000);

  await page.getByRole("button", { name: de["abschluss.unterbrechen"] }).click();
  await expect(page.getByRole("button", { name: de["abschluss.fortsetzen"] })).toBeVisible();
  await fensterOeffnen(page);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(page.getByText(de["pomodoro.stueck_weg"])).toHaveCount(0);
});

test("ist das Stricken in den Einstellungen aus, strickt Turny nicht", async ({ person: { page } }) => {
  expect((await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { stricken: false } })).ok()).toBe(true);
  await uhrStellen(page);
  await sessionStarten(page);
  await page.clock.runFor(60_000);
  await fensterOeffnen(page);
  await expect(fenster(page).getByText(de["pomodoro.nachricht.lernen"])).toBeVisible();
  await expect(strickstueck(page)).toHaveCount(0);
});

// Ticket 231: Anhalten mit dem Pausezeichen vor Ablauf des Lernblocks ist ein Abbruch, im Kopf wie im Fenster.
test("Pausezeichen im Kopf vor Ablauf: Turny ist traurig, das angefangene Stück ist weg", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "2");
  await sessionStarten(page);
  await page.clock.runFor(60_000);

  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.stueck_weg"] })).toBeVisible();
  const f = await fensterOeffnen(page);
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.blase.weg"]);
  await expect(strickstueck(page)).toHaveCount(0);
});

test("Pausezeichen im Fenster vor Ablauf: Turny ist traurig, das angefangene Stück ist weg", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "2");
  await sessionStarten(page);
  await page.clock.runFor(60_000);
  const f = await fensterOeffnen(page);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");

  await f.getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.blase.weg"]);
  await expect(strickstueck(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.stueck_weg"] })).toBeVisible();
});

test("bei tiefer Batterie nimmt das Pausezeichen Turny die Arbeit nicht", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "2");
  await (await fensterOeffnen(page)).getByRole("group", { name: de["pomodoro.energie"] }).getByRole("button", { name: "20 %" }).click();
  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"] }).click();
  await sessionStarten(page);
  await page.clock.runFor(60_000);

  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await fensterOeffnen(page);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(page.getByText(de["pomodoro.stueck_weg"])).toHaveCount(0);
});

test("nach dem Pausezeichen beginnt Turny beim Weiterlernen ein neues Stück", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "3");
  await sessionStarten(page);
  await page.clock.runFor(60_000);
  const f = await fensterOeffnen(page);
  await f.getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(strickstueck(page)).toHaveCount(0);

  await f.getByRole("button", { name: de["pomodoro.weiter"] }).click();
  await page.clock.runFor(60_000);
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.strickt"]);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");

  await page.clock.runFor(60_000);
  await expect(f.locator(".pomodoro-blase")).toContainText(de["pomodoro.blase.fertig"]);
  await expect.poll(() => strickstuecke(page)).toBe(1);
});
