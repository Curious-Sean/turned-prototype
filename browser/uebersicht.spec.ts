import type { Locator, Page } from "@playwright/test";
import { profilSchema, sessionSchema, themenUebersichtSchema, type Kartenthema, type Lernsuche, type Themenkarte, type Weitermachen, type WiederholenAuswahl, type WiederholSessionEintrag } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, sessionstatusSetzen, test, themaVorbereiten, listeVergroessern } from "./fixtures";

// Ticket 241: die Übersicht wie im Mockup. Kästen im Raster, Weitermachen und Themen als Karten.

/** Ticket 258: Bilder der Lernsuche, nur wenn `TURNED_BILDER_258` gesetzt ist. */
const BILDER_258 = process.env.TURNED_BILDER_258 ?? "browser/ergebnisse/bilder-258";

/** Ticket 289: Bilder des Suchfelds, nur wenn `TURNED_BILDER_289` gesetzt ist. */
const BILDER_289 = process.env.TURNED_BILDER_289 ?? "browser/ergebnisse/bilder-289";

const kasten = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** Die acht Themen des Mockups mit ihren Ständen, dazu zwei offene Sessions. Nur für das Aussehen, ohne Datenbank. */
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;
const ACHT: Themenkarte[] = [
  { id: ID(1), name: "Hirnnerven", staende: { unaided: 3, selbst: 1, hinted: 2, told: 1, wrong: 1, open: 4 }, lernzeitFaktor: null },
  { id: ID(2), name: "Herzinsuffizienz", staende: { unaided: 5, hinted: 1, open: 2 }, lernzeitFaktor: null },
  { id: ID(3), name: "Säure-Basen-Haushalt", staende: { unaided_now: 2, told: 2, wrong: 2, open: 6 }, lernzeitFaktor: null },
  { id: ID(4), name: "Zivilprozessrecht: Zuständigkeit und Rechtshängigkeit der Klage", staende: { open: 9 }, lernzeitFaktor: null },
  { id: ID(5), name: "Statistik", staende: { unaided: 4, selbst: 2 }, lernzeitFaktor: null },
  { id: ID(6), name: "Französisch B2", staende: {}, lernzeitFaktor: null },
  { id: ID(7), name: "Thermodynamik", staende: { hinted: 3, open: 1 }, lernzeitFaktor: null },
  { id: ID(8), name: "Makroökonomie", staende: { unaided: 1, wrong: 1, open: 10 }, lernzeitFaktor: null },
];
const OFFEN: Weitermachen = [
  { id: ID(1), themaId: ID(1), name: "Hirnnerven III, IV und VI: Augenmuskeln", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 2, schritte: 6 },
  { id: ID(2), themaId: ID(2), name: "Herzinsuffizienz verstehen", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 3, schritte: 4 },
];

async function fuellen(page: Page, themen: Themenkarte[], sessions: Weitermachen, xp: number) {
  const profil = profilSchema.parse(await (await page.request.get("/api/profil")).json());
  await page.route("**/api/profil", async (route) => {
    if (route.request().method() === "GET") await route.fulfill({ json: { ...profil, streak: 12, xpGesamt: xp } });
    else await route.fallback();
  });
  await page.route("**/api/themenkarten", (route) => route.fulfill({ json: themen }));
  await page.route("**/api/weitermachen", (route) => route.fulfill({ json: sessions }));
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
}

const AUSWAHL: WiederholenAuswahl = {
  karten: [
    {
      id: ID(4), lernzielId: ID(5), themaId: ID(6), thema: "Kardiologie", kurznummer: "L1", frage: "Was ist die Vorlast?", antwort: "Die Füllung",
      stand: "hinted", prioritaet: "normal", unklar: false, gesperrt: false, booster: false, faellig: "2026-12-20T08:00:00.000Z",
    },
  ],
  gesamt: 1,
  grenze: null,
  durchgang: [ID(4)],
  sets: [],
};

/** Ticket 456: Bilder für den Nutzer, nur wenn `TURNED_BILDER_456` gesetzt ist. */
const BILDER_456 = process.env.TURNED_BILDER_456 ?? "browser/ergebnisse/bilder-456";

const start = (page: Page) => kasten(page, de["start.weitermachen"]);

async function kanten(ort: Locator) {
  const b = await ort.boundingBox();
  if (!b) throw new Error("Stelle fehlt");
  return { links: Math.round(b.x), rechts: Math.round(b.x + b.width) };
}

/** Fotografiert bei 1280 und 390 px. Am Handy läuft nichts seitlich aus dem Bild. */
async function bilder(page: Page, name: string) {
  for (const breite of [390, 1280]) {
    await page.setViewportSize({ width: breite, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);
    await page.screenshot({ path: `${BILDER_456}/${name}-${String(breite)}.png`, fullPage: true });
  }
}

const VIELE: Weitermachen = [
  { id: ID(1), themaId: null, name: "Herzzeitvolumen", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 2, schritte: 3 },
  { id: ID(2), themaId: null, name: "Säure-Basen-Haushalt", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 1, schritte: 3 },
  { id: ID(3), themaId: null, name: "Schlafapnoe", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 0, schritte: 2 },
  { id: ID(4), themaId: null, name: "Hirnnerven III, IV und VI: Augenmuskeln", tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z", schritteErledigt: 0, schritte: 2 },
];

test("die Suche ist so breit wie der Startkasten, auch wenn Termine und Todos ausgeblendet sind, mit 123456 XP überlappt nichts", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fuellen(page, ACHT, OFFEN, 123456);
  const suche = page.locator(".lernfeld-zeile");
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText("Hirnnerven III, IV und VI: Augenmuskeln");
  expect(await kanten(suche)).toEqual(await kanten(start(page)));
  expect(await kanten(kasten(page, de["start.themen"]))).toEqual(await kanten(start(page)));
  // Streak und "Gemeinsam lernen" stehen über der Spalte mit den Terminen.
  const termine = await kanten(kasten(page, de["termine.titel"]));
  const streak = await kanten(page.getByRole("button", { name: de["profil.oeffnen"] }));
  const gemeinsam = await kanten(page.getByRole("button", { name: de["gemeinsam.oeffnen"] }));
  expect(streak.links).toBeGreaterThanOrEqual(termine.links);
  expect(gemeinsam.rechts).toBeLessThanOrEqual(termine.rechts);
  await bilder(page, "acht-themen");

  await page.getByRole("button", { name: de["start.kaesten"] }).click();
  await page.getByRole("checkbox", { name: de["termine.titel"] }).uncheck();
  await page.getByRole("checkbox", { name: de["leiste.inhalte.todos"] }).uncheck();
  await expect(kasten(page, de["termine.titel"])).toBeHidden();
  expect(await kanten(suche)).toEqual(await kanten(start(page)));
});

test("ganz neu: ein Knopf zum Beginnen, keine leeren Kästen", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText(de["start.erste_titel"]);
  await expect(page.getByRole("region")).toHaveCount(1);
  expect(await kanten(page.locator(".lernfeld-zeile"))).toEqual(await kanten(start(page)));
  await bilder(page, "neu");
  await start(page).getByRole("button").click();
  await expect(page.getByRole("dialog", { name: de["neue_session.titel"] })).toBeVisible();
});

