import type { Locator, Page } from "@playwright/test";
import { ichSchema, profilSchema, sessionSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { en } from "../src/shared/woerterbuch/en";
import { de, expect, kartenEinfuegen, leisteOeffnen, listeVergroessern, menuePunkt, test, themaVorbereiten } from "./fixtures";

// Ticket 37: Pomodoro und Lernzeit-Batterie in der oberen Leiste, siehe 04-oberflaeche.md, "Timer und Energie".
// Die Uhr der Seite ist gestellt, so laufen Minuten in Millisekunden. Turny ist nicht erreichbar: Plan und Gespräch
// liefern abgefangene Antworten, die Session speichert der echte Server.

/** Stellt die Uhr der Seite, lädt neu und hält sie an. Danach laufen Timer nur mit `page.clock.runFor`. */
async function uhrStellen(page: Page) {
  // Ticket 736: Lernblöcke dauern mindestens 5 Minuten, nach 4 Minuten Stille fragte Turny sonst dazwischen nach.
  const aus = await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { nachfrageBeiStille: false } });
  expect(aus.ok()).toBe(true);
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);
}

/** Startet über "Neue Session" eine Session ohne Thema. Plan und Gespräch kommen abgefangen. */
async function sessionStarten(page: Page, thema?: string) {
  const gespeichert = new Set<string>();
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Das EKG", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    gespeichert.add(gelesen.id);
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  // Wie der Server: Ist der Plan erstellt, liefert das Laden der Session ihn mit. Sonst öffnet eine pausierte Session
  // nicht von selbst weiter (Ticket 338), weil die App erst einen Plan erstellt.
  await page.route("**/api/sessions/*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const antwort = await route.fetch();
    if (!antwort.ok()) return route.fulfill({ response: antwort });
    const gelesen = sessionSchema.parse(await antwort.json());
    const plan: PlanSchritt[] = [{ nr: 1, name: "Das EKG", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ json: gespeichert.has(gelesen.id) ? { ...gelesen, plan } : gelesen });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [],
      offen: { art: "einschaetzung", text: "Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst." },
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
  if (thema) await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: thema });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
}

/** Ticket 252: Screenshots für den Nutzer, nur wenn `TURNED_BILDER` gesetzt ist. Sonst landen sie in der Testablage. */
const BILDER = process.env.TURNED_BILDER ?? "browser/ergebnisse/bilder-252";
const weitermachen = (page: Page) => page.getByRole("region", { name: de["start.weitermachen"] });
const timer = (page: Page) => page.getByRole("timer", { name: de["pomodoro.timer"] });
const minutenFeld = (page: Page) => page.getByRole("textbox", { name: de["pomodoro.minuten"] });
const fenster = (page: Page) => page.getByRole("dialog", { name: de["pomodoro.titel"] });

/**
 * Ticket 266: "Anhalten" ragte rechts aus dem Fenster. Misst die Knopfzeile mit jeder Aufschrift des Startknopfs, deutsch
 * und englisch, und stellt die Texte danach zurück.
 */
async function knoepfeImFenster(f: Locator) {
  const aufschriften = [de, en].flatMap((w) =>
    (["starten", "anhalten", "weiter", "neu_starten"] as const).map((k) => ({
      zeichen: k === "anhalten" ? "❚❚" : "▶",
      start: w[`pomodoro.${k}`],
      abschliessen: w["abschluss.abschliessen"],
    })),
  );
  const ueberstand = await f.evaluate((el, texte) => {
    const zeile = el.querySelector(".pomodoro-knoepfe");
    const start = zeile?.querySelector(".pomodoro-start")?.lastChild;
    const zeichen = zeile?.querySelector(".pomodoro-start > span");
    const ende = zeile?.querySelector(".pomodoro-abschliessen")?.lastChild;
    if (!zeile || !start || !zeichen || !ende) throw new Error("Knopfzeile fehlt");
    const teile = [zeichen, start, ende];
    const vorher = teile.map((x) => x.textContent);
    const werte = texte.map((x) => {
      zeichen.textContent = x.zeichen;
      start.textContent = x.start;
      ende.textContent = x.abschliessen;
      const rechts = Math.max(...[...zeile.children].map((k) => k.getBoundingClientRect().right));
      return { text: x.start, px: Math.round(rechts - zeile.getBoundingClientRect().right) };
    });
    teile.forEach((x, i) => {
      x.textContent = vorher[i] ?? null;
    });
    return werte.filter((x) => x.px > 0);
  }, aufschriften);
  expect(ueberstand).toEqual([]);
}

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

