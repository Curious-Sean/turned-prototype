import type { Page } from "@playwright/test";
import { lernzielListeSchema, sessionSchema, themaSchema, type Gespraech, type PlanSchritt, type Zwischenfrage } from "../src/shared/schemas";
import { pngBauen } from "../test/png";
import { de, expect, imThemaGross, leisteOeffnen, test } from "./fixtures";

// Tickets 26 und 140: Schreibt Turny länger als 5 Sekunden, erscheint die Zwischenfrage über dem Gespräch, die
// Energiefrage in Turnys Fenster. Turny, Plan, Gespräch
// und die Zwischenfrage liefern abgefangene Antworten. Turny antwortet erst nach 7 Sekunden oder, wenn der Test es
// vorgibt, erst auf sein Zeichen.

const ursprung = () => ({ origin: process.env.TURNED_BROWSER_URL ?? "" });
const FRAGE = "Gib in eigenen Worten wieder, was die Nachlast ist.";
const ANTWORT = "Die Nachlast ist der Widerstand, gegen den das Herz auswirft.";
const TURNY_SEKUNDEN = 7;

async function themaAnlegen(page: Page) {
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
}

/**
 * Fängt Plan, Gespräch, Turny und die Zwischenfrage ab. Gibt die Anfragen an die Zwischenfrage-Routen zurück.
 * `turnyAntwortet`: Turny antwortet erst, wenn das Versprechen erfüllt ist, statt nach 7 Sekunden. So hängt ein Test
 * nicht davon ab, dass er unter Last innerhalb der 2 Sekunden zwischen Zwischenfrage und Antwort fertig wird (Ticket 163).
 */
/** Ticket 156: Die Antwort bringt die Punkte zur Selbstbewertung zurück, bei der Karteikarte ihre Rückseite. */
const ANTWORT_VERSUCH = "00000000-0000-4000-8000-0000000000cc";
const PUNKTE: Partial<Record<Zwischenfrage["art"], string[]>> = {
  abfrage: ["nennt den Gefässwiderstand", "nennt den Aortendruck"],
  karteikarte: ["Vasodilatatoren und Diuretika."],
};

async function abfangen(page: Page, zwischenfrage: Zwischenfrage, turnyAntwortet?: Promise<void>) {
  const anfragen: { pfad: string; body: unknown }[] = [];
  let beantwortet = false;
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Der Kreislauf", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const zeit = new Date().toISOString();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: "00000000-0000-4000-8000-000000000001", rolle: "turny", text: `<frage>${FRAGE}</frage>`, sicherheit: null, zeitpunkt: zeit },
        ...(beantwortet
          ? [
              { id: "00000000-0000-4000-8000-000000000002", rolle: "person" as const, text: ANTWORT, sicherheit: null, zeitpunkt: zeit },
              { id: "00000000-0000-4000-8000-000000000003", rolle: "turny" as const, text: "Genau, das ist die Nachlast.", sicherheit: null, zeitpunkt: zeit },
            ]
          : []),
      ],
      offen: { art: "erklaerung", text: FRAGE },
      dokumente: [],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/turny", async (route) => {
    await (turnyAntwortet ?? new Promise((fertig) => setTimeout(fertig, TURNY_SEKUNDEN * 1000)));
    beantwortet = true;
    const text = "Genau, das ist die Nachlast.";
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text, zeitpunkt: zeit } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  await page.route(/\/api\/sessions\/[^/]+\/(zwischenfrage|befinden)/, async (route) => {
    const url = new URL(route.request().url());
    anfragen.push({ pfad: url.pathname.replace(/^\/api\/sessions\/[^/]+/, "") + url.search, body: route.request().postDataJSON() });
    if (url.pathname.endsWith("/zwischenfrage")) await route.fulfill({ json: zwischenfrage });
    else if (url.pathname.endsWith("/antwort")) await route.fulfill({ json: { versuchId: ANTWORT_VERSUCH, punkte: PUNKTE[zwischenfrage.art] ?? [] } });
    else if (url.pathname.endsWith("/bewertung")) await route.fulfill({ json: { ergebnis: "teilweise", wackelig: false } });
    else await route.fulfill({ status: 204 });
  });
  return anfragen;
}

async function sessionStartenUndAntworten(page: Page) {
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
}