/** Ticket 482: vier Themen mit fälligen Karten. Eines hat keine Prüfung, der Fokus "Prüfung" blendet es aus. */
const TAG = 86_400_000;
const VOR = (tage: number) => new Date(Date.now() - tage * TAG).toISOString();
const deck = (n: number, thema: string, tage: number, zweck: "pruefung" | null = "pruefung", anzahl = 2): Kartenthema => ({
  themaId: ID(n), thema, session: null, zweck, pruefungInTagen: zweck ? 10 : null, zuletzt: VOR(tage + 1),
  stapel: [{ prioritaet: "normal", geprueft: true, anzahl, faelligSeit: VOR(tage), erstelltAm: VOR(tage) }],
});
const DECKS = [deck(1, "Atmung", 5), deck(2, "Zivilprozessrecht: Zuständigkeit, Rechtshängigkeit und Rechtskraft der Klage im ordentlichen Verfahren", 4), deck(3, "Kreislauf", 3.5), deck(4, "Freies Lesen", 9, null)];
const NACHERZAEHLUNG: WiederholSessionEintrag = {
  id: ID(9), name: "Reizleitung", themaId: ID(3), thema: "Kreislauf", datum: "2026-12-10", angelegtAm: VOR(9), abgeschlossenAm: VOR(8), faellig: VOR(6), schritte: ["A"],
  nacherzaehlungOffen: false, tiefe: "standard", zweck: "pruefung", pruefungInTagen: 10, zuletztNacherzaehlt: null,
};
const MIT_ZWECK = VIELE.map((s, i): Weitermachen[number] => ({ ...s, zweck: "pruefung", pruefungInTagen: 10, zuletztGelernt: VOR(i) }));

/** Füllt die Übersicht mit Sessions, einer Nacherzählung und Karten. Gibt die Anfragen nach Karten zurück, als `themen` je Start. */
async function listeFuellen(page: Page, daten: { sessions?: Weitermachen; nacherzaehlungen?: WiederholSessionEintrag[]; karten?: Kartenthema[] }) {
  const gestartet: (string | null)[] = [];
  await page.route("**/api/wiederholen/themen", (route) => route.fulfill({ json: daten.karten ?? [] }));
  await page.route("**/api/wiederholen/sessions", (route) => route.fulfill({ json: daten.nacherzaehlungen ?? [] }));
  await page.route(/\/api\/wiederholen\?/, (route) => {
    gestartet.push(new URL(route.request().url()).searchParams.get("themen"));
    return route.fulfill({ json: AUSWAHL });
  });
  await fuellen(page, ACHT.slice(0, 2), daten.sessions ?? [], 140);
  return gestartet;
}

/** Bilder der Liste für Ticket 482, je Breite das Fenster und der Startkasten allein. */
const BILDER_482 = process.env.TURNED_BILDER_482 ?? "browser/ergebnisse/bilder-482";
async function bilderListe(page: Page, name: string) {
  for (const breite of [390, 1280]) {
    await page.setViewportSize({ width: breite, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);
    await start(page).screenshot({ path: `${BILDER_482}/${name}-${String(breite)}.png` });
  }
}

// Ticket 569: Das Plus steht nur am gewählten Reiter und öffnet, was zu ihm passt. Bilder nur, wenn `TURNED_BILDER_569` gesetzt ist.
const BILDER_569 = process.env.TURNED_BILDER_569;
test("das Plus wandert mit dem Reiter, am Reiter Alles öffnet es ein Menü, in der grossen Ansicht ersetzt es die Links", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await listeFuellen(page, { sessions: MIT_ZWECK, karten: DECKS });
  const reiter = start(page).getByRole("group", { name: de["start.liste.reiter"] });
  const plus = start(page).locator(".reiter-plus");
  const knopf = (name: string) => start(page).getByRole("button", { name, exact: true });
  const menue = page.getByRole("menu", { name: de["start.liste.neu"] });

  await expect(plus).toHaveCount(1);
  await expect(start(page).locator(".start-neue-session")).toHaveCount(0);
  // Am Reiter Alles ein Menü, per Tastatur geöffnet und mit Escape geschlossen.
  await knopf(de["start.liste.neu"]).focus();
  await page.keyboard.press("Enter");
  await expect(menue.getByRole("menuitem")).toHaveText([de["kopf.neu.session"], de["karten.erstellen"]]);
  if (BILDER_569) await page.screenshot({ path: `${BILDER_569}/menue-1280.png` });
  await page.keyboard.press("Escape");
  await expect(menue).toBeHidden();

  await reiter.getByRole("button", { name: new RegExp(`^${de["wiederholen.art.karten"]}\\s*\\d`) }).click();
  await expect(plus).toHaveCount(1);
  await knopf(de["karten.erstellen"]).click();
  const erstellen = page.getByRole("dialog", { name: de["karten.erstellen"] });
  await erstellen.getByRole("button", { name: "Abbrechen" }).click();
  await expect(erstellen).toBeHidden();

  await reiter.getByRole("button", { name: new RegExp(`^${de["wiederholen.art.sessions"]}\\s*\\d`) }).click();
  await expect(plus).toHaveCount(1);
  await knopf(de["kopf.neu.session"]).click();
  const session = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await expect(session).toBeVisible();
  await session.getByRole("button", { name: de["neue_session.schliessen"] }).click();
  await expect(session).toBeHidden();

  // Bei 390 px passt die Zeile der Reiter samt Plus ohne seitliches Schieben.
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const zeile = await start(page).locator(".liste-reiter").boundingBox();
  const kasten = await start(page).boundingBox();
  expect((zeile?.x ?? 0) + (zeile?.width ?? 999)).toBeLessThanOrEqual((kasten?.x ?? 0) + (kasten?.width ?? 0));
  if (BILDER_569) await start(page).screenshot({ path: `${BILDER_569}/sessions-390.png` });

  await page.setViewportSize({ width: 1280, height: 900 });
  const gross = await listeVergroessern(page);
  await expect(gross.locator(".reiter-plus")).toHaveCount(1);
  await expect(gross.locator(".start-neue-session, .start-neue-karte")).toHaveCount(0);
  if (BILDER_569) await page.screenshot({ path: `${BILDER_569}/gross-1280.png` });
});

