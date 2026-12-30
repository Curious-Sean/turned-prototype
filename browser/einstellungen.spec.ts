import type { Locator, Page } from "@playwright/test";
import { ichSchema } from "../src/shared/schemas";
import { de, expect, herunterladen, leisteOeffnen, personOeffnen, test } from "./fixtures";

// Ticket 40: "Einstellungen" aus dem Fuss der Seitenleiste. Ticket 283: im Vollbild, links das Menü der Bereiche,
// rechts der gewählte Bereich (04-oberflaeche.md, "Einstellungen").

type Bereich =
  | "einstellungen.konto"
  | "einstellungen.bereich_lernen"
  | "anweisungen.titel"
  | "einstellungen.bereich_schluessel"
  | "einstellungen.bereich_darstellung"
  | "einstellungen.bereich_daten"
  | "hilfe.titel";

async function oeffnen(page: Page, bereich?: Bereich) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await expect(fenster).toBeVisible();
  if (bereich) await waehlen(fenster, bereich);
  return fenster;
}

async function waehlen(fenster: Locator, bereich: Bereich) {
  await fenster.getByRole("navigation").getByRole("button", { name: de[bereich], exact: true }).click();
  await expect(fenster.getByRole("heading", { name: de[bereich], exact: true })).toBeVisible();
}

const BILDER = process.env.TURNED_BILDER_283 ?? "browser/ergebnisse/bilder-283";

// Ticket 433: Jeder Bereich im Menü trägt ein eigenes Icon vor dem Namen, bündig, nur als Schmuck.
test("jeder Bereich im Menü links hat ein eigenes Icon, die Namen stehen bündig (Ticket 433)", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  const knoepfe = fenster.getByRole("navigation").getByRole("button");
  const anzahl = await knoepfe.count();
  expect(anzahl).toBe(7);
  const pfade: string[] = [];
  const textStart: number[] = [];
  for (let i = 0; i < anzahl; i++) {
    const knopf = knoepfe.nth(i);
    const icon = knopf.locator("svg.icon");
    await expect(icon).toHaveCount(1);
    await expect(icon).toHaveAttribute("aria-hidden", "true");
    pfade.push((await icon.locator("path").getAttribute("d")) ?? "");
    textStart.push((await knopf.locator("span").boundingBox())?.x ?? -1);
  }
  expect(new Set(pfade).size).toBe(anzahl);
  expect(new Set(textStart.map((x) => Math.round(x))).size).toBe(1);
  if (process.env.TURNED_BILD_433) await page.screenshot({ path: process.env.TURNED_BILD_433 });
});

test("das Menü links zeigt sieben Bereiche, rechts steht immer genau der gewählte (Ticket 283)", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  const menue = fenster.getByRole("navigation").getByRole("button");
  await expect(menue).toHaveText(["Über dich", "Lernen", "Turnys Anweisungen", "Modelle und Schlüssel", "Darstellung und Sprache", "Daten", "Hilfe"]);
  // Vollbild: Das Fenster füllt die ganze Ansicht.
  const viewport = page.viewportSize();
  expect(await fenster.boundingBox()).toEqual({ x: 0, y: 0, width: viewport?.width, height: viewport?.height });

  // Je Bereich eine Einstellung, die nur dort steht.
  const nur: [Bereich, Locator, string][] = [
    ["einstellungen.konto", fenster.getByRole("switch", { name: de["einstellungen.wochenlimit"] }), "konto"],
    ["einstellungen.bereich_lernen", fenster.getByRole("switch", { name: de["einstellungen.countdown"] }), "lernen"],
    ["anweisungen.titel", fenster.getByRole("textbox", { name: de["anweisungen.eigene"] }), "anweisungen"],
    ["einstellungen.bereich_schluessel", fenster.getByRole("group", { name: de["modelle.weg.titel"] }), "schluessel"],
    ["einstellungen.bereich_darstellung", fenster.getByRole("group", { name: de["einstellungen.sprache"] }), "darstellung"],
    ["einstellungen.bereich_daten", fenster.getByRole("button", { name: de["einstellungen.loeschen"] }), "daten"],
    ["hilfe.titel", fenster.getByRole("button", { name: de["hilfe.faq"] }), "hilfe"],
  ];
  for (const [bereich, , bild] of nur) {
    await waehlen(fenster, bereich);
    await expect(fenster.getByRole("navigation").getByRole("button", { name: de[bereich], exact: true })).toHaveAttribute("aria-current", "page");
    for (const [anderer, einstellung] of nur) await expect(einstellung).toHaveCount(anderer === bereich ? 1 : 0);
    await page.screenshot({ path: `${BILDER}/${bild}.png` });
  }

  await page.setViewportSize({ width: 420, height: 800 });
  await waehlen(fenster, "einstellungen.bereich_lernen");
  await expect(fenster.getByRole("switch", { name: de["einstellungen.countdown"] })).toBeVisible();
  await page.screenshot({ path: `${BILDER}/schmal-lernen.png` });
});

