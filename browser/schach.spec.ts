import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import type { Page } from "@playwright/test";
import type { SchachAntwort } from "../src/shared/schemas";
import { de, expect, kartenEinfuegen, test } from "./fixtures";

// Ticket 626: Schach gegen den Bot, von der Streak-Seite bis zum ausgeführten Zug (03-lernablauf.md, "Schach").

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const BILDER = process.env.TURNED_BILDER ? `${homedir()}/bilder-626` : null;

async function bild(page: Page, name: string) {
  if (!BILDER) return;
  mkdirSync(BILDER, { recursive: true });
  await page.screenshot({ path: `${BILDER}/${name}.png` });
}

/** Eine Person braucht zum Spielen mindestens eine Karte. */
async function karteAnlegen(page: Page) {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Niere" } })).json()) as { id: string };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: { lernziele: [{ wortlaut: "die Filtration erklären", denkstufe: "understand", erkennbarAn: "" }] },
    })
  ).json()) as { id: string; kurznummer: string }[];
  return (await kartenEinfuegen(ziele, [{ frage: "Was treibt die Filtration an?", antwort: "Der Filtrationsdruck." }])) as { id: string }[];
}

test("eine Karte schaltet den Zug frei, die Partie bleibt nach dem Neuladen", async ({ person: { page } }) => {
  const [karte] = await karteAnlegen(page);
  await page.request.patch(`/api/karten/${karte?.id ?? ""}`, { headers: ORIGIN, data: { gesperrt: true } });

  async function schachOeffnen() {
    await page.reload();
    await page.locator(".streak-knopf").click();
    await bild(page, "1-streak");
    await page.getByRole("button", { name: de["schach.spielen"], exact: true }).click();
  }
  const feld = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });

  await schachOeffnen();
  await expect(page.getByRole("button", { name: de["schach.beginnen"] })).toBeVisible();
  await bild(page, "2-wahl");
  await page.getByRole("button", { name: "3 Min", exact: true }).click();
  await page.getByRole("button", { name: de["schach.beginnen"] }).click();
  await feld("e2").click();
  await bild(page, "3-gewaehlt");
  // Mit der Tastatur zwei Felder nach oben.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Was treibt die Filtration an?")).toBeVisible();
  await bild(page, "4-karte");

  await schachOeffnen();
  await page.getByRole("textbox", { name: de["wiederholen.antwort"] }).fill("Der Druck");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("100");
  await page.getByRole("button", { name: de["wiederholen.senden"] }).click();
  await bild(page, "5-aufgedeckt");
  await page.setViewportSize({ width: 390, height: 800 });
  await bild(page, "6-handy-karte");
  await page.getByRole("button", { name: de["wiederholen.ergebnis.richtig"] }).click();
  // Ticket 651: Der eigene Zug ist sofort zu sehen, der Bot zieht erst nach 1 bis 3 Sekunden.
  await expect(page.getByRole("heading", { name: de["schach.bot_am_zug"] })).toBeVisible();
  await expect(feld("e4")).toHaveAccessibleName(/Bauer weiss/);
  await expect(page.locator(".schach-uhr")).toHaveClass(/steht/);
  await bild(page, "7-bot-denkt");
  await expect(page.getByRole("heading", { name: de["schach.am_zug"] })).toBeVisible();
  await expect(feld("e4")).toHaveAccessibleName(/Bauer weiss/);
  await bild(page, "7-handy-brett");
  await page.setViewportSize({ width: 1280, height: 800 });
  await bild(page, "8-nach-zug");

  // Ticket 641: Der Rückblick zeigt frühere Stellungen, mit Klick und Pfeiltaste, und lässt dort nicht ziehen.
  await page.getByRole("button", { name: de["schach.zug_zurueck"] }).click();
  await page.getByRole("heading", { name: de["schach.am_zug"] }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(feld("e2")).toHaveAccessibleName(/Bauer weiss/);
  await bild(page, "9-rueckblick");
  await feld("e2").click();
  await expect(feld("e2")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: de["schach.zur_partie"] }).click();
  await expect(feld("e4")).toHaveAccessibleName(/Bauer weiss/);

  await page.getByRole("button", { name: de["schach.aufgeben"] }).click();
  await page.getByRole("button", { name: de["schach.aufgeben_sicher"] }).click();
  await expect(page.getByRole("heading", { name: /Verloren/ })).toBeVisible();
  await bild(page, "10-ende");
  await page.getByRole("button", { name: de["schach.revanche"] }).click();
  await expect(page.getByRole("heading", { name: de["schach.am_zug"] })).toBeVisible();
  await expect(feld("e2")).toHaveAccessibleName(/Bauer weiss/);
});