test("Reiter, Filter und Lernphase gelten für die ganze Liste, die Wahl bleibt nach dem Neuladen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await listeFuellen(page, { sessions: MIT_ZWECK, nacherzaehlungen: [NACHERZAEHLUNG], karten: DECKS });
  const zeilen = start(page).getByRole("listitem");
  const reiter = start(page).getByRole("group", { name: de["start.liste.reiter"] }).locator("button[aria-pressed]");
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText("Herzzeitvolumen");
  // Vorgewählt ist Aktiv: ohne Fokus, am längsten fällig zuerst. Die grosse Session zählt nicht mit.
  await expect(reiter).toHaveText(["Alles8", "Sessions4", "Karten4"]);
  await expect(zeilen).toHaveText([/Freies Lesen/, /Reizleitung/, /Atmung/, /Zivilprozessrecht/, /Kreislauf/, /Hirnnerven/, /Schlafapnoe/, /Säure-Basen/]);
  await bilderListe(page, "mitten-alles");

  await start(page).getByRole("button", { name: de["start.liste.filtern"] }).click();
  await start(page).getByRole("group", { name: de["start.liste.eintraege"] }).getByRole("button", { name: "3" }).click();
  await start(page).getByRole("group", { name: de["wiederholen.fokus"] }).getByRole("button", { name: de["wiederholen.fokus.pruefung"] }).click();
  await expect(reiter).toHaveText(["Alles7", "Sessions4", "Karten3"]);
  await expect(zeilen).toHaveText([/Reizleitung/, /Atmung/, /Zivilprozessrecht/]);
  await bilderListe(page, "mitten-filter");
  await start(page).getByRole("button", { name: de["start.liste.sortieren"] }).click();
  await bilderListe(page, "mitten-sortieren");
  await start(page).getByRole("button", { name: de["start.liste.sortieren"] }).click();
  await start(page).getByRole("button", { name: de["start.liste.mehr"].replace("{anzahl}", "4") }).click();
  await start(page).getByRole("button", { name: de["start.liste.ausgeblendet"].replace("{anzahl}", "1") }).click();
  await expect(zeilen).toHaveCount(8);
  await expect(zeilen.last()).toContainText("Freies Lesen");
  await bilderListe(page, "mitten-aufgeklappt");
  await reiter.nth(1).click();
  await expect(zeilen).toHaveText([/Reizleitung/, /Hirnnerven/, /Schlafapnoe/]);

  await page.reload();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(reiter).toHaveText(["Alles7", "Sessions4", "Karten3"]);
  await expect(zeilen).toHaveCount(3);
  const phase = start(page).getByRole("button", { name: de["lernphase.angepasst"].replace("{name}", "Aktiv") });
  await phase.click();
  await bilderListe(page, "mitten-lernphase");
  await page.setViewportSize({ width: 1280, height: 900 });
  await start(page).getByRole("button", { name: /^Langzeitpflege/ }).click();
  await expect(start(page).getByRole("button", { name: "Langzeitpflege", exact: true }).first()).toBeVisible();
  await expect(zeilen).toHaveCount(8);
});

/** Ticket 491: Bilder der Reihenfolge, nur wenn `TURNED_BILDER_491` gesetzt ist. */
const BILDER_491 = process.env.TURNED_BILDER_491 ?? "browser/ergebnisse/bilder-491";

test("neue Karten stehen in der Liste, „Zuletzt erstellt“ stellt sie nach vorn, das „i“ erklärt die Reihenfolgen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  const neu: Kartenthema = { ...deck(5, "Eigene Karten", 1), zuletzt: null, stapel: [{ prioritaet: "normal", geprueft: false, anzahl: 3, faelligSeit: VOR(1), erstelltAm: VOR(1) }] };
  await listeFuellen(page, { sessions: MIT_ZWECK, karten: [...DECKS.slice(0, 2), neu] });
  const zeilen = start(page).getByRole("listitem");
  await expect(zeilen.filter({ hasText: "Eigene Karten" })).toHaveCount(1);
  await start(page).getByRole("button", { name: de["start.liste.sortieren"] }).click();
  await start(page).getByRole("button", { name: de["wiederholen.folge.erstellt"], exact: true }).click();
  await expect(zeilen.first()).toContainText("Eigene Karten");
  await expect(zeilen.first()).toContainText(de["start.liste.erstellt_gestern"]);

  const info = (ort: Page | Locator) => ort.getByRole("button", { name: de["wiederholen.folge.info"] });
  const tipp = page.getByRole("tooltip");
  const ganzImBild = async (name: string, ort: Page | Locator = page) => {
    for (const breite of [390, 1280]) {
      await page.setViewportSize({ width: breite, height: 900 });
      await info(ort).blur();
      await page.mouse.move(0, 0);
      await expect(tipp).toBeHidden();
      await info(ort).focus();
      await expect(tipp).toContainText(de["wiederholen.folge.erstellt_hilfe"]);
      // Kein Rahmen schneidet die Erklärung ab: an ihren Ecken liegt sie selbst.
      expect(
        await tipp.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return [[r.left + 6, r.top + 6], [r.right - 6, r.top + 6], [r.left + 6, r.bottom - 6], [r.right - 6, r.bottom - 6]].every(([x, y]) => e.contains(document.elementFromPoint(x ?? 0, y ?? 0)));
        }),
      ).toBe(true);
      await page.screenshot({ path: `${BILDER_491}/${name}-${String(breite)}.png` });
    }
  };
  await ganzImBild("uebersicht");
  await page.keyboard.press("Escape");
  await expect(tipp).toBeHidden();
  await info(page).hover();
  await expect(tipp).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tipp).toBeHidden();

  const gross = await listeVergroessern(page);
  await gross.getByRole("button", { name: de["start.liste.sortieren"] }).click();
  await ganzImBild("grosse-ansicht");

  await page.keyboard.press("Escape");
  await (await leisteOeffnen(page)).getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_lernen"], exact: true }).click();
  await fenster.getByRole("button", { name: new RegExp(`^${de.vorlagen}`) }).click();
  await fenster.getByRole("button", { name: de["vorlagen.neu"], exact: true }).click();
  await ganzImBild("vorlage", fenster);
});

test("Themen auswählen: über das Kartensymbol und über „Mehrere auswählen“, es starten genau diese Karten", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  const gestartet = await listeFuellen(page, { sessions: MIT_ZWECK, nacherzaehlungen: [NACHERZAEHLUNG], karten: DECKS });
  const symbol = (name: string) => start(page).getByRole("button", { name: new RegExp(`^${name}.*(${de["start.liste.auswaehlen"]}|${de["start.liste.abwaehlen"]})$`) });
  const wiederholen = (name: string) => start(page).getByRole("button", { name: `${de["start.liste.wiederholen"]}: ${name}`, exact: true });

  await symbol("Atmung").hover();
  await bilderListe(page, "hover");
  await symbol("Atmung").click();
  await expect(symbol("Atmung")).toHaveAttribute("aria-pressed", "true");
  // Während der Auswahl steht nur noch ein Knopf da, der für die Auswahl.
  await expect(start(page).getByRole("listitem").getByRole("button", { name: /:/ }).filter({ hasText: de["start.liste.wiederholen"] })).toHaveCount(0);
  await bilderListe(page, "auswahl-eines");
  await wiederholen("Atmung").click();
  await expect(page.getByText("Was ist die Vorlast?")).toBeVisible();
  expect(gestartet).toEqual([ID(1)]);

  await page.reload();
  await page.setViewportSize({ width: 1280, height: 900 });
  await start(page).getByRole("button", { name: new RegExp(`^${de["wiederholen.art.karten"]}\\s*\\d`) }).click();
  await expect(wiederholen(de["start.liste.alle_themen"])).toBeVisible();
  await bilderListe(page, "karten");
  await start(page).getByRole("button", { name: de["start.liste.mehrere"] }).click();
  await symbol("Atmung").click();
  await symbol("Zivilprozessrecht").click();
  await bilderListe(page, "auswahl-mehrere");
  await start(page).getByRole("button", { name: de["start.liste.fertig"] }).click();
  await expect(symbol("Atmung")).toHaveAttribute("aria-pressed", "false");
  await symbol("Kreislauf").click();
  await symbol("Atmung").click();
  await wiederholen(de["start.liste.themen"].replace("{anzahl}", "2")).click();
  await expect(page.getByText("Was ist die Vorlast?")).toBeVisible();
  expect(gestartet.at(-1)?.split(",").sort()).toEqual([ID(1), ID(3)]);
});