async function ich(page: Page) {
  return ichSchema.parse(await (await page.request.get("/api/ich")).json());
}

test("Schalter und Zahlen speichern sofort und gelten nach dem Neuladen", async ({ person: { page } }) => {
  const fenster = await oeffnen(page, "einstellungen.bereich_lernen");
  const countdown = fenster.getByRole("switch", { name: de["einstellungen.countdown"] });
  await expect(countdown).toHaveAttribute("aria-checked", "false");
  await countdown.click();
  await fenster.getByRole("spinbutton", { name: de["einstellungen.zeitlimite"] }).fill("45");
  await fenster.getByRole("spinbutton", { name: de["einstellungen.erscheint_nach"] }).fill("12");
  // Ticket 154: Standard aus.
  const alleThemen = fenster.getByRole("switch", { name: de["einstellungen.karteikarten_alle_themen"] });
  await expect(alleThemen).toHaveAttribute("aria-checked", "false");
  await alleThemen.click();
  // Ticket 419: Standard an.
  const zahlen = fenster.getByRole("switch", { name: de["einstellungen.zahlen"] });
  await expect(zahlen).toHaveAttribute("aria-checked", "true");
  await zahlen.click();
  await waehlen(fenster, "einstellungen.bereich_darstellung");
  await fenster.getByRole("switch", { name: de["einstellungen.xp"] }).click();

  await expect.poll(async () => {
    const i = await ich(page);
    return [i.countdown, i.countdownSekunden, i.xpAnzeigen, i.zwischenfrageSekunden, i.karteikartenAlleThemen, i.zahlenImZusammenhang];
  }).toEqual([true, 45, false, 12, true, false]);

  await page.reload();
  const wieder = await oeffnen(page, "einstellungen.bereich_lernen");
  await expect(wieder.getByRole("switch", { name: de["einstellungen.countdown"] })).toHaveAttribute("aria-checked", "true");
  await expect(wieder.getByRole("spinbutton", { name: de["einstellungen.zeitlimite"] })).toHaveValue("45");
  await expect(wieder.getByRole("switch", { name: de["einstellungen.zahlen"] })).toHaveAttribute("aria-checked", "false");
});

test("Turnys Art: Häkchen und eigener Text speichern und gelten nach dem Neuladen", async ({ person: { page } }) => {
  // Ticket 90, 04-oberflaeche.md, "Einstellungen". Fehlt im Mockup. Seit Ticket 531 im Bereich "Turnys Anweisungen".
  const fenster = await oeffnen(page, "anweisungen.titel");
  await expect(fenster.getByLabel(de["einstellungen.art_hilfe"])).toBeVisible();
  await fenster.getByRole("checkbox", { name: de["einstellungen.art_ermutigend"] }).check();
  const text = fenster.getByRole("textbox", { name: de["einstellungen.art_eigener_text"] });
  await text.fill("Sprich mich mit Du an.");
  await text.blur();

  await expect.poll(async () => {
    const i = await ich(page);
    return [i.turnyBegeistert, i.turnyErmutigend, i.turnyEigenerText];
  }).toEqual([false, true, "Sprich mich mit Du an."]);

  await page.reload();
  const wieder = await oeffnen(page, "anweisungen.titel");
  await expect(wieder.getByRole("checkbox", { name: de["einstellungen.art_ermutigend"] })).toBeChecked();
  await expect(wieder.getByRole("checkbox", { name: de["einstellungen.art_begeistert"] })).not.toBeChecked();
  await expect(wieder.getByRole("textbox", { name: de["einstellungen.art_eigener_text"] })).toHaveValue("Sprich mich mit Du an.");
});

