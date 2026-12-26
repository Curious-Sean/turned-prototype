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
  const kontext = await browser.newContext({ viewport: { width: 390, height: 800 }, locale: "de-CH" });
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

  const geschlossen = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().includes("/api/handykanal/"));
  await dialog.getByRole("button", { name: de["handyfoto.fertig"] }).click();
  await geschlossen;
  await expect(karten).toHaveCount(1);
  await handy.getByLabel(de["handyseite.waehlen"]).setInputFiles(FOTO);
  await expect(handy.getByRole("alert")).toHaveText(de["handyseite.abgelaufen"]);

  // Am Ende der Session ein neuer QR-Code. Der Server verwirft ihn hier wie nach 10 Minuten, der Dialog bietet den nächsten an.
  const zweiter = await qrCode(page, oeffnen);
  await page.request.delete(`/api/handykanal/${zweiter.id}`, { headers: { origin: new URL(page.url()).origin } });
  await expect(dialog.getByText(de["handyfoto.abgelaufen"])).toBeVisible();
  const dritter = await qrCode(page, () => dialog.getByRole("button", { name: de["handyfoto.neuer_code"] }).click());
  await (await handyOeffnen(browser, page, dritter)).getByLabel(de["handyseite.waehlen"]).setInputFiles([FOTO, FOTO]);
  await expect(karten).toHaveCount(3);
});
