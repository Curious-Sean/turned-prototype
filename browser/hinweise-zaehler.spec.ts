import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 495, entschieden am 25.12.2026 vom Gründer: Im Fuss der Seitenleiste steht, wie viele Hinweise noch kommen. Ein
// Klick führt durch die restlichen. Ein Kreuz blendet den Zähler aus, die Hilfe wieder ein (04-oberflaeche.md, "Demo und
// Hinweise").

/** Zeigt den Zähler, den die Fixture ausblendet. Die Hinweise selbst bleiben aus: Der Zähler steht trotzdem da. */
async function zaehlerEin(page: Page, gesehen: string[]) {
  // Nur beim ersten Laden: Das Skript der Fixture läuft bei jedem Neuladen wieder und blendet den Zähler erneut aus.
  await page.addInitScript((ids) => {
    if (sessionStorage.getItem("zaehler-ein") !== null) return;
    sessionStorage.setItem("zaehler-ein", "1");
    localStorage.removeItem("turned-hinweise-zaehler-aus");
    localStorage.setItem("turned-hinweise", JSON.stringify(ids));
  }, gesehen);
  await page.reload();
}

/** Ein Klick neben die Seitenleiste schliesst sie. */
async function leisteSchliessen(page: Page) {
  await page.mouse.click((page.viewportSize()?.width ?? 1280) - 10, 300);
  await expect(page.getByRole("navigation", { name: de["kopf.menue"] })).toBeHidden();
}

/** Ticket 564: am Ende der Liste. Gelten sie als gesehen, bleiben Zahlen und Reihenfolge der Durchgänge unten gleich. */
const NEU_564 = ["gluecksrad", "lernsuche", "suche"];

const zaehler = (page: Page) => page.getByRole("navigation", { name: de["kopf.menue"] }).locator(".hinweis-zaehler");

test("der Zähler im Fuss der Seitenleiste nennt die restlichen Hinweise, in der Einzahl „Noch 1 Hinweis“", async ({ person: { page } }) => {
  await zaehlerEin(page, ["thema", "lernziele", "plan", "session", "antwort", ...NEU_564]);
  await leisteOeffnen(page);
  await expect(zaehler(page)).toContainText("Noch 8 Hinweise");
  const fuss = page.locator(".leiste-fuss");
  const [z, e] = [await zaehler(page).boundingBox(), await fuss.getByRole("button", { name: de["einstellungen.titel"] }).boundingBox()];
  expect(z?.y ?? 0).toBeLessThan(e?.y ?? 0);
});

const karte = (page: Page, id: string) => page.getByRole("dialog", { name: de[`hinweis.${id}.titel` as keyof typeof de], exact: true });