test("Turnys Anweisungen: eigener Text ersetzt einen Abschnitt, ausgeschaltet gilt das Original (Ticket 531)", async ({ person: { page } }) => {
  const fenster = await oeffnen(page, "anweisungen.titel");
  await expect(fenster.getByText(de["anweisungen.hinweis"])).toBeVisible();
  const zeile = fenster.locator("details").filter({ has: page.locator("summary", { hasText: de["anweisungen.hinweise"] }) });
  await zeile.locator("summary").click();
  const schalter = zeile.getByRole("switch");
  await expect(schalter).toHaveAttribute("aria-checked", "false");
  await schalter.click();
  const feld = zeile.getByRole("textbox");
  // Das Feld beginnt mit dem Original.
  await expect(feld).not.toHaveValue("");
  await feld.fill("Gib Hinweise nur als Frage.");
  await feld.blur();
  await expect(zeile.locator("summary")).toContainText(de["anweisungen.geaendert"]);
  await page.screenshot({ path: `${BILDER}/anweisungen-geaendert.png` });

  await page.reload();
  await oeffnen(page, "anweisungen.titel");
  await expect(zeile.locator("summary")).toContainText(de["anweisungen.geaendert"]);
  await zeile.locator("summary").click();
  await expect(feld).toHaveValue("Gib Hinweise nur als Frage.");
  await schalter.click();
  await expect(schalter).toHaveAttribute("aria-checked", "false");
  await expect(zeile.locator("summary")).not.toContainText(de["anweisungen.geaendert"]);

  // Gesperrte Abschnitte sind nur zu lesen.
  const tags = fenster.locator("details").filter({ has: page.locator("summary", { hasText: /^Tags$/ }) });
  await tags.locator("summary").click();
  await expect(tags.getByRole("switch")).toHaveCount(0);
  await expect(tags.getByRole("textbox")).toHaveCount(0);
});

test("Websites für Leitlinien & Behörden: eintragen, ändern, entfernen (Ticket 305)", async ({ person: { page } }) => {
  const fenster = await oeffnen(page, "einstellungen.bereich_lernen");
  await expect(fenster.getByText(de["einstellungen.bereich_evidenz"], { exact: true })).toBeVisible();
  const neu = fenster.getByRole("textbox", { name: de["einstellungen.leitlinien_neu"] });
  await neu.fill("https://www.AWMF.org/leitlinien");
  await neu.press("Enter");
  await neu.fill("bag.admin.ch");
  await neu.press("Enter");
  await neu.fill("localhost");
  await neu.press("Enter");
  await expect(fenster.getByRole("alert")).toContainText("localhost");
  await expect(neu).toHaveValue("localhost");
  await expect.poll(async () => (await ich(page)).leitlinienWebsites).toEqual(["awmf.org", "bag.admin.ch"]);

  const website = (w: string) => de["einstellungen.leitlinien_website"].replace("{website}", w);
  const awmf = fenster.getByRole("textbox", { name: website("awmf.org") });
  await awmf.fill("nice.org.uk");
  await awmf.blur();
  await fenster.getByRole("button", { name: de["einstellungen.leitlinien_entfernen"].replace("{website}", "bag.admin.ch") }).click();
  await expect.poll(async () => (await ich(page)).leitlinienWebsites).toEqual(["nice.org.uk"]);

  await page.reload();
  const wieder = await oeffnen(page, "einstellungen.bereich_lernen");
  await expect(wieder.getByRole("textbox", { name: website("nice.org.uk") })).toHaveValue("nice.org.uk");
});

test("Daten herunterladen liefert das ZIP", async ({ person: { page } }) => {
  const fenster = await oeffnen(page, "einstellungen.bereich_daten");
  const datei = await herunterladen(page, fenster.getByRole("link", { name: de["einstellungen.herunterladen"] }));
  expect(datei.name).toMatch(/^turned-daten-\d{4}-\d{2}-\d{2}\.zip$/);
});

// Ticket 165: Die Rückfrage weist auf den Export hin (04-oberflaeche.md, "Einstellungen").
async function loeschenFragen(page: Page) {
  const fenster = await oeffnen(page, "einstellungen.bereich_daten");
  await fenster.getByRole("button", { name: de["einstellungen.loeschen"] }).click();
  const rueckfrage = fenster.getByRole("group", { name: de["einstellungen.loeschen"] });
  await expect(rueckfrage.getByText(de["einstellungen.loeschen_frage"])).toBeVisible();
  return { fenster, rueckfrage };
}

