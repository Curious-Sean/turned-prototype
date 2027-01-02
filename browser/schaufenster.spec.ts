import { execFileSync } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { de as deBuch } from "../src/shared/woerterbuch/de";
import { en as enBuch } from "../src/shared/woerterbuch/en";
import { TEXTE } from "../src/schaufenster/texte";
import antwortenDe from "../src/schaufenster/antworten.de.json" with { type: "json" };
import antwortenEn from "../src/schaufenster/antworten.en.json" with { type: "json" };

// Ticket 497: das gebaute Schaufenster, per Doppelklick und von einem Webserver, der nur Dateien ausliefert. Bei jedem
// Weg zählt mit, ob eine Anfrage den Ordner verlässt.

/** Bilder für den Nutzer, nur wenn `TURNED_BILDER_497` gesetzt ist, mit der Breite aus `TURNED_BREITE_497`. */
const BILDER = process.env.TURNED_BILDER_497;
const BREITE = Number(process.env.TURNED_BREITE_497 ?? "1280");
const ORDNER = resolve("dist/schaufenster");
const ARTEN: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".woff2": "font/woff2" };

let server: Server;
let webserver = "";
/** Was neuste-version.php antwortet, siehe Ticket 680. Leer heisst: Der Server kennt keine Version. */
let neusteVersion = "";
test.describe.configure({ mode: "serial" });
// Ein englischer Browser: Ohne Wahl steht trotzdem Deutsch da.
test.use({ locale: "en-US", viewport: { width: BREITE, height: BREITE < 600 ? 844 : 800 } });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  execFileSync(process.execPath, ["--import", "tsx", "scripts/schaufenster/bauen.ts"], { stdio: "pipe" });
  server = createServer((anfrage, antwort) => {
    const pfad = join(ORDNER, decodeURIComponent(new URL(anfrage.url ?? "/", "http://x").pathname));
    if (!extname(pfad) || !existsSync(pfad)) {
      antwort.writeHead(404).end();
      return;
    }
    if (extname(pfad) === ".php") {
      antwort.setHeader("content-type", "text/javascript").end(`window.NEUSTE_VERSION = ${JSON.stringify(neusteVersion)};`);
      return;
    }
    antwort.setHeader("content-type", ARTEN[extname(pfad)] ?? "application/octet-stream");
    createReadStream(pfad).pipe(antwort);
  });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  webserver = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`;
});
test.afterAll(() => {
  server.close();
});

/** Sammelt, was nicht aus dem Ordner kommt, und jede Anfrage, die etwas mitschickt. */
function mithoeren(page: Page, basis: string): string[] {
  const fremd: string[] = [];
  page.on("request", (r) => {
    if (/^(data|blob):/.test(r.url())) return;
    if (!r.url().startsWith(basis) || r.method() !== "GET" || r.url().includes("/api/")) fremd.push(`${r.method()} ${r.url()}`);
  });
  page.on("websocket", (w) => fremd.push(w.url()));
  page.on("pageerror", (f) => fremd.push(f.message));
  page.on("console", (m) => {
    if (m.type() === "error") fremd.push(m.text());
  });
  return fremd;
}

async function demoDurchspielen(page: Page, app: FrameLocator, sprache: "de" | "en", bilder: boolean) {
  const buch = sprache === "de" ? deBuch : enBuch;
  const eigen = TEXTE[sprache];
  const antworten: Record<string, string | undefined> = sprache === "de" ? antwortenDe : antwortenEn;
  let bild = 0;
  const knipsen = async (name: string) => {
    bild += 1;
    if (!BILDER || !bilder) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${BILDER}/${String(BREITE)}-${String(bild).padStart(2, "0")}-${name}.png` });
  };
  const demo = app.getByRole("dialog", { name: buch["demo.titel"] });
  const station = async (id: string) => {
    await expect(demo).toContainText(buch[`demo.${id}.titel` as keyof typeof buch], { timeout: 30_000 });
    await knipsen(id);
  };
  await knipsen("begruessung");
  await app.getByRole("button", { name: buch["begruessung.starten"] }).click();
  await station("start");
  // Ticket 643: Die Hand zeigt auf den Knopf, den die Karte nennt.
  const zeigtAuf = async (ziel: Locator) => {
    await expect(async () => {
      const ring = await app.locator(".demo-druck").boundingBox();
      const knopf = await ziel.boundingBox();
      expect(Math.abs((ring?.x ?? 0) + (ring?.width ?? 0) / 2 - (knopf?.x ?? -99) - (knopf?.width ?? 0) / 2)).toBeLessThan(6);
      expect(Math.abs((ring?.y ?? 0) + (ring?.height ?? 0) / 2 - (knopf?.y ?? -99) - (knopf?.height ?? 0) / 2)).toBeLessThan(6);
    }).toPass({ timeout: 10_000 });
    await expect(app.locator(".demo-hand svg")).toBeVisible();
  };
  await zeigtAuf(app.getByRole("button", { name: buch["kopf.neu"] }));
  await app.getByRole("button", { name: buch["kopf.neu"] }).click();
  await station("neuesThema");
  await app.getByRole("menuitem", { name: buch["kopf.neu.thema"] }).click();
  await station("thema");
  const thema = app.getByRole("dialog", { name: buch["neues_thema.titel"] });
  await zeigtAuf(thema.getByRole("textbox", { name: buch["neues_thema.name"] }));
  await thema.getByRole("textbox", { name: buch["neues_thema.name"] }).fill(buch["probe.thema"]);
  await zeigtAuf(thema.getByRole("button", { name: buch["neues_thema.weiter"] }));
  await thema.getByRole("button", { name: buch["neues_thema.weiter"] }).click();
  await station("rahmen");
  await thema.getByRole("button", { name: buch["neues_thema.weiter"] }).click();
  await station("material");
  await expect(demo.locator(".demo-warten")).toBeHidden();
  await expect(thema).toContainText(eigen.keineDateien);
  await expect(thema.getByRole("checkbox", { name: buch["probe.waehlen"] })).toBeChecked();
  await thema.getByRole("button", { name: buch["neues_thema.weiter"] }).click();
  await station("lernziele");
  await expect(thema.locator("input[type=checkbox]").first()).toBeVisible();
  await thema.getByRole("button", { name: buch["neues_thema.anlegen"] }).click();
  await station("session");
  await app.locator('[data-tour="neue-session"]').click();
  const session = app.getByRole("dialog", { name: buch["neue_session.titel"] });
  await station("sessionWeiter");
  await session.getByRole("button", { name: buch["neue_session.weiter"] }).click();
  await station("plan");
  await session.getByRole("button", { name: buch["neue_session.plan_erstellen"] }).click();
  await station("ablenkung");
  await app.getByRole("dialog", { name: buch["ablenkung.titel"] }).getByRole("button", { name: buch["ablenkung.trotzdem"] }).click();
  await station("antwort");

  const form = app.locator(".zug-form:has(.sicher-regler)");
  const feld = form.getByRole("textbox", { name: buch["schritt.eingabe"] });
  // Bis hier rief die Demo nichts ab, was der Nachbau nicht kennt.
  await expect(app.locator(".schaufenster-meldung")).toHaveCount(0);
  // Ticket 527: Nebenfrage, Kontext und "Session anpassen" gehören nicht zur Demo und reagieren nicht.
  const kontext = app.locator(".schritt .zug-knoepfe-aussen button").last();
  // Am Handy rollt die Demo die Seite noch. `force` wartet nicht darauf, also erst warten, bis der Knopf stillsteht.
  await expect(async () => {
    const vorher = JSON.stringify(await kontext.boundingBox());
    await page.waitForTimeout(400);
    expect(JSON.stringify(await kontext.boundingBox())).toBe(vorher);
  }).toPass();
  await kontext.click({ force: true });
  await expect(kontext).not.toHaveAttribute("aria-expanded", "true");
  await expect(app.locator(".schaufenster-meldung")).toHaveText(eigen.nichtVerfuegbar);
  await app.locator(".schaufenster-meldung").evaluate((m) => { m.remove(); });
  // Ticket 527: genau zwei Antworten, zuerst "Weiss nicht", dann die halb richtige, die fest im Feld steht.
  await expect(feld).toHaveText("");
  await form.getByRole("button", { name: buch["schritt.weiss_nicht"] }).click();
  await station("naechste");
  await expect(feld).toHaveText(antworten.w ?? "", { timeout: 30_000 });
  await expect(feld).toHaveAttribute("aria-readonly", "true");
  await form.getByRole("slider", { name: buch["schritt.sicherheit"] }).fill("70");
  await zeigtAuf(form.getByRole("button", { name: buch["schritt.senden"] }));
  await knipsen("zweite-antwort");
  await form.getByRole("button", { name: buch["schritt.senden"] }).click();
  await station("beleg");
  await app.locator(".schritt button.beleg:not([disabled])").last().click();
  await station("ausschnitt");
  // Ist Turny fertig, zeichnet die App die Nachricht neu, ein offener Beleg geht dabei zu. Dann zeigt die Station wieder
  // auf den Beleg.
  // Hat der Klick schon gewirkt, klickt der Test nicht nochmals: Die Demo ist dann weiter und meldet "nicht verfügbar".
  const pdfReiter = app.locator(".schritt-reiter > [role=tab]:nth-of-type(2)");
  await expect(async () => {
    if ((await pdfReiter.getAttribute("aria-selected", { timeout: 1000 })) === "true") return;
    if ((await app.locator(".beleg-ausschnitt").count()) === 0) await app.locator(".schritt button.beleg:not([disabled])").last().click();
    // Solange der Ausschnitt lädt, steht "…" da. Ein Klick dann öffnet das PDF ohne Stelle.
    await expect(app.locator(".beleg-ausschnitt").first()).not.toHaveText("…", { timeout: 3000 });
    await app.locator(".beleg-ausschnitt").first().click({ timeout: 5000 });
    await expect(pdfReiter).toHaveAttribute("aria-selected", "true", { timeout: 5000 });
  }).toPass({ timeout: 45_000 });
  await expect(app.locator("canvas").first()).toBeVisible({ timeout: 20_000 });
  // Die Aufnahme nennt eine Seite, der Viewer springt dorthin.
  await expect(app.getByText(/(S|p)\. 3 \/ 4/)).toBeVisible();
  if (BILDER) await page.waitForTimeout(700);
  await knipsen("pdf");
  await station("pomodoro");
  await app.getByRole("button", { name: buch["pomodoro.oeffnen"] }).click();
  const fenster = app.getByRole("dialog", { name: buch["pomodoro.titel"] });
  await station("abschliessen");
  await fenster.getByRole("button", { name: buch["abschluss.abschliessen"], exact: true }).click();
  await station("bestaetigen");
  await fenster.getByRole("dialog", { name: buch["abschluss.frage"] }).getByRole("button", { name: buch["abschluss.abschliessen"], exact: true }).click();
  // Ticket 515: Nach "Abschliessen" geht es gleich zur Übersicht, ohne letzte Frage, Nacherzählung und Reibungsfrage.
  await station("wiederholen");
  await expect(app.locator("main:not(.themenseite) > .start-spalten")).toBeVisible();
  await expect(app.locator(".pomodoro-fenster")).toHaveCount(0);
  await demo.getByRole("button", { name: buch["demo.weiter"] }).click();
  // Ticket 529: Die Person öffnet die Seitenleiste selbst, nach "Ordner" geht sie wieder zu.
  await station("leiste");
  await app.getByRole("button", { name: buch["kopf.menue"], exact: true }).click();
  for (const id of ["ordner", "termine"]) {
    await expect(app.locator(".leiste")).toHaveCount(id === "ordner" ? 1 : 0);
    await station(id);
    await demo.getByRole("button", { name: buch[id === "termine" ? "demo.fertig" : "demo.weiter"] }).click();
  }
  await expect(demo).toHaveCount(0);
  // Auf dem ganzen Weg kam kein Hinweis, etwa "nicht verfügbar".
  await expect(app.locator(".schaufenster-meldung")).toHaveCount(0);
  await knipsen("uebersicht");
  // Ticket 527: Nach der Demo bewegt sich die Person frei. Eine Ansicht bleibt offen, bis sie zurückgeht.
  for (const [name, oeffner] of [
    ["thema", app.locator(".themenkarte")],
    ["streak", app.locator(".streak-knopf")],
    // Ticket 698: In der App heisst der Knopf anders, das Schaufenster behält seinen Text.
    ["gemeinsam", app.getByRole("button", { name: sprache === "de" ? "Gemeinsam lernen: Challenges und E-Learnings" : "Learn together: challenges and e-learnings" })],
  ] as const) {
    await oeffner.click();
    await expect(app.locator("main:not(.themenseite) > .start-spalten")).toHaveCount(0);
    await page.waitForTimeout(1200);
    await expect(app.locator("main:not(.themenseite) > .start-spalten")).toHaveCount(0);
    await knipsen(name);
    await app.locator(".kopf .marke").click();
    await expect(app.locator("main:not(.themenseite) > .start-spalten")).toBeVisible();
  }
  await expect(app.locator(".schaufenster-meldung")).toHaveCount(0);
  await app.getByRole("button", { name: buch["kopf.menue"], exact: true }).click();
  const zeile = app.locator(".leiste .zeile", { hasText: eigen.ordner }).first();
  await zeile.hover();
  await knipsen("leiste");
}