test("ein Klick führt durch die restlichen Hinweise: die Stelle umrandet, sonst der Weg dorthin mit dem Ort, der Zähler sinkt", async ({ person: { page } }) => {
  await zaehlerEin(page, ["thema", "lernziele", "plan", "session", "antwort", ...NEU_564]);
  await (await leisteOeffnen(page)).locator(".hinweis-zaehler").getByRole("button", { name: "Noch 8 Hinweise" }).click();
  await expect(page.getByRole("navigation", { name: de["kopf.menue"] })).toBeHidden();

  // Belege gibt es nur in einer Session: Umrandet ist der Weg dorthin, die Karte sagt, wo (Ticket 647).
  await expect(karte(page, "beleg")).toContainText(de["hinweis.beleg.wo"]);
  await expect(page.locator(".tour-ring")).toBeVisible();
  await karte(page, "beleg").getByRole("button", { name: de["hinweis.weiter"] }).click();
  await expect(karte(page, "abschliessen")).toBeVisible();
  await karte(page, "abschliessen").getByRole("button", { name: de["hinweis.schliessen"] }).click();
  await expect(page.locator(".hinweis-karte")).toHaveCount(0);

  // Gezeigt heisst gesehen.
  await (await leisteOeffnen(page)).locator(".hinweis-zaehler").getByRole("button", { name: "Noch 6 Hinweise" }).click();
  for (const id of ["wiederholen", "gross", "filter", "termin", "ordner"]) {
    await expect(karte(page, id)).toContainText(de[`hinweis.${id}.wo` as keyof typeof de]);
    await expect(page.locator(".tour-ring"), id).toBeVisible();
    await karte(page, id).getByRole("button", { name: de["hinweis.weiter"] }).click();
  }
  // "Gemeinsam lernen" steht auf der Übersicht: umrandet, als letzter ohne "Weiter".
  await expect(karte(page, "elearning")).toBeVisible();
  await expect(karte(page, "elearning")).not.toContainText(de["hinweis.elearning.wo"]);
  await expect(karte(page, "elearning").getByRole("button", { name: de["hinweis.weiter"] })).toHaveCount(0);
  const [ring, ort] = [await page.locator(".tour-ring").boundingBox(), await page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).boundingBox()];
  expect(Math.abs((ring?.x ?? 0) + 4 - (ort?.x ?? 99))).toBeLessThan(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".hinweis-karte")).toHaveCount(0);

  // Alle gesehen: Der Zähler ist weg.
  await leisteOeffnen(page);
  await expect(zaehler(page)).toHaveCount(0);
});

// Ticket 647, gemeldet am 29.12.2026 vom Gründer: Beim Durchgang fehlte etwa bei "Termin" der umrandete Bereich.
test("auf der Themenseite umrandet der Durchgang jeden Hinweis, „Termin“ auch bei schon eingetragener Prüfung", async ({ person: { page } }) => {
  const headers = { origin: new URL(page.url()).origin };
  const thema = (await (await page.request.post("/api/themen", { headers, data: { name: "Reizleitung", zweck: "pruefung" } })).json()) as { id: string };
  const datum = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
  await page.request.post("/api/termine", { headers, data: { name: "Prüfung", art: "pruefung", datum, themaId: thema.id } });
  await page.setViewportSize({ width: 1280, height: 500 });
  await zaehlerEin(page, []);
  await page.locator(".themenkarte").first().click();
  await expect(page.locator(".termine")).toContainText("Prüfung");
  await (await leisteOeffnen(page)).locator(".hinweis-zaehler").getByRole("button").first().click();
  const ohne: string[] = [];
  for (let n = 0; n < 16; n += 1) {
    const k = page.locator(".hinweis-karte");
    const name = (await k.getAttribute("aria-label")) ?? "";
    await page.waitForTimeout(400);
    if ((await page.locator(".tour-ring").count()) === 0) ohne.push(name);
    // Ticket 681: nie das Logo, dafür wechselt der Durchgang zur Übersicht.
    const [r, logo] = [await page.locator(".tour-ring").boundingBox(), await page.locator(".kopf .marke").boundingBox()];
    if (r && logo && Math.abs(r.x + 4 - logo.x) < 2 && Math.abs(r.y + 4 - logo.y) < 2) ohne.push(`${name}: Logo`);
    if (process.env["TURNED_BILDER_647"]) await page.screenshot({ path: `${process.env["TURNED_BILDER_647"]}/${String(n).padStart(2, "0")}.png` });
    if (name === de["hinweis.termin.titel"]) {
      const [ring, plus] = [await page.locator(".tour-ring").boundingBox(), await page.locator(".termine .kasten-plus").boundingBox()];
      expect(Math.abs((ring?.y ?? 0) + 4 - (plus?.y ?? 99))).toBeLessThan(2);
    }
    if (n < 15) await k.getByRole("button", { name: de["hinweis.weiter"] }).click();
  }
  expect(ohne).toEqual([]);
  await expect(page.locator("main:not(.themenseite) .startkasten")).toBeVisible();
});