/** Ein Aufruf von `Element.prototype.animate`, mitgeschrieben im Browser. */
interface Animationsaufruf {
  klasse: string;
  keyframes: Record<string, string | number>[];
  optionen: Record<string, string | number>;
}

/** Schreibt jeden Aufruf von `Element.prototype.animate` mit, wie bei der Messung im Mockup (Ticket 140). */
async function animationenMitschreiben(page: Page) {
  await page.addInitScript(() => {
    const liste: unknown[] = [];
    (window as unknown as { animationen: unknown[] }).animationen = liste;
    const animate = Object.getOwnPropertyDescriptor(Element.prototype, "animate")?.value as (
      this: Element,
      ...argumente: Parameters<Element["animate"]>
    ) => Animation;
    Element.prototype.animate = function (this: Element, keyframes, optionen) {
      liste.push({ klasse: this.getAttribute("class") ?? this.tagName, keyframes, optionen });
      return animate.call(this, keyframes, optionen);
    };
  });
}

const animationen = (page: Page) => page.evaluate(() => (window as unknown as { animationen: Animationsaufruf[] }).animationen);

/**
 * Hält die Uhr der Seite an, ab dann laufen weder Takt noch Zeitgeber. `pauseAt` verlangt eine Zeit in der Zukunft und
 * springt dorthin. Der Sprung löst jeden fälligen Zeitgeber höchstens einmal aus, die Batterie sinkt also höchstens
 * einen Takt. 10 Sekunden Vorlauf decken die Zeit zwischen Lesen der Uhr und Anhalten auch unter Last.
 */
async function uhrAnhalten(page: Page) {
  const jetzt = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(jetzt + 10_000);
}

const ENERGIEFRAGE = "Während ich nachdenke: Wie viel Energie hast du gerade?";
const fenster = (page: Page) => page.getByRole("dialog", { name: de["pomodoro.titel"] });

/** Verschiebung und Massstab vom grossen Turny im Fenster zu Turnys kleinem Kopf im Timer. */
async function wegZumKopf(page: Page) {
  const kopf = await page.getByRole("button", { name: de["pomodoro.oeffnen"] }).locator("svg").boundingBox();
  const turny = await fenster(page).locator("svg.pomodoro-turny-figur").boundingBox();
  if (!kopf || !turny) throw new Error("Kopf und Turny im Fenster erwartet");
  return { dx: Math.round(kopf.x - turny.x), dy: Math.round(kopf.y - turny.y), massstab: kopf.width / turny.width };
}

test("Energiefrage: Turny fliegt aus dem Timer in sein Fenster und zurück, sobald Turnys Antwort da ist", async ({ person: { page } }) => {
  test.setTimeout(60_000);
  await animationenMitschreiben(page);
  await themaAnlegen(page);
  const anfragen = await abfangen(page, { art: "energie" });
  await sessionStartenUndAntworten(page);

  await expect(fenster(page)).toBeVisible({ timeout: 8_000 });
  await expect(fenster(page).getByText(ENERGIEFRAGE)).toBeVisible();
  expect(anfragen[0]?.pfad).toBe("/zwischenfrage");
  await expect(page.getByRole("dialog", { name: de["zwischenfrage.titel"] })).toHaveCount(0);

  // Öffnen wie im Mockup: das Fenster blendet ein, Turny wächst aus dem Kopf im Timer, sein Körper erscheint ab 30 %.
  await expect.poll(async () => (await animationen(page)).length).toBeGreaterThanOrEqual(3);
  const weg = await wegZumKopf(page);
  const [fensterAuf, flugHin, koerperHin] = await animationen(page);
  expect(fensterAuf).toEqual({
    klasse: "pomodoro-fenster fragt",
    keyframes: [{ opacity: 0, transform: "translate3d(0,-6px,0)" }, { opacity: 1, transform: "none" }],
    optionen: { duration: 220, easing: "ease-out" },
  });
  expect(flugHin).toEqual({
    klasse: "pomodoro-flug",
    keyframes: [
      { transform: `translate3d(${String(weg.dx)}px,${String(weg.dy)}px,0) scale(${String(weg.massstab)})` },
      { transform: "translate3d(0px,0px,0) scale(1)" },
    ],
    optionen: { duration: 520, easing: "cubic-bezier(.22,1.2,.36,1)", fill: "forwards" },
  });
  expect(koerperHin).toEqual({
    klasse: "pomodoro-koerper",
    keyframes: [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }],
    optionen: { duration: 520, fill: "forwards" },
  });
  expect(weg.massstab).toBeCloseTo(20 / 42, 3);

  // Turnys Antwort kommt, ohne Antwort auf die Energiefrage schliesst das Fenster mit dem Rückflug.
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("Genau, das ist die Nachlast.")).toBeVisible({ timeout: 10_000 });
  await expect(fenster(page)).toBeHidden();
  await expect.poll(async () => (await animationen(page)).length).toBeGreaterThanOrEqual(5);
  const [flugZurueck, koerperZurueck] = (await animationen(page)).slice(3);
  expect(flugZurueck).toEqual({
    klasse: "pomodoro-flug",
    keyframes: [
      { transform: "translate3d(0px,0px,0) scale(1)" },
      { transform: `translate3d(${String(weg.dx)}px,${String(weg.dy)}px,0) scale(${String(weg.massstab)})` },
    ],
    optionen: { duration: 380, easing: "cubic-bezier(.55,0,.35,1)", fill: "forwards" },
  });
  expect(koerperZurueck).toEqual({
    klasse: "pomodoro-koerper",
    keyframes: [{ opacity: 1 }, { opacity: 0, offset: 0.6 }, { opacity: 0 }],
    optionen: { duration: 380, fill: "forwards" },
  });
  await expect(page.locator(".pomodoro-flug")).toHaveCount(0);
  expect(anfragen.filter((a) => a.pfad === "/befinden")).toEqual([]);
});