test("ohne Karten stehen keine Reiter, ohne Offenes nur der Weg zur grossen Ansicht", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await listeFuellen(page, { sessions: MIT_ZWECK, nacherzaehlungen: [NACHERZAEHLUNG] });
  await expect(start(page).getByRole("heading", { level: 3 })).toHaveText(de["wiederholen.art.sessions"]);
  await expect(start(page).getByRole("group", { name: de["start.liste.reiter"] })).toHaveCount(0);
  await start(page).getByRole("button", { name: de["start.liste.filtern"] }).click();
  await bilderListe(page, "ohne-karten");

  await listeFuellen(page, {});
  await expect(start(page).getByRole("heading", { level: 2 })).toBeVisible();
  await expect(start(page).getByRole("button", { name: de["start.liste.filtern"] })).toHaveCount(0);
  await expect(start(page).getByRole("button", { name: de["leiste.suche.gross"] })).toHaveCount(0);

  // Ticket 498: Nichts ist fällig, aber eine Nacherzählung kommt später. Sie lässt sich schon jetzt beginnen.
  await listeFuellen(page, { nacherzaehlungen: [{ ...NACHERZAEHLUNG, faellig: VOR(-14), zuletztNacherzaehlt: VOR(2) }] });
  await expect(start(page).getByRole("heading", { level: 3 })).toHaveText(de["grosse_liste.titel"]);
  await expect(start(page).getByRole("button", { name: de["start.liste.filtern"] })).toHaveCount(0);
  await bilderListe(page, "fertig");
  const gross = await listeVergroessern(page);
  await expect(gross.getByRole("list", { name: de["grosse_liste.spaeter"] }).getByRole("listitem")).toHaveText([/Reizleitung/]);
  await gross.getByRole("button", { name: `${de["start.nacherzaehlen"]}: Reizleitung` }).click();
  await expect(page.getByText(/^Was weisst du noch über „/)).toBeVisible();
});

test("Play öffnet die angefangene Session", async ({ person: { page } }) => {
  const antwort = await page.request.post("/api/sessions", {
    headers: { origin: new URL(page.url()).origin },
    data: { themaId: null, schwerpunkt: "Herzinsuffizienz verstehen", dokumentIds: [] },
  });
  const { id } = sessionSchema.parse(await antwort.json());
  await sessionstatusSetzen(id, "unterbrochen");
  await page.reload();
  await start(page).getByRole("button", { name: de["start.fortsetzen_name"].replace("{name}", "Herzinsuffizienz verstehen") }).click();
  await expect(page.getByRole("heading", { name: "Herzinsuffizienz verstehen", level: 1 })).toBeVisible();
});

test("ohne angefangene Session stehen die Karten gross, vor der ersten Session immer diese, danach das Thema mit naher Prüfung", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  const themaId = themenUebersichtSchema.parse(await (await page.request.get("/api/themen")).json()).themen[0]?.id ?? "";
  // Ticket 778: Nur ein Thema, mit und ohne Prüfung steht dasselbe da.
  const ersteSession = async () => {
    await expect(start(page).getByRole("heading", { level: 2 })).toHaveText(de["start.erste_titel"]);
    await expect(start(page)).toContainText(de["start.erste_mit_thema"]);
  };
  await ersteSession();
  await expect(start(page).getByRole("button", { name: de["kopf.neu.session"] })).toHaveCount(1);
  await bilder(page, "nur-thema");

  const morgen = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
  const termin = await page.request.post("/api/termine", {
    headers: { origin: new URL(page.url()).origin },
    data: { themaId, name: "Prüfung Kardiologie", art: "pruefung", datum: morgen },
  });
  expect(termin.ok()).toBe(true);
  await fuellen(page, [{ id: themaId, name: "Kardiologie", staende: { unaided: 5, hinted: 2 }, lernzeitFaktor: null }], [], 185);
  await ersteSession();
  await expect(start(page).getByRole("button", { name: de["kopf.neu.session"] })).toHaveCount(1);
  await bilder(page, "nur-thema-mit-pruefung");
  await page.getByRole("button", { name: /^Kardiologie/ }).last().click();
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText(de["start.erste_titel"]);
  await bilder(page, "themenseite-mit-pruefung");

  // Eine laufende Session fehlt unter "Weitermachen", zählt aber als gestartet. Abgeschlossen ebenso.
  const gestartet = await page.request.post("/api/sessions", {
    headers: { origin: new URL(page.url()).origin },
    data: { themaId: null, schwerpunkt: "Vorlast", dokumentIds: [] },
  });
  expect(gestartet.ok()).toBe(true);
  await page.reload();
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText("Session zu Kardiologie");
  await sessionstatusSetzen(sessionSchema.parse(await gestartet.json()).id, "abgeschlossen");
  // Die fällige Nacherzählung stünde in der Liste, hier geht es um den Stand ohne offene Zeilen.
  await page.route("**/api/wiederholen/sessions", (route) => route.fulfill({ json: [{ ...NACHERZAEHLUNG, faellig: VOR(-14), zuletztNacherzaehlt: VOR(2) }] }));
  await page.reload();
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText("Session zu Kardiologie");
  await expect(start(page)).toContainText("2 Lernziele noch nicht sicher");
  await expect(start(page)).toContainText(de["start.nichts_offen"]);
  await bilder(page, "fertig");
  await start(page).getByRole("button", { name: de["start.session_beginnen"].replace("{name}", "Kardiologie") }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await expect(dialog.getByText("Kardiologie").first()).toBeAttached();

  await listeFuellen(page, { karten: [deck(1, "Kardiologie", 2, "pruefung", 1)] });
  await expect(start(page).getByRole("heading", { level: 2 })).toHaveText(de["start.karte_wiederholen"]);
  await bilder(page, "karten");
  await start(page).getByRole("button", { name: de["start.karte_wiederholen"], exact: true }).click();
  await expect(page.getByText("Was ist die Vorlast?")).toBeVisible();
});

/** Ticket 494: Bilder der Hinweise, nur wenn `TURNED_BILDER_494` gesetzt ist. */
const BILDER_494 = process.env.TURNED_BILDER_494 ?? "browser/ergebnisse/bilder-494";

/** Schaltet die Hinweise ein, die die Fixture ausschaltet. `gesehen`: Hinweise, die schon weg sind. */
async function hinweiseEin(page: Page, gesehen: string[]) {
  await page.addInitScript((ids) => {
    localStorage.removeItem("turned-hinweise-aus");
    if (localStorage.getItem("turned-hinweise") === null) localStorage.setItem("turned-hinweise", JSON.stringify(ids));
  }, gesehen);
}
const hinweis = (page: Page, id: "thema" | "wiederholen" | "filter" | "termin" | "ordner") =>
  page.getByRole("dialog", { name: de[`hinweis.${id}.titel`], exact: true });

