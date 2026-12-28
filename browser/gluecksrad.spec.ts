import type { Page } from "@playwright/test";
import { profilSchema, themenUebersichtSchema, type Themenkarte, type Weitermachen } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 385: das Glücksrad auf Heute, 04-oberflaeche.md, "Motivation", Zeile "Glücksrad". Aussehen wie
// work/prototyp-gluecksrad.html, Variante 2 des Symbols.

/** Bildschirmfotos für den Nutzer, nur wenn `TURNED_BILDER_385` gesetzt ist. Sonst landen sie in der Testablage. */
const BILDER = process.env.TURNED_BILDER_385 ?? "browser/ergebnisse/bilder-385";

const ID = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const thema = (n: number, name: string): Themenkarte => ({ id: ID(n), name, staende: {}, lernzeitFaktor: null });
const ZEHN_THEMEN = ["Schwindel", "Hörsturz", "Sinusitis", "Larynx", "Tinnitus", "Otitis", "Epistaxis", "Tonsillitis", "Parotis", "Fazialis"].map((n, i) => thema(i + 1, n));
const OFFEN: Weitermachen = [
  { id: ID(40), themaId: null, name: "Akute Otitis media: Klinik und Therapie", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 1, schritte: 4 },
];

const origin = () => ({ origin: process.env.TURNED_BROWSER_URL ?? "" });

async function sockenStricken(page: Page, n: number) {
  for (let i = 0; i < n; i++) expect((await page.request.post("/api/strickstueck", { headers: origin() })).status()).toBe(204);
}

async function sockenImBesitz(page: Page): Promise<number> {
  return profilSchema.parse(await (await page.request.get("/api/profil")).json()).sockenImBesitz;
}

async function heuteFuellen(page: Page, themen: Themenkarte[], sessions: Weitermachen) {
  await page.route("**/api/themenkarten", (route) => route.fulfill({ json: themen }));
  await page.route("**/api/weitermachen", (route) => route.fulfill({ json: sessions }));
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
}

const symbol = (page: Page) => page.locator(".rad-knopf");
const karte = (page: Page) => page.getByRole("dialog", { name: de["gluecksrad.titel"] });
const felder = (page: Page) => karte(page).locator(".feld");