test("Energiefrage: Antippen der Batterie setzt sie und schreibt das Befinden, auch nach der Wartezeit", async ({ person: { page } }) => {
  test.setTimeout(60_000);
  // Die Batterie sinkt mit jeder Sekunde der Uhr. 40 % steht genau auf der Grenze zu "Tief", darum hält der Test die
  // Uhr der Seite an, bevor er tippt (Ticket 163).
  await page.clock.install();
  await themaAnlegen(page);
  let turnyFreigeben = () => {};
  const anfragen = await abfangen(page, { art: "energie" }, new Promise((fertig) => (turnyFreigeben = fertig)));
  await sessionStartenUndAntworten(page);

  await expect(fenster(page).getByText(ENERGIEFRAGE)).toBeVisible({ timeout: 8_000 });
  await uhrAnhalten(page);
  await fenster(page).getByRole("button", { name: "40 %" }).click();
  await expect.poll(() => anfragen.filter((a) => a.pfad === "/befinden").map((a) => a.body)).toEqual([{ energie: 2 }]);
  await expect(fenster(page).getByText(ENERGIEFRAGE)).toHaveCount(0);
  await expect(fenster(page).getByText(de["pomodoro.energie.mittel"])).toBeVisible();
  await page.clock.resume();

  // Beantwortet bleibt das Fenster nach Turnys Antwort offen, wie im Mockup. Auch jetzt schreibt die Batterie das Befinden.
  turnyFreigeben();
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("Genau, das ist die Nachlast.")).toBeVisible({ timeout: 10_000 });
  await expect(fenster(page)).toBeVisible();
  await fenster(page).getByRole("button", { name: "100 %" }).click();
  await expect.poll(() => anfragen.filter((a) => a.pfad === "/befinden").map((a) => a.body)).toEqual([{ energie: 2 }, { energie: 5 }]);
  await expect(fenster(page).getByText(de["pomodoro.energie.voll"])).toBeVisible();
});