test("Die Rückfrage zum Löschen lädt die Daten mit einem Klick herunter", async ({ person: { page } }) => {
  const { rueckfrage } = await loeschenFragen(page);
  const datei = await herunterladen(page, rueckfrage.getByRole("link", { name: de["einstellungen.herunterladen"] }));
  expect(datei.name).toMatch(/^turned-daten-\d{4}-\d{2}-\d{2}\.zip$/);
  expect((await page.request.get("/api/ich")).status()).toBe(200);
});

// Ticket 696: Nach dem Löschen beginnt Turned von vorn. In der App legt der Server dafür ein neues Konto an, hier der Test.
test("Alles löschen fragt nach, löscht die Person und beginnt beim ersten Start", async ({ person: { page }, personen }) => {
  const { fenster, rueckfrage } = await loeschenFragen(page);
  await rueckfrage.getByRole("button", { name: de["einstellungen.abbrechen"] }).click();
  await expect(rueckfrage).toBeHidden();
  expect((await page.request.get("/api/ich")).status()).toBe(200);

  await page.route("**/api/konto", async (route) => {
    const antwort = await route.fetch();
    await personOeffnen(personen, page.context(), { zustimmen: false });
    await route.fulfill({ response: antwort });
  });
  await fenster.getByRole("button", { name: de["einstellungen.loeschen"] }).click();
  await rueckfrage.getByRole("button", { name: de["einstellungen.loeschen_bestaetigen"] }).click();
  await expect(page.getByRole("heading", { name: de["erster_start.titel"] })).toBeVisible();
});

// Ticket 623: Das Häkchen "Auch Einstellungen zurücksetzen" ist vorgewählt. TURNED_BILDER_623 legt Bilder dorthin.
for (const auch of [true, false]) {
  test(`Turned zurücksetzen löscht die Inhalte, Einstellungen auch: ${String(auch)}`, async ({ person: { page, benutzername } }) => {
    const headers = { origin: new URL(page.url()).origin };
    expect((await page.request.post("/api/themen", { headers, data: { name: "Kardiologie" } })).ok()).toBe(true);
    expect((await page.request.patch("/api/ich", { headers, data: { streakAnzeigen: false } })).ok()).toBe(true);
    await page.evaluate(() => {
      localStorage.setItem("turned.pomodoro.zeit", "1500");
      localStorage.setItem("turned.pomodoro.letzteSession", "weg");
    });
    const fenster = await oeffnen(page, "einstellungen.bereich_daten");
    await fenster.getByRole("button", { name: de["einstellungen.zuruecksetzen"] }).click();
    const rueckfrage = fenster.getByRole("group", { name: de["einstellungen.zuruecksetzen"] });
    await expect(rueckfrage.getByText(de["einstellungen.zuruecksetzen_frage"])).toBeVisible();
    await expect(rueckfrage.getByRole("link", { name: de["einstellungen.herunterladen"] })).toBeVisible();
    const haken = rueckfrage.getByRole("checkbox");
    await expect(haken).toBeChecked();
    if (!auch) await haken.uncheck();
    const knopf = rueckfrage.getByRole("button", { name: de["einstellungen.zuruecksetzen_ja"] });
    if (process.env.TURNED_BILDER_623 && auch) {
      for (const breite of [1280, 390]) {
        await page.setViewportSize({ width: breite, height: 844 });
        await page.screenshot({ path: `${process.env.TURNED_BILDER_623}/rueckfrage-${String(breite)}.png` });
      }
      await page.setViewportSize({ width: 1280, height: 844 });
    }

    const geladen = page.waitForEvent("load");
    await knopf.click();
    await geladen;

    const ich = ichSchema.parse(await (await page.request.get("/api/ich")).json());
    expect(ich).toMatchObject({ benutzername, streakAnzeigen: auch, begruessungGesehen: !auch });
    expect(await (await page.request.get("/api/themen")).json()).toMatchObject({ themen: [] });
    expect(await page.evaluate(() => [localStorage.getItem("turned.pomodoro.zeit"), localStorage.getItem("turned.pomodoro.letzteSession")])).toEqual([
      auch ? null : "1500",
      null,
    ]);
    // Der erste Start (Verbinden, Film) kommt nur mit den Einstellungen wieder.
    await expect(page.getByRole("dialog", { name: de["einstellungen.titel"] })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: de["start.hallo"], exact: true })).toBeVisible();
    await expect(page.getByRole("dialog", { name: de["verbinden.titel"], exact: true })).toHaveCount(auch ? 1 : 0);
    if (process.env.TURNED_BILDER_623) await page.screenshot({ path: `${process.env.TURNED_BILDER_623}/danach-${auch ? "mit" : "ohne"}-einstellungen.png` });
  });
}