for (const [wo, sprache] of [
  ["per Doppelklick", "de"],
  ["vom Webserver", "en"],
] as const) {
  test(`Die Demo läuft ${wo} bis zum Schluss, ohne eine Anfrage nach aussen (${sprache})`, async ({ page }) => {
    test.setTimeout(150_000);
    const basis = wo === "vom Webserver" ? webserver : `${pathToFileURL(ORDNER).href}/`;
    const fremd = mithoeren(page, basis);
    await page.goto(`${basis}schaufenster.html`);
    await expect(page.locator("#hinweis")).toContainText("Simulation");
    if (sprache === "en") await page.getByRole("button", { name: "EN", exact: true }).click();
    await demoDurchspielen(page, page.frameLocator("#app"), sprache, sprache === "de");
    expect(fremd).toEqual([]);
  });
}

test("Die Landingpage steht ohne Wahl deutsch da, die Wahl gilt auch im Schaufenster", async ({ page }) => {
  const fremd = mithoeren(page, webserver);
  // Ticket 532: Der Text steht schon im Quelltext, bevor ein Skript läuft, und wechselt mit der Sprache.
  const quelltext = await (await page.request.get(`${webserver}index.html`)).text();
  expect(quelltext).toContain("<h1>Turned: Der KI-Tutor, der fragt statt antwortet</h1>");
  expect(quelltext).toContain("Turned ist ein Lernprogramm für deinen Computer");
  await page.goto(`${webserver}index.html`);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("#textfassung h1")).toHaveText("Turned: The AI tutor that asks instead of answering");
  await page.goto(`${webserver}schaufenster.html`);
  await expect(page.locator("#hinweis")).toContainText("simulation");
  await page.locator("#zurueck").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // Aus der Demo zurück geht es ins Archiv, nicht vor die Tür.
  await expect(page.locator('[data-box="win"]')).toBeInViewport();
  expect(fremd).toEqual([]);
});