test("Karteikarte im Seitenzweig (Ticket 156): Antwort mit Sicherheit, Rückseite, Selbstbewertung, Tippen behält die Karte", async ({
  person: { page },
}) => {
  test.setTimeout(60_000);
  await themaAnlegen(page);
  const karteId = "00000000-0000-4000-8000-0000000000aa";
  const anfragen = await abfangen(page, { art: "karteikarte", karteId, frage: "Was senkt die Nachlast?" });
  await sessionStartenUndAntworten(page);

  const karte = page.getByRole("dialog", { name: de["zwischenfrage.titel"] });
  await expect(karte.getByText("Was senkt die Nachlast?")).toBeVisible({ timeout: 8_000 });
  await karte.getByRole("textbox", { name: de["zwischenfrage.kurze_antwort"] }).fill("Diuretika");
  await expect(karte.getByRole("button", { name: de["zwischenfrage.behalten"] })).toHaveAttribute("aria-pressed", "true");
  // Senden bleibt gesperrt, bis die Person eine Sicherheit wählt.
  const senden = karte.getByRole("button", { name: de["zwischenfrage.senden"] });
  await expect(senden).toBeDisabled();
  await karte.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("70");
  await senden.click();
  await expect(karte.getByText("Vasodilatatoren und Diuretika.")).toBeVisible();
  await karte.getByRole("button", { name: de["wiederholen.ergebnis.teilweise"] }).click();
  await expect(karte.getByText(de["zwischenfrage.seitenzweig"])).toBeVisible();
  await expect(karte.getByText(de["zwischenfrage.ergebnis.teilweise"], { exact: true })).toBeVisible();
  expect(anfragen.find((a) => a.pfad === "/zwischenfrage/antwort")?.body).toEqual({ karteId, text: "Diuretika", sicherheit: 70 });
  expect(anfragen.find((a) => a.pfad === "/zwischenfrage/bewertung")?.body).toEqual({ versuchId: ANTWORT_VERSUCH, ergebnis: "teilweise" });

  // Turnys Antwort kommt, die behaltene Karte bleibt, bis die Person sie schliesst.
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("Genau, das ist die Nachlast.")).toBeVisible({ timeout: 10_000 });
  await expect(gespraech.getByText("Diuretika")).toHaveCount(0);
  await expect(karte.getByText(/schliesst in/)).toHaveCount(0);
  await karte.getByRole("button", { name: de["zwischenfrage.schliessen"] }).click();
  await expect(karte).toBeHidden();
});

test("Abfrage als Zwischenfrage (Ticket 86): Karte mit Wiederholung und Lesezeichen (Ticket 154), die Antwort geht an ihren Versuch", async ({
  person: { page },
}) => {
  test.setTimeout(60_000);
  await themaAnlegen(page);
  const versuchId = "00000000-0000-4000-8000-0000000000bb";
  const anfragen = await abfangen(page, { art: "abfrage", versuchId, frage: "Wogegen pumpt das Herz?", lesezeichen: false });
  // Das Lesezeichen: Setzen gelingt, das Zurücknehmen will erst eine Bestätigung, weil die Karte schon wiederholt ist.
  const lesezeichen: string[] = [];
  await page.route("**/api/versuche/*/lesezeichen*", async (route) => {
    const url = new URL(route.request().url());
    lesezeichen.push(`${route.request().method()} ${url.pathname}${url.search}`);
    if (route.request().method() === "POST") await route.fulfill({ status: 201, body: "" });
    else if (url.search === "") await route.fulfill({ status: 409, json: { code: "geaendert" } });
    else await route.fulfill({ status: 204, body: "" });
  });
  await sessionStartenUndAntworten(page);

  const karte = page.getByRole("dialog", { name: de["zwischenfrage.titel"] });
  await expect(karte.getByText(de["zwischenfrage.abfrage"])).toBeVisible({ timeout: 8_000 });
  await expect(karte.getByText("Wogegen pumpt das Herz?")).toBeVisible();
  const zeichen = karte.getByRole("button", { name: de["lesezeichen.setzen"] });
  await zeichen.click();
  await expect(zeichen).toHaveAttribute("aria-pressed", "true");
  // Ticket 503: Die Session hat ein Thema, also kein Hinweis.
  await expect(karte.getByRole("button", { name: de["lesezeichen.zuordnen"] })).toHaveCount(0);
  await zeichen.click();
  await expect(karte.getByText(de["lesezeichen.zuruecknehmen_frage"])).toBeVisible();
  await expect(zeichen).toHaveAttribute("aria-pressed", "true");
  await karte.getByRole("button", { name: de["speichern.zuruecknehmen_ja"] }).click();
  await expect(zeichen).toHaveAttribute("aria-pressed", "false");
  expect(lesezeichen).toEqual([
    `POST /api/versuche/${versuchId}/lesezeichen`,
    `DELETE /api/versuche/${versuchId}/lesezeichen`,
    `DELETE /api/versuche/${versuchId}/lesezeichen?bestaetigt=1`,
  ]);
  // Ticket 156: "Weiss nicht" sendet sofort, danach hakt die Person die Bewertungspunkte ab, die ihre Antwort traf.
  await karte.getByRole("textbox", { name: de["zwischenfrage.kurze_antwort"] }).fill("Gegen die Nachlast");
  await karte.getByRole("button", { name: de["schritt.weiss_nicht"] }).click();
  await karte.getByRole("checkbox", { name: "nennt den Gefässwiderstand" }).check();
  await karte.getByRole("button", { name: de["zwischenfrage.bewerten"] }).click();
  await expect(karte.getByText(de["zwischenfrage.ergebnis.teilweise"], { exact: true })).toBeVisible();
  expect(anfragen.find((a) => a.pfad === "/zwischenfrage/antwort")?.body).toEqual({ versuchId, text: "Gegen die Nachlast", sicherheit: null });
  expect(anfragen.find((a) => a.pfad === "/zwischenfrage/bewertung")?.body).toEqual({ versuchId: ANTWORT_VERSUCH, abgehakt: [1] });
});