async function hilfeHinweise(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();
  const hilfe = fenster.getByRole("group", { name: de["hilfe.titel"] });
  await hilfe.getByText(de["hilfe.hinweise"], { exact: true }).click();
  return { fenster, hilfe };
}

test("das Kreuz blendet den Zähler aus, die Hilfe wieder ein, „Alle Hinweise wieder zeigen“ bringt ihn nach dem letzten zurück", async ({ person: { page } }) => {
  await zaehlerEin(page, ["thema", "lernziele", "plan", "session", "antwort", "beleg", "abschliessen", "wiederholen", "gross", "filter", "termin", "ordner", ...NEU_564]);
  await leisteOeffnen(page);
  await expect(zaehler(page)).toContainText("Noch 1 Hinweis");
  await zaehler(page).getByRole("button", { name: de["hinweis.zaehler_ausblenden"] }).click();
  await expect(zaehler(page)).toHaveCount(0);
  await leisteSchliessen(page);

  const { fenster, hilfe } = await hilfeHinweise(page);
  const schalter = hilfe.getByRole("checkbox", { name: de["hilfe.hinweise_zaehler"] });
  await expect(schalter).not.toBeChecked();
  await schalter.check();
  await fenster.getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  await leisteOeffnen(page);
  await expect(zaehler(page)).toContainText("Noch 1 Hinweis");

  // Der letzte Hinweis im Durchgang, dann ist der Zähler weg.
  await zaehler(page).getByRole("button", { name: "Noch 1 Hinweis" }).click();
  await karte(page, "elearning").getByRole("button", { name: de["hinweis.schliessen"] }).click();
  await leisteOeffnen(page);
  await expect(zaehler(page)).toHaveCount(0);
  await leisteSchliessen(page);

  const wieder = await hilfeHinweise(page);
  await wieder.hilfe.getByRole("button", { name: de["hilfe.hinweise_wieder"] }).click();
  await wieder.fenster.getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  await leisteOeffnen(page);
  await expect(zaehler(page)).toContainText(/Noch \d+ Hinweise/);
});

// Ticket 506: Ist nichts fällig, zeigt der Hinweis den Weg zur grossen Ansicht. Ohne etwas darin bleibt er weg.
test("„Gross öffnen“ erscheint, wenn nichts fällig ist, aber eine Nacherzählung später kommt", async ({ person: { page } }) => {
  const TAG = 86_400_000;
  const vor = (tage: number) => new Date(Date.now() - tage * TAG).toISOString();
  const id = "00000000-0000-4000-8000-000000000009";
  const session = (faellig: string) => ({
    id, name: "Reizleitung", themaId: null, thema: null, datum: "2026-12-10", angelegtAm: vor(9), abgeschlossenAm: vor(8), faellig, schritte: ["A"],
    nacherzaehlungOffen: false, tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztNacherzaehlt: vor(2),
  });
  let sessions = [session(vor(1))];
  await page.route("**/api/wiederholen/sessions", (route) => route.fulfill({ json: sessions }));
  await page.addInitScript(() => {
    localStorage.removeItem("turned-hinweise-aus");
    localStorage.setItem("turned-hinweise", JSON.stringify(["thema", "wiederholen"]));
  });
  await page.reload();
  await expect(page.locator(".startkasten .start-zeile")).toHaveCount(1);
  await page.waitForTimeout(1500);
  await expect(karte(page, "gross")).toHaveCount(0);

  sessions = [session(vor(-14))];
  await page.reload();
  await expect(karte(page, "gross")).toContainText(de["hinweis.gross.text"]);
  if (process.env.TURNED_BILDER_506) {
    for (const breite of [390, 1280]) {
      await page.setViewportSize({ width: breite, height: 844 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.TURNED_BILDER_506}/hinweis-${String(breite)}.png` });
    }
  }
  // Ein Klick auf die Stelle geht durch.
  await page.locator(".startkasten").getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await expect(page.getByRole("list", { name: de["grosse_liste.spaeter"] })).toBeVisible();
});