test("Durch die Tür geht es ohne Pause", async ({ page }) => {
  await page.goto(`${webserver}index.html`);
  const fassade = page.locator(".aussenSvg");
  await expect(page.locator("#menueBtn")).toBeHidden();
  await page.locator('[data-ein="still"]').click();
  // Ticket 537: Die Kamera fährt schon, solange die Tür noch aufgeht. Vorher stand das Bild gut eine Sekunde still.
  await expect(fassade).not.toHaveAttribute("style", /scale\(1\.0000\)/, { timeout: 1800 });
  await expect(page.locator("#st0")).toHaveClass(/hinein/, { timeout: 30_000 });
});

// Ticket 625: Das Paket vor der Tür führt ins Archiv, dort liegt das Programm in einer Box.
for (const [geraet, viewport] of [
  ["Computer", { width: 1440, height: 810 }],
  ["Handy", { width: 390, height: 780 }],
] as const) {
  test(`Vom Paket über die Box zum Download und zur Demo (${geraet})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const fremd = mithoeren(page, webserver);
    await page.goto(`${webserver}index.html?sprache=en`);
    await page.locator(".paket").click();
    // Ticket 689: Über das Haus oben rechts geht es in jeden Stock.
    await page.getByRole("button", { name: "Floors" }).click();
    await expect(page.getByRole("button", { name: "Archive", exact: true })).toHaveAttribute("aria-current", "true");
    await page.getByRole("button", { name: "Basement", exact: true }).click();
    await expect(page.locator("#st3")).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator("#haus")).toBeHidden();
    await page.getByRole("button", { name: "Floors" }).click();
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    const akte = page.getByRole("dialog");
    await page.locator('[data-fach="0"]').click();
    await expect(akte).toContainText("ChatGPT plan");
    await akte.getByRole("button", { name: "Close" }).click();
    await expect(akte).toHaveCount(0);
    await page.locator('[data-box="mac"]').click();
    await expect(akte).toContainText("Turned for Mac");
    await page.keyboard.press("Escape");
    await expect(akte).toHaveCount(0);
    await page.locator('[data-box="win"]').click();
    await expect(akte).toContainText("Turned for Windows");
    // Neben die Akte geklickt, geht sie zu.
    await page.locator("#akte").click({ position: { x: 4, y: 4 } });
    await expect(akte).toHaveCount(0);
    await page.locator('[data-box="win"]').click();
    if (geraet === "Handy") await expect(akte.getByRole("button", { name: "Send myself the link" })).toBeVisible();
    else await expect(akte.getByRole("link", { name: "Download", exact: true })).toBeVisible();
    await akte.getByRole("button", { name: "Open the demo" }).click();
    await expect(page).toHaveURL(/schaufenster\.html\?sprache=en/);
    expect(fremd).toEqual([]);
  });
}

test("Jeder Knopf lädt die Datei, die neben ihm beschrieben ist", async ({ page }) => {
  await page.goto(`${webserver}index.html`);
  await page.locator(".paket").click();
  for (const [box, namen] of [
    ["win", { Herunterladen: /Turned-Setup-[\d.]+\.exe$/ }],
    ["mac", { "Herunterladen für Apple-Chip": /-Mac-Apple-Chip\.zip$/, "Herunterladen für Intel": /-Mac-Intel\.zip$/ }],
  ] as const) {
    await page.locator(`[data-box="${box}"]`).click();
    for (const [name, datei] of Object.entries(namen)) await expect(page.getByRole("dialog").getByRole("link", { name })).toHaveAttribute("href", datei);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("Die Landingpage bietet die Version an, die der Server nennt", async ({ page }) => {
  neusteVersion = "7.8.9";
  try {
    await page.goto(`${webserver}index.html`);
    await page.locator(".paket").click();
    await page.locator('[data-box="win"]').click();
    const akte = page.getByRole("dialog");
    await expect(page.locator('[data-box="win"]')).toContainText("7.8.9");
    await expect(akte.getByRole("link", { name: "Herunterladen" })).toHaveAttribute("href", /\/v7\.8\.9\/Turned-Setup-7\.8\.9\.exe$/);
  } finally {
    neusteVersion = "";
  }
});