test("Abruf während der Planerstellung (Ticket 356): keine Zwischenfrage bis zum Vormerken, danach die Karteikarte", async ({
  person: { page },
}) => {
  test.setTimeout(60_000);
  await themaAnlegen(page);
  const anfragen = await abfangen(page, { art: "karteikarte", karteId: "00000000-0000-4000-8000-0000000000ab", frage: "Was senkt die Nachlast?" });
  // Der Plan kommt in diesem Test nie: Die Person wartet die ganze Zeit auf ihn.
  await page.route("**/api/sessions/*/plan", () => undefined);
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();

  await expect(page.getByText(de["abruf.frage"].replace("{thema}", "Herzinsuffizienz"))).toBeVisible();
  // Länger als die Wartezeit der Zwischenfrage von 5 Sekunden: Es kommt weder Karteikarte noch Energiefrage.
  await page.waitForTimeout(6_500);
  expect(anfragen).toEqual([]);
  const karte = page.getByRole("dialog", { name: de["zwischenfrage.titel"] });
  await expect(karte).toHaveCount(0);

  await page.getByRole("textbox", { name: de["schritt.eingabe"] }).fill(ANTWORT);
  // Ticket 511: Die Tasten springen von Stufe zu Stufe, ein Klick bei 12 % der Schiene wählt 10 %.
  const regler = page.getByRole("slider", { name: de["schritt.sicherheit"] });
  await regler.press("ArrowRight");
  await expect(regler).toHaveValue("70");
  const breite = (await regler.boundingBox())?.width ?? 0;
  await regler.click({ position: { x: breite * 0.12, y: 10 } });
  await expect(regler).toHaveValue("10");
  await page.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(page.getByText(de["abruf.vorgemerkt"])).toBeVisible();
  await expect(karte.getByText("Was senkt die Nachlast?")).toBeVisible({ timeout: 8_000 });
});

/** Ticket 366: startet eine neue Session bis zur festen Frage des Abrufs während der Planerstellung. */
async function abrufStarten(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText(de["abruf.frage"].replace("{thema}", "Herzinsuffizienz"))).toBeVisible();
}

test("Abruf während der Planerstellung (Ticket 366): Wer etwas begonnen hat, behält die feste Frage, auch mit leerem Feld", async ({
  person: { page },
}) => {
  await themaAnlegen(page);
  await abfangen(page, { art: "karteikarte", karteId: "00000000-0000-4000-8000-0000000000ab", frage: "Was senkt die Nachlast?" });
  let planFreigeben = () => {};
  const planDarf = new Promise<void>((fertig) => {
    planFreigeben = fertig;
  });
  await page.route("**/api/sessions/*/plan", async (route) => {
    await planDarf;
    await route.fallback();
  });
  await abrufStarten(page);

  // Die Person tippt, löscht wieder und denkt nach. Dann wird der Plan fertig.
  const feld = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  await feld.fill(ANTWORT);
  await feld.fill("");
  planFreigeben();
  await expect(page.getByText(de["abruf.plan_bereit"])).toBeVisible();
  await expect(page.getByText(de["abruf.frage"].replace("{thema}", "Herzinsuffizienz"))).toBeVisible();
  await expect(page.getByText(FRAGE)).toHaveCount(0);
});