// Ticket 696: Die Kosten sind immer sichtbar, das Wochenlimit ist freiwillig und zu Beginn aus.
test("Das Wochenlimit ist zu Beginn aus und lässt sich ein- und ausschalten", async ({ person: { page } }) => {
  const fenster = await oeffnen(page, "einstellungen.konto");
  await expect(fenster.getByTestId("kosten-woche")).toBeVisible();
  const schalter = fenster.getByRole("switch", { name: de["einstellungen.wochenlimit"] });
  await expect(schalter).not.toBeChecked();
  const limit = async () => ichSchema.parse(await (await page.request.get("/api/ich")).json()).kostenlimitDollar;
  expect(await limit()).toBeNull();

  await schalter.click();
  await expect.poll(limit).toBe(5);
  await expect(schalter).toBeChecked();
  const betrag = fenster.getByRole("spinbutton", { name: de["einstellungen.wochenlimit_betrag"] });
  await betrag.fill("12");
  await betrag.press("Tab");
  await expect.poll(limit).toBe(12);
  await expect(fenster.getByTestId("wochenverbrauch").getByRole("progressbar")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("wochenlimit.png") });

  await schalter.click();
  await expect.poll(limit).toBeNull();
  await expect(betrag).toHaveCount(0);
});

// Ticket 466: Claude Code als Modellzugang, mit der nachgestellten CLI aus browser/umgebung.ts.
test("die Person schaltet Claude Code ein und wieder aus (Ticket 466)", async ({ person: { page } }) => {
  const fenster = await oeffnen(page, "einstellungen.bereich_schluessel");
  const bereich = fenster.getByRole("form", { name: de["claudecode.titel"] });
  await expect(bereich.getByRole("status")).toHaveText(de["claudecode.stand.bereit"].replace("{version}", "2.1.352"));
  if (process.env.TURNED_BILD_466) await page.screenshot({ path: `${process.env.TURNED_BILD_466}-aus.png` });

  await bereich.getByRole("button", { name: de["claudecode.einschalten"] }).click();

  await expect(bereich.getByRole("status")).toContainText(de["claudecode.an"]);
  if (process.env.TURNED_BILD_466) await page.screenshot({ path: `${process.env.TURNED_BILD_466}-an.png` });
  await bereich.getByRole("button", { name: de["claudecode.ausschalten"] }).click();
  await expect(bereich.getByRole("button", { name: de["claudecode.einschalten"] })).toBeVisible();
});

// Ticket 693: Den Prüfaufruf an Mistral stellt der Test nach, kein Aufruf geht dorthin.
test("Mistral liest Bildseiten: aus und gesperrt ohne eigenen Schlüssel, danach einschaltbar (Ticket 693)", async ({ person: { page } }) => {
  await page.route("**/api/dienstschluessel/mistral", async (route) => {
    const echt = (await (await page.request.get("/api/dienstschluessel")).json()) as object;
    await route.fulfill({ json: { ...echt, mistral: { endung: "1234" } } });
  });
  const fenster = await oeffnen(page, "einstellungen.bereich_schluessel");
  const schalter = fenster.getByRole("switch", { name: de["mistralschluessel.verwenden"] });
  await expect(schalter).toBeDisabled();
  await expect(schalter).not.toBeChecked();

  const tafel = fenster.getByRole("form", { name: de["mistralschluessel.bereich"] });
  await tafel.getByLabel(de["mistralschluessel.schluessel"]).fill("mistral-eigen-1234");
  await tafel.getByRole("button", { name: de["modellzugang.speichern"] }).click();
  await expect(schalter).toBeEnabled();
  await expect(schalter).not.toBeChecked();
  await schalter.click();
  await expect(schalter).toBeChecked();
  expect(((await (await page.request.get("/api/ich")).json()) as { mistralOcr: boolean }).mistralOcr).toBe(true);
});