test("die Pause läuft nach dem Verlassen der Session weiter und klappt das Fenster auf, Tippen geht weiter (Ticket 547)", async ({
  person: { page },
}) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "5");
  await sessionStarten(page);
  const eingabe = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  await eingabe.fill("Der Sinusknoten");
  await page.clock.runFor(300_000);
  await expect(fenster(page)).toBeVisible();
  await expect(eingabe).toBeFocused();

  await page.getByTitle(de["kopf.uebersicht"]).click();
  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"] }).click();
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("04:00");
  await page.clock.runFor(240_000);
  await expect(fenster(page)).toBeVisible();
  await expect(minutenFeld(page)).toHaveValue("05:00");

  // Zurücksetzen stellt den Standard her.
  await fenster(page).getByRole("button", { name: de["pomodoro.pause_mehr"] }).click();
  await expect(fenster(page).getByText("6 Min", { exact: true })).toBeVisible();
  await fenster(page).getByRole("button", { name: de["pomodoro.zuruecksetzen"] }).click();
  await expect(fenster(page).getByText("5 Min", { exact: true })).toBeVisible();
  await expect(minutenFeld(page)).toHaveValue("25:00");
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

  await minutenFeld(page).fill("5");
  await minutenFeld(page).press("Enter");
  await page.getByRole("button", { name: de["pomodoro.starten"] }).first().click();
  await page.clock.runFor(300_000);
  await expect(timer(page)).toHaveText("06:00");
  await expect(page.getByRole("banner").getByText(de["pomodoro.pause"], { exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Zeit für 6 Min Pause" })).toBeVisible();
});

// Ticket 239: das Auge im Fenster wie im Mockup. Ausgeblendet bleibt oben nur Turnys Kopf.
test("Auge im Fenster: blendet die Zeit oben aus und ein, die Wahl bleibt nach dem Neuladen", async ({ person: { page } }) => {
  const kopf = page.getByRole("banner");
  await (await fensterOeffnen(page)).getByRole("button", { name: de["pomodoro.zeit_ausblenden"] }).click();
  await expect(minutenFeld(page)).toHaveCount(0);
  await expect(kopf.getByRole("button", { name: de["pomodoro.starten"] })).toHaveCount(0);

  await page.reload();
  await (await fensterOeffnen(page)).getByRole("button", { name: de["pomodoro.zeit_anzeigen"] }).waitFor();
  await expect(minutenFeld(page)).toHaveCount(0);

  await fenster(page).getByRole("button", { name: de["pomodoro.zeit_anzeigen"] }).click();
  await expect(minutenFeld(page)).toHaveValue("25:00");
  await page.reload();
  await expect(minutenFeld(page)).toHaveValue("25:00");
});

test("Lernzeit-Batterie: die Person tippt an, wie sie sich fühlt, sie sinkt beim Lernen und lädt in der Pause", async ({
  person: { page },
}) => {
  await uhrStellen(page);
  await minutenFeld(page).fill("5");
  await minutenFeld(page).press("Enter");
  const f = await fensterOeffnen(page);
  const energie = f.getByRole("group", { name: de["pomodoro.energie"] });
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.voll"]);

  await energie.getByRole("button", { name: "60 %" }).click();
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.gut"]);

  await f.getByRole("button", { name: de["pomodoro.starten"] }).click();
  await page.clock.runFor(300_000);
  await expect(energie).toHaveAccessibleDescription(de["pomodoro.energie.mittel"]);
  await page.clock.runFor(300_000);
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
  await expect(lernzeit.getByTitle(de["pomodoro.ende"])).toHaveText(await uhrzeitIn(page, 85));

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
  await page.clock.runFor(10 * 60_000);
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
  await lernblockSetzen(page, "10");
  await sessionStarten(page);
  await page.clock.runFor(300_000);
  await fensterOeffnen(page);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(strickstueck(page)).toHaveAttribute("aria-valuetext", "zu 50 % gestrickt");
  await expect(fenster(page).locator(".pomodoro-blase")).toHaveText(de["pomodoro.strickt"]);
  await expect(fenster(page).locator(".pomodoro-strick, [role=progressbar]:not(svg)")).toHaveCount(0);

  await page.clock.runFor(300_000);
  await expect(fenster(page).locator(".pomodoro-blase")).toContainText(de["pomodoro.blase.fertig"]);
  await expect(page.getByRole("status").filter({ hasText: de["pomodoro.stueck_fertig"] })).toBeVisible();
  await expect.poll(() => strickstuecke(page)).toBe(1);

  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"], exact: true }).click();
  await page.getByTitle(de["kopf.uebersicht"]).click();
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  // Ticket 353: Die Gesamtzahl steht als Sockensymbol neben dem Streak. Ticket 465: auch solange die Heatmap Minuten zeigt.
  const gesamt = page.getByTitle(de["profil.socken_gesamt"].replace("{n}", "1"));
  await expect(gesamt).toBeVisible();
  await page.getByRole("radio", { name: de["profil.ansicht_socken"] }).click();
  await expect(page.getByText(de["profil.socken_summe"].replace("{n}", "1"))).toBeVisible();
  await expect(gesamt).toBeVisible();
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

// Ticket 469: ein Schalter für das Stricken und die Socken unter Streak.
test("\"Turny strickt Socken\" aus: unter Streak fehlen Socken und Umschalter", async ({ person: { page } }) => {
  const streak = async () => {
    await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
    await expect(page.locator(".heatmap")).toBeVisible();
  };
  await streak();
  await expect(page.locator(".streak-socken")).toBeVisible();
  await expect(page.getByRole("radio", { name: de["profil.ansicht_socken"] })).toBeVisible();
  expect((await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { stricken: false } })).ok()).toBe(true);
  await page.reload();
  await streak();
  await expect(page.locator(".streak-socken")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: de["profil.ansicht_socken"] })).toHaveCount(0);
});

