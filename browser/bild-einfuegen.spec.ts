import type { Locator, Page } from "@playwright/test";
import { pngBauen } from "../test/png";
import { sessionSchema, themaSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 264: ein Bild mit Ctrl+V in Hauptchat und Nebenfrage, siehe 04-oberflaeche.md. Gespräch und Turny kommen
// abgefangen, das Bild legt der echte Server als Skizze ab.

const FRAGE = "Was zeigt das EKG?";
const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

interface Geschickt {
  ziel: "turny" | "nebenfragen";
  text: string;
  skizzeId?: string;
  weitereSkizzen?: string[];
  eingefuegt?: boolean;
}

/** Ticket 278: Auf diesen Text antwortet der abgefangene Server, als lehne der Modellanbieter die Bilder ab. */
const ZU_VIELE = "Sind das zu viele Bilder?";

/** Ticket 278: Bilder für den Nutzer, nur wenn `TURNED_BILDER_278` gesetzt ist. */
const BILDER_278 = process.env.TURNED_BILDER_278;

/** Startet eine Session zum Thema und wartet auf Turnys Frage. */
async function sessionStarten(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText(FRAGE)).toBeVisible();
}

async function sessionOeffnen(page: Page, ohneBilder = false) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herzinsuffizienz" } })).json());
  await page.request.post(`/api/themen/${thema.id}/lernziele`, {
    headers: ursprung,
    data: { lernziele: [{ wortlaut: "ein EKG lesen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  await page.reload();
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json());
    const plan: PlanSchritt[] = [{ nr: 1, name: "EKG", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const gespraech: Gespraech = {
    nachrichten: [],
    offen: { art: "lernzielfrage", text: FRAGE, eigenschaften: [] },
    dokumente: [],
    bewertungen: [],
    grobfragen: [],
    hinweise: [],
    nebenfragen: [],
    ...(ohneBilder ? { ohneBilder: true } : {}),
  };
  await page.route("**/api/sessions/*/gespraech", (route) => route.fulfill({ json: gespraech }));
  const geschickt: Geschickt[] = [];
  for (const ziel of ["turny", "nebenfragen"] as const)
    await page.route(`**/api/sessions/*/${ziel}`, async (route) => {
      const e = route.request().postDataJSON() as Omit<Geschickt, "ziel">;
      geschickt.push({ ...e, ziel });
      if (e.text === ZU_VIELE) {
        await route.fulfill({
          headers: { "content-type": "text/event-stream" },
          body: `event: fehler\ndata: ${JSON.stringify({ art: "fehler", code: "bilder_abgelehnt" })}\n\n`,
        });
        return;
      }
      const bild = e.skizzeId ? { skizzeId: e.skizzeId, ...(e.weitereSkizzen?.length ? { weitereSkizzen: e.weitereSkizzen } : {}) } : {};
      const nachricht = { id: crypto.randomUUID(), rolle: "turny" as const, text: "Ich sehe eine ST-Hebung.", sicherheit: null, zeitpunkt: new Date().toISOString() };
      if (ziel === "turny") gespraech.nachrichten.push({ ...nachricht, id: crypto.randomUUID(), rolle: "person", text: e.text, ...bild }, nachricht);
      else gespraech.nebenfragen?.push({ id: crypto.randomUUID(), zeitpunkt: nachricht.zeitpunkt, frage: e.text, rueckfrage: nachricht.text, gedanke: null, antwort: null, ...bild });
      await route.fulfill({
        headers: { "content-type": "text/event-stream" },
        body: `event: fertig\ndata: ${JSON.stringify({ art: "fertig", nachricht })}\n\n`,
      });
    });
  await sessionStarten(page);
  return geschickt;
}

/** Fügt ein Bild ein wie Ctrl+V nach einem Bildschirmfoto. 2000 Pixel breit, also grösser, als der Server annimmt. */
async function einfuegen(feld: Locator, hoehe = 800) {
  await feld.evaluate((ziel, bild) => {
    const daten = new DataTransfer();
    daten.items.add(new File([Uint8Array.from(atob(bild), (z) => z.charCodeAt(0))], "image.png", { type: "image/png" }));
    ziel.dispatchEvent(new ClipboardEvent("paste", { clipboardData: daten, bubbles: true, cancelable: true }));
  }, Buffer.from(pngBauen(2000, hoehe)).toString("base64"));
}

const geladen = (bild: Locator) => expect.poll(() => bild.evaluate((b: HTMLImageElement) => b.naturalWidth)).toBe(1568);

test("ein eingefügtes Bild liegt mit Kreuz über dem Feld, geht mit der Nachricht mit und steht nach dem Neuladen da", async ({
  person: { page },
}) => {
  const geschickt = await sessionOeffnen(page);
  const karte = page.getByRole("group", { name: de["bild.karte"] });
  const feld = page.getByRole("textbox", { name: de["schritt.eingabe"] });

  await einfuegen(feld);
  await expect(karte.getByRole("img")).toBeVisible();
  await karte.getByRole("button", { name: de["bild.entfernen"] }).click();
  await expect(karte).toHaveCount(0);

  await einfuegen(feld);
  await expect(karte).toHaveCount(1);
  await feld.fill("Ist das eine Hebung?");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await page.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(karte).toHaveCount(0);
  const imGespraech = page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("img", { name: de["skizze.bild"] });
  await geladen(imGespraech);
  expect(geschickt[0]).toMatchObject({ ziel: "turny", text: "Ist das eine Hebung?", eingefuegt: true });

  // In der Nebenfrage genügt das Bild ohne Text.
  await page.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  const neben = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await einfuegen(neben.getByRole("textbox", { name: de["nebenfrage.eingabe"] }));
  await expect(karte).toHaveCount(1);
  await neben.getByRole("button", { name: de["nebenfrage.fragen"], exact: true }).click();
  await expect(karte).toHaveCount(0);
  await geladen(neben.locator(".nebenfrage-du img"));
  expect(geschickt[1]).toMatchObject({ ziel: "nebenfragen", text: de["bild.text"] });
  expect(geschickt[1]?.skizzeId).not.toBe(geschickt[0]?.skizzeId);

  await page.reload();
  await sessionStarten(page);
  await geladen(imGespraech);
});

test("mehrere eingefügte Bilder liegen je mit Kreuz über dem Feld und gehen zusammen mit; lehnt der Anbieter sie ab, bleibt die Eingabe (Ticket 278)", async ({
  person: { page },
}) => {
  const geschickt = await sessionOeffnen(page);
  const karte = page.getByRole("group", { name: de["bild.karte"] });
  const feld = page.getByRole("textbox", { name: de["schritt.eingabe"] });
  const imGespraech = page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("img", { name: de["skizze.bild"] });

  for (const hoehe of [800, 600, 400, 1000]) await einfuegen(feld, hoehe);
  await expect(karte).toHaveCount(4);
  await karte.nth(1).getByRole("button", { name: de["bild.entfernen"] }).click();
  await expect(karte).toHaveCount(3);
  await feld.fill("Was haben die drei gemeinsam?");
  if (BILDER_278) await page.screenshot({ path: `${BILDER_278}/app-drei-bilder-ueber-dem-feld.png` });
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await page.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(karte).toHaveCount(0);
  await expect(imGespraech).toHaveCount(3);
  await geladen(imGespraech.nth(2));
  expect(geschickt[0]).toMatchObject({ ziel: "turny", text: "Was haben die drei gemeinsam?", eingefuegt: true });
  expect(new Set([geschickt[0]?.skizzeId, ...(geschickt[0]?.weitereSkizzen ?? [])]).size).toBe(3);
  if (BILDER_278) await page.screenshot({ path: `${BILDER_278}/app-drei-bilder-im-gespraech.png` });

  await einfuegen(feld);
  await einfuegen(feld, 600);
  await feld.fill(ZU_VIELE);
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await page.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(page.getByText(de["turny.bilder_abgelehnt"])).toBeVisible();
  await expect(feld).toHaveValue(ZU_VIELE);
  await expect(karte).toHaveCount(2);
  if (BILDER_278) await page.screenshot({ path: `${BILDER_278}/app-bilder-abgelehnt.png` });

  // In der Nebenfrage ebenso mehrere.
  await page.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  const neben = page.getByRole("region", { name: de["nebenfrage.titel"] });
  const nebenfeld = neben.getByRole("textbox", { name: de["nebenfrage.eingabe"] });
  await einfuegen(nebenfeld);
  await einfuegen(nebenfeld, 600);
  await expect(neben.getByRole("group", { name: de["bild.karte"] })).toHaveCount(2);
  if (BILDER_278) await page.screenshot({ path: `${BILDER_278}/app-nebenfrage-zwei-bilder.png` });
  await neben.getByRole("button", { name: de["nebenfrage.fragen"], exact: true }).click();
  await expect(neben.locator(".nebenfrage-du img")).toHaveCount(2);
  expect(geschickt.at(-1)?.weitereSkizzen).toHaveLength(1);
});

test("liest das gewählte Modell keine Bilder, nehmen Chat und Skizze keine an und sagen warum", async ({ person: { page } }) => {
  await sessionOeffnen(page, true);
  const grund = page.getByRole("status").filter({ hasText: de["bild.ohne_modell"] });

  await einfuegen(page.getByRole("textbox", { name: de["schritt.eingabe"] }));
  await expect(grund).toBeVisible();
  await expect(page.getByRole("group", { name: de["bild.karte"] })).toHaveCount(0);
  await grund.getByRole("button", { name: de["bild.hinweis_schliessen"] }).click();
  await expect(grund).toHaveCount(0);

  await page.getByRole("button", { name: de["skizze.hinzufuegen"] }).click();
  await page.getByRole("menuitem", { name: de["skizze.zeichnen"] }).click();
  await expect(grund).toBeVisible();
  await expect(page.getByRole("dialog", { name: de["skizze.titel"] })).toHaveCount(0);
});

test("die Einstellungen sagen bei einem Modell ohne Bilder, dass Bilder und Skizzen damit nicht gehen", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_schluessel"], exact: true }).click();
  await fenster.getByLabel(de["modellzugang.schluessel"]).fill("mistral-test-1234");
  await fenster.getByRole("combobox", { name: de["modelle.anbieter"] }).selectOption("mistral");
  const hinweis = fenster.getByText(de["modellzugang.ohne_bilder"]);
  await expect(hinweis).toHaveCount(0);

  // Ticket 331: Die Suche findet das Modell auch über seine Kennung.
  await fenster.getByRole("form", { name: de["modelle.station.sprach.name"], exact: true }).getByRole("button", { name: de["modelle.sprach.gut"] }).click();
  const suche = fenster.getByRole("combobox", { name: de["modellwahl.suchen"] });
  await suche.fill("codestral-2508");
  await expect(fenster.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await suche.press("Enter");
  await expect(hinweis).toBeVisible();
  await expect(hinweis).toContainText(de["modellzugang.ohne_bildbeschreibung"]);
});
