import type { Page } from "@playwright/test";
import { profilSchema, sessionSchema, type Gespraech, type PlanSchritt, type Profil } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 38: Profil und Motivation wie im Mockup. Auf der Übersicht Streak und XP, ein Klick öffnet die Seite
// "Streak" mit Heatmap, Ziel, eigener Zeile unter "Freunde · diese Woche" und XP-Verlauf der letzten 14 Tage.
// Hintergrund und Verbrauch stehen unter Einstellungen, Konto. Die Zahlen rechnet der Server (test/profil.test.ts),
// hier kommt das Profil abgefangen, damit die Anzeige feste Werte hat.

/** 84 Tage ab einem Montag, die letzten drei nach heute leer. Heute 30 Minuten, gestern 0, davor je 10. */
function heatmap(): Profil["heatmap"] {
  const start = new Date("2026-09-21T12:00:00Z");
  return Array.from({ length: 84 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    const minuten = i > 80 ? null : i === 80 ? 30 : i === 79 ? 0 : 10;
    return { tag: d.toISOString().slice(0, 10), minuten };
  });
}

const PROFIL: Profil = {
  streak: 6,
  heatmap: heatmap(),
  sockenTage: Array.from({ length: 84 }, (_, i) => (i > 80 ? null : 0)),
  xpGesamt: 1480,
  strickstuecke: 0,
  sockenImBesitz: 0,
  themes: [],
  xpTage: [40, 85, 0, 120, 64, 90, 30, 0, 110, 75, 140, 60, 95, 164],
  ziel: { art: "tag", minuten: 20 },
  zielStand: 12,
  zielWahl: null,
  plan: null,
  nachholen: false,
  verbrauch: { dollarMonat: 3.9, dollarWoche: 1.75, kwhMonat: 0.84, limitWoche: 5, restWoche: 3.25, bisWoche: new Date(Date.now() + 4.5 * 24 * 60 * 60 * 1000).toISOString() },
  anlaesse: { letztesThema: null, pruefung: null, sicherstesThema: null },
};