/** Der Hinweis steht bei beiden Breiten da, der Ring umrandet genau seine Stelle. Dann "Verstanden". */
async function hinweisPruefen(page: Page, id: Parameters<typeof hinweis>[1], stelle: Locator) {
  for (const breite of [390, 1280]) {
    await page.setViewportSize({ width: breite, height: 900 });
    await stelle.scrollIntoViewIfNeeded();
    await expect(hinweis(page, id)).toBeVisible();
    await expect(hinweis(page, id)).toBeInViewport({ ratio: 1 });
    await expect(async () => {
      const [ring, ort] = [await page.locator(".tour-ring").boundingBox(), await stelle.boundingBox()];
      expect(Math.abs((ring?.x ?? 0) + 4 - (ort?.x ?? 99))).toBeLessThan(2);
      expect(Math.abs((ring?.y ?? 0) + 4 - (ort?.y ?? 99))).toBeLessThan(2);
    }).toPass({ timeout: 5000 });
    await page.screenshot({ path: `${BILDER_494}/${id}-${String(breite)}.png` });
  }
  await hinweis(page, id).getByRole("button", { name: de["hinweis.verstanden"] }).click();
  await expect(hinweis(page, id)).toBeHidden();
}

// Ticket 647: Der vergrösserte Plan lag über der Stelle, der Hinweis erschien trotzdem.
test("Liegt etwas über der Stelle, wartet der Hinweis, bis sie wieder frei ist", async ({ person: { page } }) => {
  await hinweiseEin(page, []);
  const decken = (an: boolean) =>
    page.evaluate((x) => {
      document.querySelector("#decke")?.remove();
      if (x) document.body.insertAdjacentHTML("beforeend", '<div id="decke" style="position:fixed;inset:12px;z-index:60;background:#fff"></div>');
    }, an);
  await page.reload();
  await expect(hinweis(page, "thema")).toBeVisible();
  await decken(true);
  await expect(hinweis(page, "thema")).toBeHidden();
  await page.waitForTimeout(1500);
  await expect(hinweis(page, "thema")).toBeHidden();
  await decken(false);
  await expect(hinweis(page, "thema")).toBeVisible();
});

test("die Hinweise der Übersicht erscheinen, wenn die Person die Funktion gebrauchen kann, und zeigen auf ihre Stelle", async ({ person: { page } }) => {
  await hinweiseEin(page, []);
  for (const name of ["Hirnnerven", "Herzinsuffizienz"]) await themaVorbereiten(page, name);
  // Zwei Themen, drei Zeilen in der Liste, nichts fällig: nur der erste Hinweis.
  await listeFuellen(page, { sessions: MIT_ZWECK });
  await hinweisPruefen(page, "thema", start(page).locator(".reiter-plus"));
  await page.waitForTimeout(1500);
  await expect(page.locator(".hinweis-karte")).toBeHidden();

  // Ein drittes Thema, mehr als fünf Zeilen, etwas Fälliges und eine abgeschlossene Session in einem eigenen Thema.
  await themaVorbereiten(page, "Säure-Basen-Haushalt");
  await listeFuellen(page, { sessions: MIT_ZWECK, nacherzaehlungen: [{ ...NACHERZAEHLUNG, themaId: ID(1) }], karten: DECKS });
  await hinweisPruefen(page, "wiederholen", start(page).getByRole("listitem").first());
  await hinweisPruefen(page, "filter", start(page).locator(".liste-knoepfe"));
  await hinweisPruefen(page, "ordner", page.getByRole("button", { name: de["kopf.menue"] }));

  // Der Hinweis zu den Ordnern stimmt: Auch mit Themen legt die Seitenleiste den ersten Ordner an.
  await page.getByRole("button", { name: de["kopf.menue"] }).click();
  await expect(page.getByRole("button", { name: de["leiste.erster_ordner"] })).toBeVisible();
  await page.screenshot({ path: `${BILDER_494}/erster-ordner.png` });
  await page.getByRole("button", { name: de["leiste.erster_ordner"] }).click();
  await page.keyboard.type("Klinik");
  await page.keyboard.press("Enter");
  await expect(page.locator(".leiste-ordner")).toContainText("Klinik");
  await expect(page.getByRole("button", { name: de["leiste.erster_ordner"] })).toBeHidden();
});

test("der Hinweis zum Termin erscheint in einem Thema zur Prüfung, das noch keinen hat", async ({ person: { page } }) => {
  await hinweiseEin(page, ["thema", "lernziele", "plan", "session"]);
  await themaVorbereiten(page, "Kardiologie");
  await page.getByRole("button", { name: /^Kardiologie/ }).last().click();
  await hinweisPruefen(page, "termin", page.getByRole("button", { name: de["termin.hinzufuegen"] }));
});