// Ticket 231: Anhalten mit dem Pausezeichen vor Ablauf des Lernblocks ist ein Abbruch, im Kopf wie im Fenster.
test("Pausezeichen im Kopf vor Ablauf: Turny ist traurig, das angefangene Stück ist weg", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "10");
  await sessionStarten(page);
  await page.clock.runFor(300_000);

  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByText(de["pomodoro.blase.weg"])).toBeVisible();
  // Ticket 308: Das Fenster geht auf, die Person sieht Turnys Reaktion.
  const f = fenster(page);
  await expect(f).toBeVisible();
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.blase.weg"]);
  await expect(strickstueck(page)).toHaveCount(0);

  // Ticket 308: Startet die Person wieder, ist Turny nicht mehr traurig. Ticket 327: "Weiter" führt zurück in die
  // Session, das Fenster schliesst dabei.
  await f.getByRole("button", { name: de["pomodoro.weiter"] }).click();
  await expect(fenster(page)).toHaveCount(0);
  await expect((await fensterOeffnen(page)).locator(".pomodoro-blase")).not.toHaveText(de["pomodoro.blase.weg"]);
});

test("Pausezeichen im Fenster vor Ablauf: Turny ist traurig, das angefangene Stück ist weg", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "10");
  await sessionStarten(page);
  await page.clock.runFor(300_000);
  const f = await fensterOeffnen(page);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");

  await f.getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  // Ticket 308: Die Pause führt zur Übersicht, das Fenster bleibt offen wie nach dem Pausezeichen im Kopf.
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.blase.weg"]);
  await expect(strickstueck(page)).toHaveCount(0);
  await expect(page.getByText(de["pomodoro.blase.weg"])).toBeVisible();
});