async function profilAbfangen(page: Page, profil: Profil = PROFIL) {
  await page.route("**/api/profil", async (route) => {
    if (route.request().method() === "GET") await route.fulfill({ json: profil });
    else await route.fallback();
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
}

test("die Übersicht zeigt Streak und XP, ein Klick öffnet die Seite Streak mit Heatmap und Ziel", async ({ person: { page } }) => {
  await profilAbfangen(page);
  const knopf = page.getByRole("button", { name: de["profil.oeffnen"] });
  await expect(knopf).toContainText("6");
  // Tausendertrennung nach de-CH, das Zeichen kommt vom Browser.
  await expect(knopf).toContainText(/1.480/);
  await expect(knopf).toContainText("XP");

  await knopf.click();

  await expect(page.getByText("6 Tage", { exact: true })).toBeVisible();
  await expect(page.getByText("6 Tage am Stück, weiter so!")).toBeVisible();
  // Durchschnitt über die 81 Tage bis heute: (79 × 10 + 0 + 30) / 81 ≈ 10.
  await expect(page.getByText("Ø 10 Min aktiv pro Tag")).toBeVisible();
  const tage = page.getByRole("list", { name: de["profil.heatmap"] }).getByRole("listitem");
  await expect(tage).toHaveCount(84);
  await tage.nth(80).hover();
  await expect(page.getByText("Do 10.12. · 30 Min gelernt")).toBeVisible();
  await tage.nth(79).hover();
  await expect(page.getByText("Mi 9.12. · nicht gelernt")).toBeVisible();

  const ziel = page.getByRole("region", { name: de["profil.ziel"] });
  await expect(ziel).toContainText("20 Min pro Tag");
  await expect(ziel).toContainText("12 / 20 Min heute");
  await expect(ziel.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60");

  await page.getByRole("button", { name: de["profil.zurueck"] }).click();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
});

// Ticket 354: Mit einer nahen Prüfung greift Turny sie beim ersten Besuch auf. Am Meilenstein steht sein eigener Satz.
test("Turnys Satz greift eine nahe Prüfung auf und feiert den Meilenstein", async ({ person: { page } }) => {
  await profilAbfangen(page, { ...PROFIL, anlaesse: { letztesThema: null, pruefung: { name: "Klausur", thema: "Kardiologie", tage: 5 }, sicherstesThema: null } });
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(page.getByText("Noch 5 Tage bis Klausur in Kardiologie. Wir gehen es Schritt für Schritt an.")).toBeVisible();

  await profilAbfangen(page, { ...PROFIL, streak: 7 });
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(page.getByText(de["profil.turny_meilenstein_7"])).toBeVisible();
});

test("die eigene Zeile unter Freunde öffnet den XP-Verlauf der letzten 14 Tage", async ({ person: { page } }) => {
  await profilAbfangen(page);
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();

  const freunde = page.getByRole("region", { name: de["profil.freunde"] });
  const zeile = freunde.getByRole("button", { name: /Du/ });
  // Die letzten 7 Tage: 0 + 110 + 75 + 140 + 60 + 95 + 164 = 644 XP.
  await expect(zeile).toContainText("644 XP");
  await expect(zeile).toContainText("Ziel 20 Min pro Tag · noch nicht");
  await zeile.click();

  await expect(page.getByRole("heading", { name: de["profil.xp_verlauf"] })).toBeVisible();
  await expect(page.getByText("644 XP diese Woche")).toBeVisible();
  const balken = page.getByRole("list", { name: de["profil.xp_verlauf"] }).getByRole("listitem");
  await expect(balken).toHaveCount(14);
  await expect(balken.nth(13)).toHaveAttribute("title", /164 XP$/);

  await page.getByRole("button", { name: de["profil.xp_zurueck"], exact: true }).click();
  await expect(page.getByRole("region", { name: de["profil.ziel"] })).toBeVisible();
});

// Ticket 661, entschieden am 29.12.2026 vom Gründer: zuerst das Routineziel, danach der Plan.
test("nach dem Routineziel steht der Plan da, mit \"Nur der Plan zählt\" nur er", async ({ person: { page } }) => {
  const karte = page.locator(".ziel-karte");
  const oeffnen = async (profil: Partial<Profil>) => {
    await page.unroute("**/api/profil");
    await profilAbfangen(page, { ...PROFIL, ...profil });
    await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  };
  await oeffnen({ zielWahl: "routine", plan: { geplant: 90, gelernt: 10 } });
  await expect(karte).toContainText("12 / 20 Min heute");
  await expect(karte).not.toContainText("Plan");
  await oeffnen({ zielWahl: "routine", zielStand: 25, plan: { geplant: 90, gelernt: 20 } });
  await expect(karte).toContainText("Routineziel erreicht. Plan: 20 von 90 Min");
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/661-ziel.png` });
  await oeffnen({ zielWahl: "plan", zielStand: 25, plan: null });
  await expect(karte).toContainText(de["profil.plan_keiner"]);
  await expect(karte.getByRole("progressbar")).toHaveCount(0);
});

test("das Ziel lässt sich auf Stunden pro Woche setzen und bleibt gespeichert", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  const ziel = page.getByRole("region", { name: de["profil.ziel"] });
  await expect(ziel).toContainText("15 Min pro Tag");

  await ziel.getByRole("button", { name: de["profil.ziel_setzen"] }).click();
  const fenster = page.getByRole("dialog", { name: de["profil.ziel_setzen"] });
  await expect(fenster.getByRole("heading", { name: de["profil.ziel_frage"] })).toBeVisible();
  await fenster.getByRole("button", { name: de["profil.ziel_woche"] }).click();
  // Wie im Mockup: 15 Minuten pro Tag werden 5 × 15 = 75 Minuten, gerundet auf eine halbe Stunde 1,5 Stunden pro
  // Woche. "Mehr" gibt eine halbe Stunde dazu.
  const wert = fenster.getByTestId("ziel-wert");
  await expect(wert).toHaveText("1,5");
  await fenster.getByRole("button", { name: de["profil.ziel_mehr"] }).click();
  await expect(wert).toHaveText("2");
  await fenster.getByRole("button", { name: /Intensiv/ }).click();
  await expect(wert).toHaveText("5");
  await fenster.getByRole("button", { name: de["profil.ziel_speichern"] }).click();

  await expect(fenster).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Ziel gespeichert: 5 h pro Woche");
  await expect(ziel).toContainText("5 h pro Woche");
  await expect(ziel).toContainText("/ 5 h diese Woche");

  await page.reload();
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(page.getByRole("region", { name: de["profil.ziel"] })).toContainText("5 h pro Woche");
});

test("Einstellungen, Konto zeigt Hintergrund und den Verbrauch der Woche als Balken ohne Dollar", async ({ person: { page } }) => {
  await profilAbfangen(page);
  const leiste = await leisteOeffnen(page);
  await leiste.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const einstellungen = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await einstellungen.getByRole("button", { name: de["einstellungen.konto"] }).click();

  // Ticket 319: 1.75 von 5 USD genutzt sind 35 %, 2,5 von 7 Tagen vergangen ist Tag 3. Keine Dollar, keine kWh.
  const woche = einstellungen.getByTestId("wochenverbrauch");
  await expect(woche).toContainText(de["einstellungen.diese_woche"]);
  await expect(woche).toContainText("35 %");
  await expect(woche).toContainText("Jetzt: Tag 3 von 7");
  await expect(einstellungen).not.toContainText("USD");
  await expect(einstellungen).not.toContainText("kWh");

  const hintergrund = einstellungen.getByRole("textbox", { name: de["einstellungen.hintergrund"] });
  await hintergrund.fill("Medizin, 5. Semester");
  await hintergrund.blur();
  await expect.poll(async () => ((await (await page.request.get("/api/ich")).json()) as { hintergrund: string }).hintergrund).toBe(
    "Medizin, 5. Semester",
  );
});

// Ticket 675: Der Abschnitt ist ausgeblendet. Der Test gilt wieder, sobald Profil.tsx ihn zeigt.
test.skip("Vorbilder: anlegen wie im Mockup, erfundene als erfunden gekennzeichnet, Entfernen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  const vorbilder = page.getByRole("region", { name: de["vorbilder.titel"] });
  await expect(vorbilder).toContainText("Menschen, die dich inspirieren.");
  await expect(vorbilder).toContainText(de["vorbilder.leer"]);
  // "Echt" ist nur eine Markierung (00-ueberblick.md): kein Benutzername, kein Hinweis auf Einladung oder Nachrichten.
  await expect(vorbilder).not.toContainText(/Nachricht|Einladung/);

  await vorbilder.getByRole("button", { name: de["vorbilder.hinzufuegen"] }).click();
  await expect(vorbilder.getByRole("button", { name: de["vorbilder.echt"] })).toHaveAttribute("aria-pressed", "true");
  await expect(vorbilder.getByRole("textbox")).toHaveCount(2);
  await expect(vorbilder).not.toContainText(/Nachricht|Einladung|Benutzername/);
  await vorbilder.getByRole("button", { name: de["vorbilder.anlegen"], exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(de["vorbilder.name_fehlt"]);

  await vorbilder.getByRole("button", { name: de["vorbilder.erfunden"] }).click();
  await vorbilder.getByRole("textbox", { name: de["vorbilder.name"] }).fill("Dr. Funkel");
  await vorbilder.getByRole("combobox", { name: de["vorbilder.thema"] }).selectOption({ label: "Kardiologie" });
  await vorbilder.getByRole("textbox", { name: de["vorbilder.warum"] }).fill("Erklärt EKGs ruhig");
  await vorbilder.getByRole("button", { name: de["vorbilder.anlegen"], exact: true }).click();

  await vorbilder.getByRole("button", { name: de["vorbilder.hinzufuegen"] }).click();
  await expect(vorbilder.getByRole("combobox", { name: de["vorbilder.thema"] })).toHaveValue("");
  await vorbilder.getByRole("textbox", { name: de["vorbilder.name"] }).fill("Marie Curie");
  await vorbilder.getByRole("button", { name: de["vorbilder.anlegen"], exact: true }).click();

  const eintraege = vorbilder.getByRole("listitem");
  await expect(eintraege).toHaveCount(2);
  await expect(eintraege.nth(0)).toContainText("Marie Curie");
  await expect(eintraege.nth(0)).toContainText("Alle Themen");
  await expect(eintraege.nth(0)).not.toContainText("erfunden");
  await expect(eintraege.nth(1)).toContainText("Dr. Funkel");
  await expect(eintraege.nth(1)).toContainText("Kardiologie · erfunden");
  await expect(eintraege.nth(1)).toContainText("Erklärt EKGs ruhig");

  await page.reload();
  await page.getByRole("button", { name: de["profil.oeffnen"] }).click();
  await expect(eintraege).toHaveCount(2);
  await eintraege.nth(0).getByRole("button", { name: de["vorbilder.entfernen"] }).click();
  await expect(eintraege).toHaveCount(1);
  await expect(eintraege.nth(0)).toContainText("Dr. Funkel");
});

/** Startet über "Neue Session" eine Session ohne Thema, Plan und Gespräch abgefangen wie in pomodoro.spec.ts. */
async function sessionStarten(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Das EKG", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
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
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
}

test("eine Minute in einer offenen Session zählt für die Streak, auf der Übersicht keine (Ticket 172)", async ({ person: { page } }) => {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  const koerper: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/aktivitaet") koerper.push(r.postDataJSON());
  });
  await page.getByRole("searchbox", { name: de["lernsuche.feld"] }).click();
  await page.clock.fastForward("01:00");
  expect(koerper).toEqual([]);
  const profil = async () => profilSchema.parse(await (await page.request.get("/api/profil")).json());
  expect((await profil()).streak).toBe(0);

  await sessionStarten(page);
  await expect.poll(() => koerper.length).toBeGreaterThan(0);
  expect(koerper[0]).toMatchObject({ lernen: true });
  await expect.poll(async () => (await profil()).streak).toBe(1);
});

/** Ticket 269: Bilder für den Nutzer, nur wenn `TURNED_BILDER_269` gesetzt ist. */
const BILDER_269 = process.env.TURNED_BILDER_269 ?? "browser/ergebnisse/bilder-269";

test("den Streak in den Einstellungen ausschalten: Übersicht und Profil zeigen ihn nicht mehr, bis er wieder an ist (Ticket 269)", async ({ person: { page } }) => {
  await profilAbfangen(page);
  const umschalten = async (vorher: string) => {
    const nav = await leisteOeffnen(page);
    await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
    const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
    await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_darstellung"], exact: true }).click();
    const schalter = fenster.getByRole("switch", { name: de["einstellungen.streak"] });
    await expect(schalter).toHaveAttribute("aria-checked", vorher);
    const gespeichert = page.waitForResponse((r) => r.url().endsWith("/api/ich") && r.request().method() === "PATCH");
    await schalter.click();
    expect((await gespeichert).ok()).toBe(true);
    await schalter.scrollIntoViewIfNeeded();
    if (vorher === "true") await page.screenshot({ path: `${BILDER_269}/app-einstellungen.png` });
    await page.reload();
    await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  };
  const main = page.getByRole("main");
  const flammen = main.locator(".flamme");
  await expect(flammen).toHaveCount(1);

  await umschalten("true");
  const knopf = page.getByRole("button", { name: de["profil.oeffnen_ohne_streak"], exact: true });
  await expect(knopf).toHaveText(/^1.480XP$/);
  await expect(flammen).toHaveCount(0);
  await page.screenshot({ path: `${BILDER_269}/app-uebersicht-ohne-streak.png` });
  await knopf.click();
  await expect(main.getByRole("list", { name: de["profil.heatmap"] })).toBeVisible();
  await expect(main.getByRole("region", { name: de["profil.freunde"] })).toContainText("XP");
  await expect(flammen).toHaveCount(0);
  await expect(main).not.toContainText("6 Tage");
  await page.screenshot({ path: `${BILDER_269}/app-profil-ohne-streak.png` });
  await page.getByRole("button", { name: de["profil.zurueck"] }).click();

  await umschalten("false");
  await expect(page.getByRole("button", { name: de["profil.oeffnen"], exact: true })).toContainText("6");
});
