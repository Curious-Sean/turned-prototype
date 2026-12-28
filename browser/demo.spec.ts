import type { Page } from "@playwright/test";
import { gespraechSchema, sessionSchema, type Gespraech } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 493: die Demo des Hauptablaufs, von der Begrüssung bis zu den Karten zum Organisatorischen. Lernziele und Plan
// liefert der echte Server ohne Modell, weil das Thema nur Beispiel-PDFs hat. Turny ist im Browser-Test nicht erreichbar:
// Gespräch und Turnys Antworten kommen abgefangen.

/** Bilder für den Nutzer, nur wenn `TURNED_BILDER_493` gesetzt ist, mit der Breite aus `TURNED_BREITE_493`. */
const BILDER = process.env.TURNED_BILDER_493;
const BREITE = Number(process.env.TURNED_BREITE_493 ?? "1280");

const FRAGE = "Schreibe alles auf, was du über „Brot lagern“ weisst und wo du dich unsicher fühlst.";
const RUECKMELDUNG =
  "Gut beobachtet. Brot wird altbacken, weil die Stärke kristallisiert. [D1 S. 2]\n\n<frage>Warum bleibt Brot im Kühlschrank nicht frischer?</frage>";

/** Gespräch und Turnys Antworten statt des Modells. Jede Antwort der Person bekommt eine Rückmeldung mit Beleg. */
async function turnyAbfangen(page: Page) {
  const antworten: string[] = [];
  // Beim Abschliessen stellt Turny eine letzte Frage.
  await page.route("**/api/sessions/*/abschliessen", async (route) => {
    const text = "<frage>Wo lagerst du dein Brot ab morgen?</frage>";
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text, zeitpunkt: new Date().toISOString() } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const session = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/gespraech$/, "") })).json(),
    );
    const zeit = new Date().toISOString();
    const gespraech: Gespraech = {
      nachrichten: [
        ...(antworten.length > 0 ? [{ id: crypto.randomUUID(), rolle: "turny" as const, text: `<frage>${FRAGE}</frage>`, sicherheit: null, zeitpunkt: zeit }] : []),
        ...antworten.flatMap((text) => [
          { id: crypto.randomUUID(), rolle: "person" as const, text, sicherheit: 70 as const, zeitpunkt: zeit },
          { id: crypto.randomUUID(), rolle: "turny" as const, text: RUECKMELDUNG, sicherheit: null, zeitpunkt: zeit },
        ]),
      ],
      offen:
        antworten.length === 0
          ? { art: "einschaetzung", text: FRAGE }
          : { art: "erklaerung", text: "Warum bleibt Brot im Kühlschrank nicht frischer?" },
      dokumente: session.dokumentIds.map((id, i) => ({ kurz: `D${String(i + 1)}`, id, dateiname: "3 Brot lagern.pdf", art: "pdf" as const })),
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraechSchema.parse(gespraech) });
  });
  await page.route("**/api/sessions/*/turny", async (route) => {
    antworten.push((route.request().postDataJSON() as { text: string }).text);
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: RUECKMELDUNG, zeitpunkt: new Date().toISOString() } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text: RUECKMELDUNG })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
}

