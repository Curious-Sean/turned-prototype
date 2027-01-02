import type { Browser, Page } from "@playwright/test";
import { pngBauen } from "../test/png";
import { handykanalSchema, type Handykanal } from "../src/shared/schemas";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 505: Foto vom Handy per QR-Code. Computer und Handy sind zwei getrennte Browser, das Handy ist nicht angemeldet.

const FOTO = { name: "notizen.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(2000, 800)) };

/** Klickt `knopf` und liest Token und Schlüssel aus der Antwort, die der QR-Code zeigt. */
async function qrCode(page: Page, klick: () => Promise<void>): Promise<Handykanal> {
  const antwort = page.waitForResponse((r) => r.url().endsWith("/handykanal") && r.request().method() === "POST");
  await klick();
  const kanal = handykanalSchema.parse(await (await antwort).json());
  await expect(page.getByRole("img", { name: de["handyfoto.qr"] })).toBeVisible();
  return kanal;
}

async function handyOeffnen(browser: Browser, page: Page, { token, schluessel, adresse }: Handykanal): Promise<Page> {
  const kontext = await browser.newContext({ viewport: { width: 390, height: 800 }, locale: "de-CH", extraHTTPHeaders: {} });
  const handy = await kontext.newPage();
  const seite = await handy.goto(`${new URL("/foto", adresse ?? page.url()).href}#${token}.${schluessel}`);
  expect(seite?.headers()["referrer-policy"]).toBe("no-referrer");
  return handy;
}

test("ein Foto vom Handy erscheint über dem Eingabefeld, ein zweiter QR-Code nimmt ein weiteres", async ({ person: { page }, browser }) => {
  await sessionMitAntwort(page, "Schau dir das EKG an.", { art: "lernzielfrage", text: "Was zeigt das EKG?", eigenschaften: [] });
  const karten = page.getByRole("group", { name: de["bild.karte"] });
  const dialog = page.getByRole("dialog", { name: de["handyfoto.titel"] });
  const oeffnen = async () => {
    await page.getByRole("button", { name: de["skizze.hinzufuegen"], exact: true }).click();
    await page.getByRole("menuitem", { name: de["handyfoto.titel"] }).click();
  };

  const erster = await qrCode(page, oeffnen);
  const handy = await handyOeffnen(browser, page, erster);
  await expect(handy.getByRole("heading", { name: de["handyseite.titel"] })).toBeVisible();
  // Die Kamera ohne Foto geschlossen, so wie der Browser es meldet. Das nächste Foto räumt den Hinweis weg.
  const schwarz = handy.getByText(de["handyseite.kamera_schwarz"]);
  await expect(schwarz).toHaveCount(0);
  await handy.getByLabel(de["handyseite.aufnehmen"]).dispatchEvent("cancel");
  await expect(schwarz).toBeVisible();
  if (process.env.TURNED_BILDER_505) await handy.screenshot({ path: `${process.env.TURNED_BILDER_505}/handy-kamera.png` });
  await handy.getByLabel(de["handyseite.aufnehmen"]).setInputFiles(FOTO);
  await expect(schwarz).toHaveCount(0);
  await expect(handy.getByText(de["handyseite.stand_gesendet"], { exact: true })).toBeVisible();
  await expect(dialog.getByText(de["handyfoto.angekommen_eins"])).toBeVisible();
  if (process.env.TURNED_BILDER_505) {
    await page.screenshot({ path: `${process.env.TURNED_BILDER_505}/computer.png` });
    await handy.screenshot({ path: `${process.env.TURNED_BILDER_505}/handy.png` });
  }

  // Ticket 702: Der QR-Code gilt nach dem Schliessen des Fensters weiter.
  await dialog.getByRole("button", { name: de["handyfoto.fertig"] }).click();
  await expect(karten).toHaveCount(1);
  await handy.getByLabel(de["handyseite.waehlen"]).setInputFiles(FOTO);
  await expect(karten).toHaveCount(2);
  await oeffnen();
  await expect(dialog.getByText(de["handyfoto.angekommen"].replace("{n}", "2"))).toBeVisible();

  // Der Server verwirft ihn hier wie nach langem Schlaf des Computers, der Dialog bietet den nächsten an.
  await page.request.delete(`/api/handykanal/${erster.id}`, { headers: { origin: new URL(page.url()).origin } });
  await expect(dialog.getByText(de["handyfoto.abgelaufen"])).toBeVisible();
  const dritter = await qrCode(page, () => dialog.getByRole("button", { name: de["handyfoto.neuer_code"] }).click());
  await (await handyOeffnen(browser, page, dritter)).getByLabel(de["handyseite.waehlen"]).setInputFiles([FOTO, FOTO]);
  await expect(karten).toHaveCount(4);

  // Wer die Session verlässt, beendet ihn.
  await dialog.getByRole("button", { name: de["handyfoto.fertig"] }).click();
  const beendet = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().endsWith(`/api/handykanal/${dritter.id}`));
  await page.getByRole("button", { name: de["pomodoro.anhalten"], exact: true }).first().click();
  await beendet;
});