test("bei tiefer Batterie nimmt das Pausezeichen Turny die Arbeit nicht", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "10");
  await (await fensterOeffnen(page)).getByRole("group", { name: de["pomodoro.energie"] }).getByRole("button", { name: "20 %" }).click();
  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"], exact: true }).click();
  await sessionStarten(page);
  await page.clock.runFor(300_000);

  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(weitermachen(page).getByRole("button", { name: de["start.fortsetzen"] })).toBeVisible();
  await expect(fenster(page)).toBeVisible();
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(page.getByText(de["pomodoro.blase.weg"])).toHaveCount(0);
});

test("nach dem Pausezeichen beginnt Turny beim Weiterlernen ein neues Stück", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "15");
  await sessionStarten(page);
  await page.clock.runFor(300_000);
  const f = await fensterOeffnen(page);
  await f.getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await f.getByRole("button", { name: de["pomodoro.schliessen"], exact: true }).click();

  // Ticket 252: Das Pausezeichen hat die Session unterbrochen. "Fortsetzen" setzt sie fort, der Timer läuft mit.
  await weitermachen(page).getByRole("button", { name: de["start.fortsetzen"] }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();
  await fensterOeffnen(page);
  await page.clock.runFor(300_000);
  await expect(f.locator(".pomodoro-blase")).toHaveText(de["pomodoro.strickt"]);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");

  await page.clock.runFor(300_000);
  await expect(f.locator(".pomodoro-blase")).toContainText(de["pomodoro.blase.fertig"]);
  await expect.poll(() => strickstuecke(page)).toBe(1);
});

// Ticket 252, entschieden am 20.12.2026 vom Gründer: ein Pausenknopf für Timer und Session, Abschliessen im Fenster.
test("der Session-Kopf zeigt weder Pause noch Abschliessen, ohne Session fehlt Abschliessen im Fenster", async ({ person: { page } }) => {
  await uhrStellen(page);
  await expect((await fensterOeffnen(page)).getByRole("button", { name: de["abschluss.abschliessen"] })).toHaveCount(0);
  await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"], exact: true }).click();

  await sessionStarten(page);
  const inhalt = page.getByRole("main");
  await expect(inhalt.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
  await expect(inhalt.getByRole("button", { name: de["abschluss.abschliessen"] })).toHaveCount(0);
  await expect(inhalt.getByRole("button", { name: /Pause|Unterbrechen|Anhalten/ })).toHaveCount(0);
});

test("Pause im Kopf: hält den Timer an, unterbricht die Session und öffnet die Übersicht; Fortsetzen geht an derselben Stelle weiter", async ({
  person: { page },
}) => {
  await uhrStellen(page);
  await sessionStarten(page);
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("24:00");

  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(minutenFeld(page)).toHaveValue("24:00");
  // Der Abbruch zählt genau einmal: Pausezeichen und Verlassen der Session melden zusammen ein verlorenes Stück.
  await expect(page.getByText(de["pomodoro.blase.weg"])).toHaveCount(1);
  await page.clock.runFor(60_000);
  await expect(minutenFeld(page)).toHaveValue("24:00");

  await weitermachen(page).getByRole("button", { name: de["start.fortsetzen"] }).click();
  await expect(page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("23:00");
});

// Ticket 308, entschieden am 21.12.2026 vom Gründer: Strickt Turny, bleibt das Fenster nach dem Anhalten offen.
test("Pause im Fenster einer Session mit Thema öffnet das Thema, das Fenster bleibt offen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await uhrStellen(page);
  await sessionStarten(page);
  await page.getByRole("combobox", { name: de["session.thema"] }).selectOption({ label: "Kardiologie" });
  await expect(page.getByRole("combobox", { name: de["session.thema"] })).toHaveCount(0);
  await page.clock.runFor(60_000);
  const f = await fensterOeffnen(page);
  await knoepfeImFenster(f);
  await page.screenshot({ path: `${BILDER}/app-fenster-in-session.png`, animations: "disabled" });

  await f.getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("heading", { name: "Kardiologie" })).toBeVisible();
  await expect(fenster(page)).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: de["pomodoro.starten"] })).toBeVisible();
  await page.screenshot({ path: `${BILDER}/app-nach-pause-thema.png` });
});