test("tippt die Person, wartet der Hinweis 3 Sekunden, danach steht der Cursor wieder im Feld", async ({ person: { page } }) => {
  await hinweiseEin(page, []);
  await page.reload();
  const feld = page.locator(".lernfeld-zeile").locator("textarea, input").first();
  await feld.click();
  await feld.pressSequentially("Herzinsuffizienz", { delay: 200 });
  await page.waitForTimeout(2000);
  await expect(hinweis(page, "thema")).toBeHidden();
  await expect(hinweis(page, "thema")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(hinweis(page, "thema")).toBeHidden();
  await expect(feld).toBeFocused();
  await expect(feld).toHaveValue("Herzinsuffizienz");
});

// Ticket 258: Die Eingabe auf der Übersicht zeigt, was dazu passt. Der Server antwortet hier nachgestellt, die
// Reihenfolge der Stichwortsuche prüft `test/lernsuche.test.ts`.
test("die Eingabe zeigt passende Sessions und Kartendecks, das Passendste als „Empfohlen“, ein Klick öffnet die Session", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  const antwort = await page.request.post("/api/sessions", {
    headers: { origin: new URL(page.url()).origin },
    data: { themaId: null, schwerpunkt: "Herzinsuffizienz verstehen", dokumentIds: [] },
  });
  const { id } = sessionSchema.parse(await antwort.json());
  const anfragen: string[] = [];
  const ergebnis: Lernsuche = {
    treffer: [
      { art: "session", id, name: "Herzinsuffizienz verstehen", thema: "Kardiologie", status: "laeuft", karten: 4 },
      { art: "deck", id, name: "Herzinsuffizienz verstehen", thema: "Kardiologie", status: "laeuft", karten: 4 },
      { art: "session", id: ID(3), name: "EKG lesen", thema: null, status: "abgeschlossen", karten: 0 },
    ],
  };
  await page.route("**/api/lernsuche?*", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    anfragen.push(q);
    await route.fulfill({ json: q === "Quantenphysik" ? { treffer: [] } : q === "Vulkane" ? { ...ergebnis, nurBedeutung: true } : ergebnis });
  });

  // Ticket 289: ein Suchfeld, kein Chat. An Turny geht nichts.
  let anTurny = 0;
  await page.route(/\/turny(\?|$)/, async (route) => {
    anTurny += 1;
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: "" });
  });

  // Ticket 272, entschieden am 20.12.2026 vom Gründer: Tippen allein sucht nicht, erst Enter oder "Senden".
  const feld = page.getByRole("searchbox", { name: de["lernsuche.feld"] });
  const senden = page.getByRole("search").getByRole("button", { name: de["lernsuche.suchen"], exact: true });
  await page.screenshot({ path: `${BILDER_289}/app-leer.png`, fullPage: true });
  const liste = kasten(page, de["lernsuche.titel"]);
  const treffer = liste.getByRole("listitem").getByRole("button");
  const inAllem = liste.getByRole("button", { name: de["lernsuche.in_allem"] });
  await feld.pressSequentially("Herzschwäche");
  // Länger als die frühere Tipppause von 0,6 Sekunden (Ticket 258).
  await page.waitForTimeout(1000);
  expect(anfragen).toEqual([]);
  await expect(liste).toHaveCount(0);
  await feld.press("Enter");
  await expect(treffer).toHaveCount(3);
  expect(anfragen).toEqual(["Herzschwäche"]);
  await expect(treffer.nth(0)).toContainText(de["lernsuche.empfohlen"]);
  await expect(treffer.nth(0)).toContainText("Herzinsuffizienz verstehen");
  await expect(treffer.nth(1)).not.toContainText(de["lernsuche.empfohlen"]);
  await expect(treffer.nth(1)).toContainText("4 Karten");
  await expect(inAllem).toBeVisible();
  // Ticket 289: Die Eingabe bleibt im Feld stehen, einen Verlauf gibt es nicht.
  await expect(feld).toHaveValue("Herzschwäche");
  await expect(feld).toHaveAccessibleDescription(de["lernsuche.hinweis"]);
  // Ticket 425: Der Hinweis ist ein kleines "i" mit Text beim Überfahren, kein Satz unter dem Feld.
  await expect(page.locator("p.such-hinweis")).toHaveCount(0);
  const info = page.locator(".lernfeld-zeile .info");
  await expect(info).toHaveAttribute("title", de["lernsuche.hinweis"]);
  await info.focus();
  await expect(info).toBeFocused();
  await expect(page.getByText("Herzschwäche", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: `${BILDER_258}/app-treffer.png`, fullPage: true });
  await page.screenshot({ path: `${BILDER_289}/app-ergebnis.png`, fullPage: true });

  // Die Treffer bleiben stehen, während die Person weiterschreibt, bis sie neu abschickt.
  await feld.fill("Quantenphysik");
  await page.waitForTimeout(1000);
  await expect(treffer).toHaveCount(3);
  expect(anfragen).toEqual(["Herzschwäche"]);
  await senden.click();
  await expect(liste).toContainText(de["lernsuche.nichts"]);
  expect(anfragen).toEqual(["Herzschwäche", "Quantenphysik"]);
  await page.screenshot({ path: `${BILDER_258}/app-passt-nichts.png`, fullPage: true });

  // Ticket 267: "In allem suchen" öffnet die Suche im Vollbild mit derselben Eingabe.
  await inAllem.click();
  const leiste = page.getByRole("navigation", { name: de["kopf.menue"] });
  await expect(leiste).toHaveClass("leiste vollbild");
  await expect(leiste.getByLabel(de["leiste.suche"], { exact: true })).toHaveValue("Quantenphysik");
  // Ticket 425: Derselbe Hinweis, wie man sucht, ist ein "i" am Feld der Übersicht und der Suche im Vollbild.
  await expect(leiste.locator(".leiste-suche-gross + .info")).toHaveAttribute("title", de["suche.hinweis"]);
  await expect(leiste.locator("p.such-hinweis")).toHaveCount(0);
  await expect(leiste.getByLabel(de["leiste.suche"], { exact: true })).toHaveAccessibleDescription(de["suche.hinweis"]);
  await expect(leiste.getByText(de["leiste.suche.keine"])).toBeVisible();
  await page.screenshot({ path: `${BILDER_258}/app-in-allem-suchen.png` });
  await leiste.getByRole("button", { name: de["leiste.schliessen"] }).click();

  await liste.getByRole("button", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("button", { name: de["neues_thema.schliessen"], exact: true }).click();
  await expect(dialog).toBeHidden();

  // Ticket 712: Passt nur die Bedeutung, empfiehlt die Liste nichts.
  await feld.fill("Vulkane");
  await feld.press("Enter");
  await expect(treffer).toHaveCount(3);
  await expect(liste).not.toContainText(de["lernsuche.empfohlen"]);

  // Das Deck fragt genau die Karten dieser Session ab.
  let gewaehlt: string | null = null;
  await page.route("**/api/wiederholen?*sets=*", async (route) => {
    gewaehlt = new URL(route.request().url()).searchParams.get("sets");
    // Ohne Thema geht es danach zurück auf die Übersicht, mit Karten eines Themas auf dessen Seite (Ticket 498).
    await route.fulfill({ json: { ...AUSWAHL, karten: AUSWAHL.karten.map((k) => ({ ...k, themaId: null, thema: null })) } });
  });
  await feld.fill("Herzschwäche");
  await feld.press("Enter");
  await expect(treffer).toHaveCount(3);
  await treffer.nth(1).click();
  await expect(page.getByText("Was ist die Vorlast?")).toBeVisible();
  expect(gewaehlt).toBe(id);
  await page.getByRole("button", { name: de["wiederholen.beenden"], exact: true }).click();

  // Dieselbe Eingabe noch einmal gesendet fragt noch einmal, genau einmal.
  const bisher = anfragen.length;
  await feld.fill("Herzschwäche");
  await senden.click();
  await expect(treffer).toHaveCount(3);
  await expect.poll(() => anfragen.length).toBe(bisher + 1);
  expect(anTurny).toBe(0);
  await treffer.nth(0).click();
  await expect(page.getByRole("heading", { name: "Herzinsuffizienz verstehen", level: 1 })).toBeVisible();
});

// Ticket 697: Feld und "i" sagen, ob die Suche gerade nach Bedeutung findet.
test("mit Cohere beschreiben Feld und „i“ die Suche nach Bedeutung, auf der Übersicht und der Themenseite", async ({ person: { page } }) => {
  const name = "Kardiologie";
  await page.request.post("/api/themen", { headers: { origin: new URL(page.url()).origin }, data: { name } });
  await page.route("**/api/dienstschluessel", async (route) => {
    const echt = (await (await route.fetch()).json()) as object;
    await route.fulfill({ json: { ...echt, cohere: { endung: "abcd" } } });
  });
  await page.reload();
  const info = page.locator(".lernfeld-zeile .info");
  await expect(page.getByRole("searchbox", { name: de["lernsuche.feld_bedeutung"] })).toBeVisible();
  await expect(info).toHaveAttribute("title", de["lernsuche.hinweis_bedeutung"]);
  await kasten(page, de["start.themen"]).getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByRole("searchbox", { name: de["lernsuche.feld_thema"] })).toBeVisible();
  await expect(info).toHaveAttribute("title", de["lernsuche.hinweis_thema_bedeutung"]);
});