test("solange die Verbindung entsteht, steht es im Dialog, und nach einem Fehlschlag geht es mit \"Erneut versuchen\" weiter", async ({ person: { page } }) => {
  await sessionMitAntwort(page, "Schau dir das EKG an.", { art: "lernzielfrage", text: "Was zeigt das EKG?", eigenschaften: [] });
  const dialog = page.getByRole("dialog", { name: de["handyfoto.titel"] });
  // Wie in der App ohne Internet: Der Server antwortet erst nach einer Weile, dann ohne Verbindung.
  let antworten: () => void = () => undefined;
  const gewartet = new Promise<void>((weiter) => { antworten = weiter; });
  let anfragen = 0;
  await page.route("**/handykanal", async (route) => {
    // Zuerst entsteht die Verbindung noch, der Dialog fragt von selbst weiter.
    if (++anfragen > 1) await gewartet;
    await route.fulfill({ status: 503, json: { code: anfragen > 1 ? "tunnel_nicht_bereit" : "tunnel_verbindet" } });
  }, { times: 2 });
  await page.getByRole("button", { name: de["skizze.hinzufuegen"], exact: true }).click();
  await page.getByRole("menuitem", { name: de["handyfoto.titel"] }).click();
  await expect(dialog.getByRole("status")).toHaveText(de["handyfoto.verbindet"]);
  if (process.env.TURNED_BILDER_505) await page.screenshot({ path: `${process.env.TURNED_BILDER_505}/verbindet.png` });
  antworten();
  await expect(dialog.getByRole("status")).toHaveText(de["handyfoto.nicht_bereit"]);
  if (process.env.TURNED_BILDER_505) await page.screenshot({ path: `${process.env.TURNED_BILDER_505}/fehlschlag.png` });
  await qrCode(page, () => dialog.getByRole("button", { name: de["handyfoto.nochmals"] }).click());
});

test("bis Cloudflare bereit ist, geht es über das WLAN, und das verbundene Handy lädt danach weiter hoch", async ({ person: { page }, browser }) => {
  await sessionMitAntwort(page, "Schau dir das EKG an.", { art: "lernzielfrage", text: "Was zeigt das EKG?", eigenschaften: [] });
  const dialog = page.getByRole("dialog", { name: de["handyfoto.titel"] });
  const karten = page.getByRole("group", { name: de["bild.karte"] });
  let bereit = false;
  await page.route("**/handykanal", async (route) => {
    if (bereit) return route.fallback();
    await new Promise((weiter) => setTimeout(weiter, 300));
    return route.fulfill({ status: 503, json: { code: "tunnel_verbindet" } });
  });
  // Der Testserver kennt kein WLAN. Den QR-Code liefert der gewöhnliche Weg, als käme er aus dem WLAN.
  let fehlt = true;
  await page.route("**/handykanal/wlan", async (route) => {
    if (fehlt) return route.fulfill({ status: 503, json: { code: "wlan_fehlt" } });
    const url = new URL(route.request().url());
    const antwort = await route.fetch({ url: url.href.replace(/\/wlan$/, "") });
    return route.fulfill({ status: 201, json: { ...(await antwort.json() as Handykanal), adresse: url.origin.replace("localhost", "127.0.0.1") } });
  });
  await page.getByRole("button", { name: de["skizze.hinzufuegen"], exact: true }).click();
  await page.getByRole("menuitem", { name: de["handyfoto.titel"] }).click();
  await expect(dialog.getByText(de["handyfoto.wlan_hinweis"])).toBeVisible();
  await page.screenshot({ path: "browser/ergebnisse/bilder-761/verbindet.png" });
  const wlan = dialog.getByRole("button", { name: de["handyfoto.wlan"] });
  await wlan.click();
  await expect(dialog.getByText(de["handyfoto.wlan_fehlt"])).toBeVisible();

  fehlt = false;
  const antwort = page.waitForResponse((r) => r.url().endsWith("/handykanal/wlan"));
  await wlan.click();
  const kanal = handykanalSchema.parse(await (await antwort).json());
  await expect(dialog.getByText(de["handyfoto.wlan_bis"])).toBeVisible();
  await page.screenshot({ path: "browser/ergebnisse/bilder-761/wlan.png" });
  const handy = await handyOeffnen(browser, page, { ...kanal, adresse: null });
  await handy.getByLabel(de["handyseite.waehlen"]).setInputFiles(FOTO);
  await expect(dialog.getByText(de["handyfoto.angekommen_eins"])).toBeVisible();

  bereit = true;
  await expect(dialog.getByText(de["handyfoto.wlan_bis"])).toHaveCount(0);
  await expect(dialog.getByRole("img", { name: de["handyfoto.qr"] })).toBeVisible();
  await handy.getByLabel(de["handyseite.waehlen"]).setInputFiles(FOTO);
  await dialog.getByRole("button", { name: de["handyfoto.fertig"] }).click();
  await expect(karten).toHaveCount(2);
});