// Ticket 584: Die Seite von OpenAI stellt der Test nach, kein Aufruf geht dorthin.
test("die Anmeldung mit ChatGPT öffnet OpenAI in einem neuen Tab und meldet das Ergebnis (Ticket 584)", async ({ person: { page } }) => {
  let ziel = "";
  await page.context().route("https://auth.openai.com/**", async (route) => {
    const adresse = new URL(route.request().url());
    const zurueck = new URL(adresse.searchParams.get("redirect_uri") ?? "");
    zurueck.search = new URLSearchParams({ error: "access_denied", state: adresse.searchParams.get("state") ?? "" }).toString();
    ziel = zurueck.toString();
    await route.fulfill({ contentType: "text/html", body: `<a href="${ziel.replaceAll("&", "&amp;")}">Ablehnen</a>` });
  });
  const fenster = await oeffnen(page, "einstellungen.bereich_schluessel");
  const bereich = fenster.getByRole("form", { name: "ChatGPT" });
  await expect(bereich.getByRole("note")).toHaveText(de["chatgpt.unerprobt"]);
  if (process.env.TURNED_BILD_584) await bereich.screenshot({ path: `${process.env.TURNED_BILD_584}-aus.png` });

  const [tab] = await Promise.all([page.waitForEvent("popup"), bereich.getByRole("button", { name: de["chatgpt.anmelden"] }).click()]);
  await tab.getByRole("link", { name: "Ablehnen" }).click();
  await expect(tab.getByRole("heading", { name: de["chatgpt.rueckkehr_titel_nein"] })).toBeVisible();
  expect(ziel).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/chatgpt\/rueckkehr\?/);

  await expect(bereich.getByRole("alert")).toHaveText(de["chatgpt.hinweis.abgelehnt"]);
  if (process.env.TURNED_BILD_584) {
    // Der Stand nach einer Anmeldung, nur für das Bild.
    await page.route("**/api/modellzugang", async (route) => {
      const antwort = await route.fetch();
      const e = (punkt: string, geht: string, meldung: string | null = null) => ({ modell: "m1", punkt, geht, meldung });
      const stand = {
        ...((await antwort.json()) as object),
        stand: { modus: "chatgpt", gut: "m1", guenstig: "m1" },
        chatgpt: {
          nutzbar: true, stand: "angemeldet", bekannt: true, email: "a@beispiel.ch", anmeldungOffen: false, modelle: [{ id: "m1", name: "GPT Beispiel" }], hinweis: null,
          test: { laeuft: false, zeitpunkt: new Date().toISOString(), ergebnisse: [e("text", "ja"), e("form", "nein", "HTTP 400: Not supported (subscription_sharing_unsupported_capability)"), e("werkzeuge", "ja"), e("bild", "ja")] },
        },
      };
      await route.fulfill({ response: antwort, json: stand });
    });
    await page.reload();
    const neu = await oeffnen(page, "einstellungen.bereich_schluessel");
    await expect(neu.getByRole("form", { name: "ChatGPT" }).getByRole("listitem")).toHaveCount(4);
    await neu.getByRole("form", { name: "ChatGPT" }).screenshot({ path: `${process.env.TURNED_BILD_584}-an.png` });
  }
});

test("Was dir guttut: anlegen, ändern, löschen, höchstens vier (Ticket 205)", async ({ person: { page } }) => {
  await oeffnen(page, "einstellungen.bereich_lernen");
  const neu = page.getByRole("textbox", { name: de["guttun.ressourcen_neu"] });
  for (const e of ["Spaziergang", "Tee", "Musik", "Dehnen"]) {
    await neu.fill(e);
    await neu.press("Enter");
  }
  await expect(neu).toHaveCount(0);
  await expect(page.getByText(de["guttun.voll"])).toBeVisible();
  await page.getByRole("button", { name: de["guttun.loeschen"].replace("{eintrag}", "Musik") }).click();
  const tee = page.getByRole("textbox", { name: de["guttun.eintrag"].replace("{eintrag}", "Tee") });
  await tee.fill("Grüntee");
  await tee.press("Enter");
  await expect(neu).toBeVisible();
  await expect.poll(async () => ((await (await page.request.get("/api/ich")).json()) as { ressourcen: string[] }).ressourcen).toEqual(["Spaziergang", "Grüntee", "Dehnen"]);
});