test("scheitert die Suche, steht genau eine Zeile unter dem Feld", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  let scheitert = true;
  await page.route("**/api/lernsuche?*", async (route) => {
    if (scheitert) await route.fulfill({ status: 500, json: { code: "intern" } });
    else await route.fulfill({ json: { treffer: [] } satisfies Lernsuche });
  });
  const feld = page.getByRole("searchbox", { name: de["lernsuche.feld"] });
  await feld.fill("Herzschwäche");
  await feld.press("Enter");
  const meldung = page.getByRole("alert").filter({ hasText: de["lernsuche.fehler"] });
  await expect(meldung).toBeVisible();
  await expect(feld).toHaveValue("Herzschwäche");
  // Eine Zeile: Die Meldung ist nicht höher als das Feld, und darunter folgt direkt der Kopf der Übersicht.
  const m = await meldung.boundingBox();
  const f = await feld.boundingBox();
  if (!m || !f) throw new Error("Meldung fehlt");
  expect(m.height).toBeLessThanOrEqual(f.height);
  await expect(kasten(page, de["lernsuche.titel"])).toHaveCount(0);
  await page.screenshot({ path: `${BILDER_289}/app-fehler.png`, fullPage: true });
  // Der nächste Versuch räumt die Meldung weg.
  scheitert = false;
  await feld.press("Enter");
  await expect(meldung).toHaveCount(0);
  await expect(kasten(page, de["lernsuche.titel"])).toContainText(de["lernsuche.nichts"]);
});

/** Ticket 242: Bilder des Kastens "Todos", nur wenn `TURNED_BILDER_242` gesetzt ist. */
const BILDER_242 = process.env.TURNED_BILDER_242 ?? "browser/ergebnisse/bilder-242";