// Ticket 327, entschieden am 21.12.2026 vom Gründer: "Weiter" ausserhalb der Session führt in die pausierte Session zurück.
test("„Weiter“ im Fenster ausserhalb der Session öffnet die zuletzt geöffnete Session, der Timer läuft dort weiter", async ({
  person: { page },
}) => {
  await uhrStellen(page);
  await sessionStarten(page);
  await page.clock.runFor(60_000);
  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(minutenFeld(page)).toHaveValue("24:00");

  // Turny strickt: Nach dem Pausezeichen steht das Fenster schon offen (Ticket 308).
  await expect(fenster(page)).toBeVisible();
  await fenster(page).getByRole("button", { name: de["pomodoro.weiter"] }).click();
  await expect(page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
  await expect(fenster(page)).toHaveCount(0);
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("23:00");
});

// Ticket 388, entschieden am 22.12.2026 vom Gründer: Die zuletzt geöffnete Session übersteht einen Neustart der App.
test("nach dem Neuladen führt „Weiter“ im Fenster in die zuletzt geöffnete Session, der Timer läuft dort", async ({
  person: { page },
}) => {
  await uhrStellen(page);
  await sessionStarten(page);
  await page.getByTitle(de["kopf.uebersicht"]).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);
  await (await fensterOeffnen(page)).getByRole("button", { name: de["pomodoro.starten"] }).click();
  await expect(page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
  await expect(fenster(page)).toHaveCount(0);
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("24:00");
});

test("nach dem Neuladen führt „Weiter“ nicht in eine gelöschte Session, nur der Timer läuft", async ({ person: { page } }) => {
  await uhrStellen(page);
  await sessionStarten(page);
  await page.getByTitle(de["kopf.uebersicht"]).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  const id = await page.evaluate(() => localStorage.getItem("turned.pomodoro.letzteSession"));
  expect(id).not.toBeNull();
  await page.evaluate((x) => fetch(`/api/sessions/${x}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ dokumente: false, mitschrift: false, fehler: false }) }), id);

  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);
  await (await fensterOeffnen(page)).getByRole("button", { name: de["pomodoro.starten"] }).click();
  await page.clock.runFor(60_000);
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(timer(page)).toHaveText("24:00");
});

// Ticket 666: Nach dem Löschen eines Themas vergisst die App die letzte Session nur, wenn sie mit in den Papierkorb ging.
for (const [wo, thema, mitgeloescht] of [
  ["ohne Thema", undefined, false],
  ["im gelöschten Thema, ohne Häkchen bei Sessions", "Niere", false],
  ["im gelöschten Thema, mit Häkchen bei Sessions", "Niere", true],
] as const) {
  test(`nach dem Löschen eines Themas: „Weiter“ mit der letzten Session ${wo}`, async ({ person: { page } }) => {
    await themaVorbereiten(page, "Niere");
    await uhrStellen(page);
    await sessionStarten(page, thema);
    await page.clock.runFor(60_000);
    await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
    await fenster(page).getByRole("button", { name: de["pomodoro.schliessen"], exact: true }).click();
    await page.getByTitle(de["kopf.uebersicht"]).click();

    const nav = await leisteOeffnen(page);
    const zeile = nav.locator(".leiste-thema > .zeile").filter({ hasText: "Niere" });
    await menuePunkt(zeile, de["leiste.thema_loeschen"]);
    const frageZumLoeschen = page.getByRole("alertdialog");
    if (mitgeloescht) await frageZumLoeschen.getByRole("checkbox", { name: de["thema.loeschen_sessions"].replace("{n}", "1") }).check();
    await frageZumLoeschen.getByRole("button", { name: de["loeschen"], exact: true }).click();
    await expect(zeile).toHaveCount(0);
    await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();

    await (await fensterOeffnen(page)).getByRole("button", { name: de["pomodoro.weiter"] }).click();
    const frage = page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.");
    if (!mitgeloescht) await expect(frage).toBeVisible();
    else {
      // Der Timer läuft, und keine Session geht auf.
      await expect(page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();
      await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
      await expect(frage).toHaveCount(0);
    }
  });
}

// Ticket 631, entschieden am 28.12.2026 vom Gründer: Kartenlernen wirkt im Pomodoro wie eine Session.
test("Karten lernen startet den Timer, Pause führt hinaus, „Weiter“ nach dem Neuladen zur nächsten Karte", async ({ person: { page } }) => {
  const origin = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const thema = (await (await page.request.post("/api/themen", { headers: origin, data: { name: "Niere" } })).json()) as { id: string };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: origin,
      data: { lernziele: ["die Filtration erklären", "Gegenkräfte nennen"].map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "" })) },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const karten = (await kartenEinfuegen(ziele, [
    { frage: "Was treibt die Filtration an?", antwort: "Der Filtrationsdruck." },
    { frage: "Was hemmt die Filtration?", antwort: "Der onkotische Druck." },
  ])) as { id: string }[];
  for (const k of karten) await page.request.patch(`/api/karten/${k.id}`, { headers: origin, data: { unklar: true, gesperrt: true } });
  await uhrStellen(page);
  const liste = await listeVergroessern(page);
  await liste.getByRole("button", { name: de["start.liste.filtern"] }).click();
  await liste.getByRole("button", { name: de["wiederholen.markiert"], exact: true }).click();
  await liste.getByRole("button", { name: `${de["start.liste.wiederholen"]}: Niere` }).click();
  await expect(page.getByRole("heading", { name: /1 \/ 2$/ })).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("24:00");

  await page.getByRole("textbox", { name: de["wiederholen.antwort"] }).fill("Druck");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("100");
  await page.getByRole("button", { name: de["wiederholen.senden"] }).click();
  await page.getByRole("button", { name: de["wiederholen.ergebnis.richtig"] }).click();
  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("heading", { name: "Niere", level: 1 })).toBeVisible();

  await page.reload();
  await page.clock.pauseAt(Date.now() + 120_000);
  await page.getByRole("banner").getByRole("button", { name: de["pomodoro.starten"] }).click();
  await expect(page.getByRole("heading", { name: /2 \/ 2$/ })).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(timer(page)).toHaveText("24:00");
});

test("in den ersten 10 Sekunden eines Lernblocks kostet Anhalten Turny nichts, das Fenster zeigt die Frist", async ({ person: { page } }) => {
  await uhrStellen(page);
  await lernblockSetzen(page, "10");
  await sessionStarten(page);
  await page.clock.runFor(5_000);
  const f = await fensterOeffnen(page);
  await expect(f.getByRole("note")).toHaveText(de["pomodoro.frist"].replace("{sekunden}", "5"));

  await page.screenshot({ path: `${BILDER}/app-frist.png` });
  await f.getByRole("button", { name: de["pomodoro.anhalten"] }).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(page.getByText(de["pomodoro.blase.weg"])).toHaveCount(0);

  // Fortgesetzt strickt Turny am selben Stück weiter: nach 5 von 10 Minuten ist es halb fertig.
  await weitermachen(page).getByRole("button", { name: de["start.fortsetzen"] }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();
  // Ticket 308: Das Fenster blieb nach dem Anhalten offen.
  await expect(f).toBeVisible();
  await page.clock.runFor(295_000);
  await expect(strickstueck(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(f.getByRole("note")).toHaveCount(0);
});

test("steht der Timer in einer laufenden Session, pausiert „Session pausieren“ im Fenster", async ({ person: { page } }) => {
  await uhrStellen(page);
  await sessionStarten(page);
  const f = await fensterOeffnen(page);
  await expect(f.getByRole("button", { name: de["pomodoro.session_pausieren"] })).toHaveCount(0);
  await f.getByRole("button", { name: de["pomodoro.zuruecksetzen"] }).click();
  await page.screenshot({ path: `${BILDER}/app-timer-steht-session-pausieren.png` });

  await f.getByRole("button", { name: de["pomodoro.session_pausieren"] }).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(weitermachen(page).getByRole("button", { name: de["start.fortsetzen"] })).toBeVisible();
});

// Ticket 470: Ein Ton besteht aus zwei Schwingungen. Gezählt wird, was die App dem Browser zum Abspielen gibt.
for (const an of [true, false])
  test(`Signalton bei Pausen ${an ? "an: am Anfang und am Ende der Pause" : "aus: es bleibt still"}`, async ({ person: { page } }) => {
    await page.addInitScript(() => {
      const hoehen: number[] = [];
      Object.assign(window, { hoehen });
      window.AudioContext = class extends AudioContext {
        override createOscillator() {
          const ton = super.createOscillator();
          // Die Tonhöhe setzt die App gleich nach dem Anlegen.
          queueMicrotask(() => hoehen.push(Math.round(ton.frequency.value)));
          return ton;
        }
      };
    });
    const hoehen = () => page.evaluate(() => (window as unknown as { hoehen: number[] }).hoehen);
    if (!an) expect((await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { pausenton: false } })).ok()).toBe(true);
    await uhrStellen(page);
    await lernblockSetzen(page, "10");
    await page.getByRole("button", { name: de["pomodoro.starten"] }).click();
    await page.clock.runFor(300_000);
    expect(await hoehen()).toEqual([]);
    await page.clock.runFor(301_000);
    await expect(page.getByRole("status").filter({ hasText: "Pause" }).first()).toBeVisible();
    await expect.poll(hoehen).toEqual(an ? [659, 523] : []);
    await page.clock.runFor(300_000);
    await expect.poll(hoehen).toEqual(an ? [659, 523, 523, 659] : []);
  });

test("In der Pause zeigt Turnys Fenster die eigenen Einträge und die Atemübung (Ticket 205)", async ({ person: { page } }) => {
  await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { ressourcen: ["Ein Spaziergang"] } });
  await uhrStellen(page);
  await lernblockSetzen(page, "10");
  await page.getByRole("button", { name: de["pomodoro.starten"] }).click();
  await fensterOeffnen(page);
  const ideen = page.getByRole("group", { name: de["guttun.pause"] });
  await expect(ideen).toHaveCount(0);
  await page.clock.runFor(601_000);
  await expect(ideen.getByRole("listitem")).toHaveText(["Ein Spaziergang"]);
  await ideen.getByRole("button", { name: de["warten.atmen"] }).click();
  const uebung = page.getByRole("dialog", { name: de["atem.titel"] });
  await expect(uebung).toBeVisible();
  // Endet die Pause, meldet es die Übung, und die Person beendet sie selbst.
  await page.clock.runFor(300_000);
  await uebung.getByRole("status").getByRole("button", { name: de["planmodus.weiter"] }).click();
  await expect(uebung).toBeHidden();
});