test("Die Demo führt von der Begrüssung über Thema, Session und Abschliessen bis zu den Karten zum Organisatorischen", async ({
  neuePerson: { page },
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: BREITE, height: BREITE < 600 ? 844 : 800 });
  let bild = 0;
  const knipsen = async (name: string) => {
    bild += 1;
    if (BILDER) await page.screenshot({ path: `${BILDER}/${String(BREITE)}-${String(bild).padStart(2, "0")}-${name}.png` });
  };
  await turnyAbfangen(page);
  const demo = page.getByRole("dialog", { name: de["demo.titel"] });
  const station = async (id: string) => {
    // Am Handy steht die Karte über einem Dialog knapp da, mit Titel und Aufgabe.
    await expect(demo).toContainText(de[`demo.${id}.titel` as keyof typeof de]);
    await page.waitForTimeout(400);
    await knipsen(id);
  };

  await page.getByRole("dialog", { name: de["begruessung.titel"] }).getByRole("button", { name: de["begruessung.starten"] }).click();
  // Ticket 515: Jede Station verlangt eine Handlung.
  await station("start");
  // Ticket 548: Ein gesperrter Klick zeigt die Meldung, jeder weitere neu. Der Hintergrund rollt nicht.
  const meldung = page.getByRole("status").filter({ hasText: de["demo.nicht_verfuegbar"] });
  const gesperrterKlick = () => page.mouse.click(BREITE / 2, 500);
  await gesperrterKlick();
  await expect(meldung).toBeVisible();
  await meldung.evaluate((el) => {
    el.setAttribute("data-alt", "1");
  });
  await gesperrterKlick();
  await expect(meldung).toBeVisible();
  await expect(meldung).not.toHaveAttribute("data-alt");
  await expect(meldung).toHaveCount(0);
  await page.evaluate(() => {
    document.body.style.minHeight = "3000px";
  });
  await page.mouse.wheel(0, 600);
  await page.keyboard.press("PageDown");
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.evaluate(() => {
    document.body.style.minHeight = "";
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await station("neuesThema");
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();

  const thema = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await station("thema");
  await thema.getByRole("textbox", { name: de["neues_thema.name"] }).fill(de["probe.thema"]);
  await thema.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await station("rahmen");
  await thema.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await station("material");
  // In der Demo sind die Beispiel-PDFs vorgewählt.
  await expect(thema.getByRole("checkbox", { name: de["probe.waehlen"] })).toBeChecked();
  await expect(demo).toContainText(de["demo.warten"]);
  await thema.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await station("lernziele");
  // Die mitgelieferten Lernziele stehen sofort da, ohne Turny.
  await expect(thema.getByText("Erklären, warum Brot austrocknet oder schimmelt.")).toBeVisible();
  await thema.getByRole("button", { name: de["neues_thema.anlegen"] }).click();

  await station("session");
  // Nach dem Neuladen geht die Demo an derselben Station weiter, und kein Hinweis erscheint.
  await page.reload();
  await expect(demo).toContainText(de["demo.session.titel"]);
  await expect(page.getByRole("dialog", { name: de["hinweis.session.titel"] })).toHaveCount(0);
  // Die Übersicht steht da, die Station zeigt auf das Thema.
  await page.locator(".themenkarte").click();
  await page.locator('[data-tour="neue-session"]').click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  // Vorgewählt sind nur der Auszug "Brot lagern" und seine drei Lernziele.
  await expect(dialog.getByText("3 Lernziele gewählt", { exact: false })).toBeVisible();
  await station("sessionWeiter");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await station("plan");
  await expect(demo).toContainText(de["demo.warten"]);
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await station("ablenkung");
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();

  const zug = page.getByRole("tabpanel");
  for (const [id, antwort] of [["antwort", "Brot wird trocken."], ["naechste", "Im Kühlschrank wird es schneller altbacken."]] as const) {
    await station(id);
    await expect(zug.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
    // Der Satz zum Regler steht erst, wenn der Regler dasteht. Am Handy ist die Karte eingeklappt.
    if (id === "antwort" && BREITE >= 600) await expect(demo).toContainText(de["demo.antwort.regler"]);
    await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("70");
    await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill(antwort);
    await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  }

  await station("beleg");
  await page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("button", { name: "S. 2", exact: true }).first().click();
  await station("ausschnitt");
  await page.locator(".beleg-ausschnitt").first().click();

  await station("pomodoro");
  await page.getByRole("button", { name: de["pomodoro.oeffnen"] }).click();
  const fenster = page.getByRole("dialog", { name: de["pomodoro.titel"] });
  await station("abschliessen");
  await fenster.getByRole("button", { name: de["abschluss.abschliessen"], exact: true }).click();
  await station("bestaetigen");
  await fenster.getByRole("dialog", { name: de["abschluss.frage"] }).getByRole("button", { name: de["abschluss.abschliessen"], exact: true }).click();

  // Ab hier arbeitet die Person frei: Nichts ist gesperrt. Der Abschluss selbst ist in abschluss.spec.ts geprüft.
  await station("zurueck");
  // Ticket 506: Die abgeschlossene Session steht in der Liste, auf die zeigt die Station, samt "Gross öffnen".
  await page.route("**/api/wiederholen/sessions", (route) => {
    const tage = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    return route.fulfill({
      json: [{
        id: crypto.randomUUID(), name: "Brot lagern", themaId: null, thema: "Brotbacken", datum: "2026-12-25", angelegtAm: tage(0), abgeschlossenAm: tage(0), faellig: tage(0),
        schritte: ["Brot lagern"], nacherzaehlungOffen: false, tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztNacherzaehlt: null,
      }],
    });
  });
  await page.locator(".kopf .marke").click();
  await expect(page.locator(".startkasten").getByRole("button", { name: de["leiste.suche.gross"] })).toBeVisible();

  for (const id of ["wiederholen", "leiste", "ordner", "termine"]) {
    await station(id);
    if (id === "leiste") {
      await page.getByRole("button", { name: de["kopf.menue"], exact: true }).click();
      continue;
    }
    await demo.getByRole("button", { name: de[id === "termine" ? "ablauf.weitere" : "demo.weiter"] }).click();
  }
  await expect(demo).toHaveCount(0);
  // Ticket 580: Der Verweis am Ende beendet die Demo und öffnet die Liste der Abläufe.
  await expect(page.getByRole("dialog", { name: de["ablauf.titel"] }).getByRole("listitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  // Was die Demo erklärt hat, gilt als gesehener Hinweis.
  await page.waitForTimeout(1500);
  await expect(page.locator(".hinweis-karte")).toHaveCount(0);

  // Aus der Hilfe startet die Demo neu.
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const einstellungen = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await einstellungen.getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();
  await einstellungen.getByRole("button", { name: de["hilfe.demo"] }).click();
  await expect(einstellungen).toHaveCount(0);
  await expect(demo).toContainText(de["demo.start.text"]);
});