test("der Kasten Todos zeigt offene Todos je Thema, der Ring schaltet weiter, das Thema öffnet seine Seite", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  const todos = kasten(page, de["leiste.inhalte.todos"]);
  await themaVorbereiten(page, "Hirnnerven");
  await expect(todos).toContainText(de["start.todos_leer"]);
  await page.screenshot({ path: `${BILDER_242}/app-leer.png`, fullPage: true });

  await themaVorbereiten(page, "Herzinsuffizienz");
  const themen = themenUebersichtSchema.parse(await (await page.request.get("/api/themen")).json()).themen;
  const themaId = (name: string) => themen.find((x) => x.name === name)?.id ?? null;
  const origin = new URL(page.url()).origin;
  const anlegen = async (daten: object) => {
    const antwort = await page.request.post("/api/todos", { headers: { origin }, data: daten });
    expect(antwort.ok()).toBe(true);
    return (await antwort.json()) as { id: string };
  };
  await anlegen({ titel: "Kopierkarte aufladen" });
  await anlegen({ titel: "Skript drucken", themaId: themaId("Hirnnerven"), todoPrioritaet: "hoch", faellig: "2027-02-15" });
  await anlegen({ titel: "Altfragen zu den Augenmuskeln bei der Fachschaft holen", themaId: themaId("Hirnnerven") });
  await anlegen({ titel: "Leitlinie lesen", themaId: themaId("Herzinsuffizienz") });
  const { id: erledigt } = await anlegen({ titel: "Längst erledigt", themaId: themaId("Hirnnerven") });
  await page.request.patch(`/api/todos/${erledigt}`, { headers: { origin }, data: { zustand: "erledigt" } });
  await page.reload();

  // Ohne Thema steht am Schluss, Erledigtes fehlt.
  const listen = todos.getByRole("list");
  await expect(listen).toHaveCount(3);
  await expect(listen.last()).toHaveAccessibleName(de["wiederholen.session.ohne_thema"]);
  await expect(listen.last()).toContainText("Kopierkarte aufladen");
  const hirnnerven = todos.getByRole("list", { name: "Hirnnerven" });
  await expect(hirnnerven.getByRole("listitem")).toHaveCount(2);
  await expect(hirnnerven.getByRole("listitem").first()).toContainText("Skript drucken");
  await expect(todos).not.toContainText("Längst erledigt");
  await page.screenshot({ path: `${BILDER_242}/app-todos.png`, fullPage: true });

  const ring = hirnnerven.getByRole("listitem").first().locator("button.todo-ring");
  await ring.click();
  await expect(ring).toHaveAccessibleName(new RegExp(`^${de["todo.zustand.in_bearbeitung"]}`));
  await ring.click();
  await expect(ring).toHaveAccessibleName(new RegExp(`^${de["todo.zustand.erledigt"]}`));
  await page.screenshot({ path: `${BILDER_242}/app-eines-erledigt.png`, fullPage: true });
  await page.reload();
  await expect(hirnnerven.getByRole("listitem")).toHaveCount(1);

  await todos.getByRole("button", { name: "Hirnnerven", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hirnnerven", level: 1 })).toBeVisible();
});

/** Ticket 486: Bilder der gezogenen Übersicht, nur wenn `TURNED_BILDER_486` gesetzt ist. */
const BILDER_486 = process.env.TURNED_BILDER_486 ?? "browser/ergebnisse/bilder-486";

/** Texte und Knöpfe der Übersicht, die einander überdecken oder aus ihrer Spalte ragen, ohne das ruhende Hinweisfeld `.tipp`. */
const ueberlappt = (page: Page) =>
  page.locator(".start-spalten").evaluate((raster) => {
    const teile = [...raster.querySelectorAll<HTMLElement>("*")].filter(
      (e) => !e.closest("svg, .tipp, [role=separator]") && e.checkVisibility() && (e.tagName === "BUTTON" || (e.childElementCount === 0 && e.textContent.trim() !== "")),
    );
    const kasten = teile.map((e) => e.getBoundingClientRect());
    const name = (e: HTMLElement) => `${e.className} "${(e.title || e.textContent).slice(0, 40)}"`;
    const funde: string[] = [];
    teile.forEach((a, i) => {
      const ka = kasten[i];
      const spalte = a.closest(".start-spalte, .start-kopfzeile, .lernfeld-zeile")?.getBoundingClientRect();
      if (!ka) return;
      if (spalte && (ka.left < spalte.left - 1 || ka.right > spalte.right + 1)) funde.push(`${name(a)} ragt aus der Spalte`);
      teile.slice(i + 1).forEach((b, j) => {
        const kb = kasten[i + 1 + j];
        if (!kb || a.contains(b) || b.contains(a)) return;
        const breit = Math.min(ka.right, kb.right) - Math.max(ka.left, kb.left);
        const hoch = Math.min(ka.bottom, kb.bottom) - Math.max(ka.top, kb.top);
        if (breit > 1 && hoch > 1) funde.push(`${name(a)} über ${name(b)}`);
      });
    });
    return funde;
  });

test("an den Grenzen der beiden Griffe überlappt nichts, auch mit langen Themennamen", async ({ person: { page } }) => {
  // Themen haben höchstens 50 Zeichen, siehe LEISTENNAME_MAX.
  const lang = "Zuständigkeit, Rechtshängigkeit und Rechtskraft";
  const wort = "Hypothalamus-Hypophysen-Nebennierenrindenachse";
  for (const name of [lang, wort]) await themaVorbereiten(page, name);
  const themen = themenUebersichtSchema.parse(await (await page.request.get("/api/themen")).json()).themen;
  const headers = { origin: new URL(page.url()).origin };
  // Der Kasten zeigt nur Termine der nächsten sieben Tage.
  const uebermorgen = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  for (const th of themen) {
    const todo = await page.request.post("/api/todos", { headers, data: { titel: `Altfragen zu ${th.name} bei der Fachschaft holen`, themaId: th.id, todoPrioritaet: "hoch", faellig: "2027-02-15" } });
    expect(todo.ok()).toBe(true);
    const termin = await page.request.post("/api/termine", { headers, data: { art: "pruefung", name: `Prüfung ${th.name}`, themaId: th.id, datum: uebermorgen } });
    expect(termin.ok()).toBe(true);
  }
  await listeFuellen(page, {
    sessions: MIT_ZWECK.map((s, i) => (i < 2 ? { ...s, themaId: themen[i]?.id ?? null, name: i === 0 ? s.name : lang } : s)),
    nacherzaehlungen: [NACHERZAEHLUNG],
    karten: [...DECKS, deck(5, wort, 2)],
  });
  const karten = [...ACHT.slice(0, 5), { ...ACHT[1], id: ID(6), name: wort }, { ...ACHT[2], id: ID(7), name: lang }];
  await page.route("**/api/themenkarten", (route) => route.fulfill({ json: karten }));
  await page.reload();
  await expect(start(page).getByRole("listitem").first()).toBeVisible();

  const spalten = page.getByRole("separator", { name: de["start.breite_spalten"] });
  const rand = page.getByRole("separator", { name: de["start.breite"], exact: true });
  async function pruefen(name: string) {
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({ path: `${BILDER_486}/${name}.png`, fullPage: true });
    expect.soft(await ueberlappt(page), name).toEqual([]);
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: seitlich`).toBe(0);
    // Schmaler zerfällt ein Titel in einzelne Silben.
    const titel = await page.locator(".todos-heute .inhalte-liste-titel").evaluateAll((alle) => alle.map((e) => e.getBoundingClientRect().width));
    expect.soft(titel).toHaveLength(2);
    expect.soft(Math.min(...titel), `${name}: Breite der Todo-Titel`).toBeGreaterThan(100);
  }
  await expect(page.getByRole("region", { name: de["termine.titel"] })).toContainText(wort);
  for (const breite of [901, 1000, 1280, 1920]) {
    await page.setViewportSize({ width: breite, height: 1000 });
    for (const [ort, taste] of [["standard", null], ["45", "Home"], ["75", "End"]] as const) {
      if (taste) await spalten.press(taste);
      else await spalten.dblclick();
      await pruefen(`${String(breite)}-${ort}`);
    }
  }
  await rand.press("End");
  for (const [ort, taste] of [["75", "End"], ["45", "Home"], ["standard", null]] as const) {
    if (taste) await spalten.press(taste);
    else await spalten.dblclick();
    await pruefen(`1920-voll-${ort}`);
  }
  // Die Linie erscheint wie in der Session, sobald die Maus kurz auf der Lücke bleibt.
  await page.evaluate(() => { window.scrollTo(0, 0); });
  for (const [name, griff] of [["spalten", spalten], ["rand", rand]] as const) {
    await griff.hover({ position: { x: 8, y: 300 } });
    await expect(griff.locator("span")).toHaveCSS("opacity", "1");
    await page.screenshot({ path: `${BILDER_486}/1920-voll-linie-${name}.png` });
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await pruefen("390");
});

// Ticket 786: Mit verbundenem Sprachmodell wählt Turny und fragt bei einer mehrdeutigen Eingabe zurück.
test("mit Sprachmodell stellt die Suche Rückfragen, die Antwort geht in die zweite Anfrage", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  const thema = (await (await page.request.post("/api/themen", { headers: { origin: new URL(page.url()).origin }, data: { name: "Geschichte" } })).json()) as { id: string };
  await page.route("**/api/modellzugang", async (route) => {
    const echt = (await (await route.fetch()).json()) as object;
    await route.fulfill({ json: { ...echt, stand: { modus: "claudeCode", gut: "opus", guenstig: "haiku" } } });
  });
  const anfragen: unknown[] = [];
  let ausgefallen = false;
  await page.route("**/api/lernsuche", async (route) => {
    const anfrage = route.request().postDataJSON() as { antworten?: unknown };
    anfragen.push(anfrage);
    const treffer: Lernsuche["treffer"] = [{ art: "session", id: ID(3), name: "Hyperinflation 1923", thema: "Geschichte", status: "laeuft", karten: 0 }];
    await route.fulfill({
      json: (ausgefallen ? { treffer, turnyAusgefallen: true } : anfrage.antworten ? { treffer } : { treffer: [], rueckfragen: [{ frage: "Welche Inflation meinst du?", antworten: ["Geldpolitik", "Weimarer Republik"] }] }) satisfies Lernsuche,
    });
  });
  await page.reload();
  const feld = page.getByRole("searchbox", { name: de["lernsuche.feld_bedeutung"] });
  await expect(feld).toHaveAccessibleDescription(de["lernsuche.hinweis_turny"]);
  await feld.fill("Inflation");
  await feld.press("Enter");

  const frage = page.getByRole("group", { name: "Welche Inflation meinst du?" });
  await expect(frage.getByRole("button", { name: "Geldpolitik" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "browser/ergebnisse/bilder-786/rueckfrage.png" });
  await frage.getByRole("button", { name: "Weimarer Republik" }).click();
  await page.getByRole("button", { name: de["evidenz.rueckfragen.suchen"] }).click();
  const liste = kasten(page, de["lernsuche.titel"]);
  await expect(liste.getByRole("listitem")).toContainText("Hyperinflation 1923");
  await expect(frage).toHaveCount(0);
  expect(anfragen).toEqual([{ eingabe: "Inflation" }, { eingabe: "Inflation", antworten: [{ frage: "Welche Inflation meinst du?", antwort: "Weimarer Republik" }] }]);
  await page.screenshot({ path: "browser/ergebnisse/bilder-786/treffer.png" });

  ausgefallen = true;
  await feld.press("Enter");
  await expect(liste).toContainText(de["lernsuche.turny_ausgefallen"]);

  // Auf der Themenseite sucht Turny nur in diesem Thema.
  ausgefallen = false;
  await kasten(page, de["start.themen"]).getByRole("button", { name: /^Geschichte/ }).first().click();
  const imThema = page.getByRole("searchbox", { name: de["lernsuche.feld_thema"] });
  await expect(imThema).toHaveAccessibleDescription(de["lernsuche.hinweis_thema_turny"]);
  await imThema.fill("Inflation");
  await imThema.press("Enter");
  await expect(frage).toBeVisible();
  await page.screenshot({ path: "browser/ergebnisse/bilder-786/thema.png" });
  await page.getByRole("button", { name: de["evidenz.rueckfragen.ueberspringen"] }).click();
  await expect(liste.getByRole("listitem")).toContainText("Hyperinflation 1923");
  expect(anfragen.slice(-2)).toEqual([{ eingabe: "Inflation", themaId: thema.id }, { eingabe: "Inflation", themaId: thema.id, antworten: [] }]);
});