test("Abruf während der Planerstellung (Ticket 406): Senden bleibt gesperrt, bis eine Sicherheit gewählt ist", async ({
  person: { page },
}) => {
  await themaAnlegen(page);
  await abfangen(page, { art: "karteikarte", karteId: "00000000-0000-4000-8000-0000000000ab", frage: "Was senkt die Nachlast?" });
  await page.route("**/api/sessions/*/plan", () => undefined);
  await abrufStarten(page);
  await page.getByRole("textbox", { name: de["schritt.eingabe"] }).fill(ANTWORT);
  const senden = page.getByRole("button", { name: de["schritt.senden"] });
  await expect(senden).toBeDisabled();
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await expect(senden).toBeEnabled();
  await senden.click();
  await expect(page.getByText(de["abruf.vorgemerkt"])).toBeVisible();
});

test("Abruf während der Planerstellung (Ticket 412): Enter ohne Sicherheit zeigt den Hinweis beim Regler", async ({
  person: { page },
}) => {
  await themaAnlegen(page);
  await abfangen(page, { art: "karteikarte", karteId: "00000000-0000-4000-8000-0000000000ab", frage: "Was senkt die Nachlast?" });
  await page.route("**/api/sessions/*/plan", () => undefined);
  await abrufStarten(page);
  const feld = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  const hinweis = page.getByText(de["schritt.sicherheit_hinweis"], { exact: true });
  await feld.press("Enter");
  await expect(hinweis).toHaveCount(0);
  await feld.fill(ANTWORT);
  await expect(page.getByRole("button", { name: de["schritt.senden"] })).toHaveAttribute("title", de["schritt.sicherheit_hinweis"]);
  await feld.press("Enter");
  await expect(hinweis).toBeVisible();
  await expect(feld).toHaveValue(ANTWORT);
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await expect(hinweis).toHaveCount(0);
  await feld.press("Enter");
  await expect(page.getByText(de["abruf.vorgemerkt"])).toBeVisible();
});

test("Abruf während der Planerstellung (Tickets 366 und 504): Die vorgemerkte Antwort übersteht ein Neuladen, samt Stift und eingefügtem Bild", async ({
  person: { page },
}) => {
  await themaAnlegen(page);
  await abfangen(page, { art: "karteikarte", karteId: "00000000-0000-4000-8000-0000000000ab", frage: "Was senkt die Nachlast?" });
  // Der Plan kommt in diesem Test nie.
  await page.route("**/api/sessions/*/plan", () => undefined);
  await abrufStarten(page);
  const feld = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  await feld.fill(ANTWORT);
  // Ticket 504: ein Bild mit Strg + V, wie im Gespräch.
  await feld.evaluate((ziel, bild) => {
    const daten = new DataTransfer();
    daten.items.add(new File([Uint8Array.from(atob(bild), (z) => z.charCodeAt(0))], "image.png", { type: "image/png" }));
    ziel.dispatchEvent(new ClipboardEvent("paste", { clipboardData: daten, bubbles: true, cancelable: true }));
  }, Buffer.from(pngBauen(400, 300)).toString("base64"));
  await expect(page.getByRole("group", { name: de["bild.karte"] })).toBeVisible();
  // Ticket 505: Auch das Foto vom Handy steht hier zur Wahl. Den ganzen Weg prüft foto-vom-handy.spec.ts.
  await page.getByRole("button", { name: de["handyfoto.titel"] }).click();
  await expect(page.getByRole("img", { name: de["handyfoto.qr"] })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: de["handyfoto.titel"] })).toBeHidden();
  const gespeichert = page.waitForResponse((r) => r.url().endsWith("/abruf") && r.request().method() === "PUT");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await page.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(page.getByText(de["abruf.vorgemerkt"])).toBeVisible();
  expect((await gespeichert).status()).toBe(204);

  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Herzinsuffizienz", exact: true }).click();
  await imThemaGross(page, "sessions");
  await page.getByRole("region", { name: de["thema.sessions"] }).getByRole("button", { name: de["thema.fortsetzen"] }).click();
  await expect(page.getByText(de["abruf.vorgemerkt"])).toBeVisible();
  await expect(page.getByText(ANTWORT)).toBeVisible();
  await expect.poll(() => page.getByRole("img", { name: de["skizze.bild"] }).evaluate((b: HTMLImageElement) => b.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: de["abruf.bearbeiten"] })).toBeVisible();
});