// Ticket 653: Das Matt kommt abgefangen, eine ganze Partie spielt der Test nicht.
test("Schachmatt: der König fällt, der andere trägt die Krone, Turny jubelt nur beim eigenen Sieg", async ({ person: { page } }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const enden = {
    w: "rnb1kbnr/pppp1Qpp/8/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4",
    b: "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3",
  };
  let matt: SchachAntwort | null = null;
  let sieger: "w" | "b" = "w";
  await page.route("**/api/schach/aufgeben", async (route) => {
    const { stand } = (await (await route.fetch()).json()) as SchachAntwort;
    if (!stand) throw new Error("Keine Partie");
    const fen = enden[sieger];
    matt = { stand: { ...stand, fen, stellungen: [...stand.stellungen, fen], letzterZug: null, botDenktMs: 0, ende: { art: "matt", sieger } } };
    await route.fulfill({ json: matt });
  });
  await page.route("**/api/schach", (route) => (route.request().method() === "GET" && matt ? route.fulfill({ json: matt }) : route.fallback()));

  async function schachOeffnen() {
    await page.reload();
    await page.locator(".streak-knopf").click();
    await page.getByRole("button", { name: de["schach.spielen"], exact: true }).click();
  }
  async function beenden() {
    await page.getByRole("button", { name: de["schach.aufgeben"] }).click();
    await page.getByRole("button", { name: de["schach.aufgeben_sicher"] }).click();
  }
  const jubel = page.locator(".schach-jubel");
  const bewegt = () => page.locator(".schach-tisch").evaluate((el) => el.getAnimations({ subtree: true }).length);

  await karteAnlegen(page);
  await schachOeffnen();
  await page.getByRole("button", { name: de["schach.beginnen"] }).click();
  await beenden();
  await expect(page.getByRole("heading", { name: /Gewonnen/ })).toBeVisible();
  await expect(jubel).toBeVisible();
  await expect(page.locator(".schach-feld.matt")).toHaveAccessibleName(/^e8/);
  await expect(page.locator(".schach-feld:has(.schach-krone)")).toHaveAccessibleName(/^e1/);
  expect(await bewegt()).toBeGreaterThan(0);
  if (BILDER) {
    for (const [i, ms] of [300, 350, 400, 500, 300].entries()) {
      await page.waitForTimeout(ms);
      await bild(page, `11-matt-${String(i)}`);
    }
  }

  // Schon beendet geöffnet: dasselbe Bild ohne Bewegung.
  await schachOeffnen();
  await expect(page.locator(".schach-feld.matt")).toBeVisible();
  await expect(jubel).toBeVisible();
  expect(await bewegt()).toBe(0);
  await page.setViewportSize({ width: 390, height: 800 });
  await bild(page, "12-matt-still-handy");

  sieger = "b";
  matt = null;
  await page.getByRole("button", { name: de["schach.revanche"] }).click();
  await beenden();
  await expect(page.getByRole("heading", { name: /Verloren/ })).toBeVisible();
  await expect(page.locator(".schach-feld.matt")).toHaveAccessibleName(/^e1/);
  await expect(jubel).toHaveCount(0);
  await page.waitForTimeout(BILDER ? 2000 : 0);
  await bild(page, "13-verloren-handy");
});