test("ohne Socke ist das Symbol grau mit Tooltip, mit \"Turny strickt\" aus fehlt es", async ({ person: { page } }) => {
  await expect(symbol(page)).toBeVisible();
  await expect(symbol(page)).toHaveClass(/leer/);
  await expect(symbol(page)).toHaveAccessibleName(de["gluecksrad.ohne_socke"]);
  await symbol(page).hover();
  await expect(symbol(page).locator(".tipp")).toHaveText(de["gluecksrad.ohne_socke"]);
  // Gesperrt per aria-disabled, Playwright klickt darum nur mit force.
  await symbol(page).click({ force: true });
  await expect(karte(page)).toHaveCount(0);

  expect((await page.request.patch("/api/ich", { headers: origin(), data: { stricken: false } })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await expect(symbol(page)).toHaveCount(0);
});

test("die Karte zeigt höchstens 8 Felder von Heute, ein Feld geht per Klick und Kreuz weg, der Dreh kostet eine Socke", async ({ person: { page } }) => {
  await sockenStricken(page, 2);
  await heuteFuellen(page, ZEHN_THEMEN, OFFEN);
  // Ohne Zahl am Symbol, die Zahl steht erst in der Karte.
  await expect(symbol(page)).not.toHaveClass(/leer/);
  await expect(symbol(page)).toHaveText("");
  await symbol(page).click();

  await expect(karte(page).getByTitle(de["gluecksrad.besitz"])).toHaveText("2");
  await expect(felder(page)).toHaveCount(8);
  // Zuerst die Einträge aus "Weitermachen", der Kurzname höchstens etwa 11 Zeichen.
  await expect(felder(page).first()).toHaveAccessibleName(/Akute Otitis media: Klinik und Therapie/);
  await expect(felder(page).first().locator("text")).toHaveText("Akute");
  await expect(felder(page).nth(1).locator("text")).toHaveText("Schwindel");

  await felder(page).nth(1).click();
  await expect(felder(page).nth(1)).toHaveClass(/kreuz/);
  // Ein Klick auf ein anderes Feld verschiebt das Kreuz, ein Klick daneben und Escape heben es auf.
  await felder(page).nth(2).click();
  await expect(karte(page).locator(".feld.kreuz")).toHaveCount(1);
  await expect(felder(page).nth(2)).toHaveClass(/kreuz/);
  await karte(page).getByRole("heading").click();
  await expect(karte(page).locator(".feld.kreuz")).toHaveCount(0);
  await felder(page).nth(1).click();
  await page.keyboard.press("Escape");
  await expect(karte(page).locator(".feld.kreuz")).toHaveCount(0);
  await expect(felder(page)).toHaveCount(8);
  await felder(page).nth(1).click();
  await felder(page).nth(1).click();
  await expect(felder(page)).toHaveCount(7);
  await expect(felder(page).nth(1).locator("text")).toHaveText("Hörsturz");

  await karte(page).getByRole("button", { name: new RegExp(`^${de["gluecksrad.drehen"]}`) }).click();
  await expect(karte(page).getByRole("button", { name: de["gluecksrad.oeffnen"], exact: true })).toBeVisible();
  await expect(karte(page).locator(".blase .voll")).toBeVisible();
  await expect(karte(page).getByTitle(de["gluecksrad.besitz"])).toHaveText("1");
  expect(await sockenImBesitz(page)).toBe(1);

  await page.keyboard.press("Escape");
  await expect(karte(page)).toHaveCount(0);
});

test("\"Öffnen\" öffnet den Eintrag wie ein Klick in der Ansicht", async ({ person: { page } }) => {
  await sockenStricken(page, 1);
  await themaVorbereiten(page, "Hörsturz");
  const echt = themenUebersichtSchema.parse(await (await page.request.get("/api/themen")).json()).themen[0];
  if (!echt) throw new Error("Thema fehlt");
  await heuteFuellen(page, [thema(1, "Hörsturz"), ...ZEHN_THEMEN.slice(1, 3)].map((th, i) => (i === 0 ? { ...th, id: echt.id } : th)), []);
  // Der Server wählt das Feld. Für den Test bleibt das Rad auf dem ersten stehen, die Socke zählt er trotzdem ab.
  await page.route("**/api/gluecksrad", async (route) => {
    const antwort = await route.fetch();
    const json = (await antwort.json()) as { sockenImBesitz: number };
    await route.fulfill({ json: { ...json, ergebnis: 0 } });
  });
  await symbol(page).click();
  await karte(page).getByRole("button", { name: new RegExp(`^${de["gluecksrad.drehen"]}`) }).click();
  await expect(karte(page).locator(".blase .voll")).toContainText("Hörsturz");
  // Ohne Socke kein neuer Dreh.
  await expect(karte(page).getByRole("button", { name: new RegExp(`^${de["gluecksrad.nochmal"]}`) })).toBeDisabled();
  await karte(page).getByRole("button", { name: de["gluecksrad.oeffnen"], exact: true }).click();

  await expect(karte(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Hörsturz", level: 1 })).toBeVisible();
});

test("mit Bewegung dreht Turny das Rad, es läuft aus und zeigt das Ergebnis", async ({ person: { page } }) => {
  test.setTimeout(45_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await sockenStricken(page, 1);
  await heuteFuellen(page, ZEHN_THEMEN, OFFEN);
  await symbol(page).click();
  await karte(page).getByRole("button", { name: new RegExp(`^${de["gluecksrad.drehen"]}`) }).click();
  await expect(karte(page).locator("svg.rad")).toHaveClass(/dreht/);
  await expect(karte(page).locator(".blase")).toContainText(de["gluecksrad.dreht"]);
  // Anlauf, Schwung und Auslaufen dauern zusammen etwa 5,5 s.
  await expect(karte(page).locator(".blase .voll")).toBeVisible({ timeout: 12_000 });
  await expect(karte(page).locator(".feld.sieger")).toHaveCount(1);
});

test("auf dem Handy sind 8 Felder bei 360 px lesbar, der Zipfel der Sprechblase reicht bis nah an Turnys Mund", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await sockenStricken(page, 3);
  await heuteFuellen(page, ZEHN_THEMEN, OFFEN);
  await expect(symbol(page)).not.toHaveClass(/leer/);
  await page.screenshot({ path: `${BILDER}/heute-360.png` });
  await symbol(page).click();
  await expect(felder(page)).toHaveCount(8);

  // Lesbar: Jeder Kurzname bleibt in seinem Feld und überlappt keinen anderen.
  const kaesten = await felder(page).locator("text").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
  const rad = await karte(page).locator("svg.rad").boundingBox();
  if (!rad) throw new Error("Rad fehlt");
  for (const [i, a] of kaesten.entries()) {
    expect(a.left).toBeGreaterThanOrEqual(rad.x);
    expect(a.right).toBeLessThanOrEqual(rad.x + rad.width);
    for (const b of kaesten.slice(i + 1)) {
      const getrennt = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(getrennt).toBe(true);
    }
  }
  await expect(karte(page).locator(".feld text").first()).toHaveCSS("font-size", "12px");

  // Der Zipfel zeigt schräg nach oben links zu Turny, seine Spitze ist die linke obere Ecke. Sie endet höchstens 14 px
  // neben dem rechten Ende des Munds.
  const mund = await karte(page).locator(".rad-turny .ruhig").boundingBox();
  const zipfel = await karte(page).locator(".blase-zipfel").boundingBox();
  if (!mund || !zipfel) throw new Error("Mund oder Zipfel fehlt");
  expect(Math.hypot(zipfel.x - (mund.x + mund.width), zipfel.y - (mund.y + mund.height / 2))).toBeLessThanOrEqual(14);
  await page.screenshot({ path: `${BILDER}/rad-360.png` });

  await karte(page).getByRole("button", { name: new RegExp(`^${de["gluecksrad.drehen"]}`) }).click();
  await expect(karte(page).locator(".blase .voll")).toBeVisible();
  await page.screenshot({ path: `${BILDER}/ergebnis-360.png` });
});

// Ticket 477: Das Symbol steht nur im Überblick, nicht in der Kopfleiste der anderen Ansichten.
test("ausserhalb des Überblicks steht kein Glücksrad", async ({ person: { page } }) => {
  await sockenStricken(page, 1);
  await themaVorbereiten(page, "Hörsturz");
  await page.reload();
  await expect(symbol(page)).toHaveCount(1);
  await expect(page.locator("header.kopf").locator(".rad-knopf")).toHaveCount(0);

  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: /^Todos/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Todos" })).toBeVisible();
  await expect(symbol(page)).toHaveCount(0);
  await page.screenshot({ path: `${BILDER}/todos-ohne-rad.png` });
});
