import type { Page, Route } from "@playwright/test";
import { sessionSchema, type Abschluss, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 27: Abschliessen, Nacherzählung und Reibungsfrage im Browser, mit den Entscheiden vom 14.12.2026. Turny ist
// nicht erreichbar: Plan und Gespräch vor dem Abschliessen kommen abgefangen. Danach liefert der echte Server das
// Gespräch. Die Session hat dort keinen Plan, also stellt Turny beim Abschliessen keine Frage mehr.

/** Stellt die Uhr der Seite, lädt neu und hält sie an. Danach laufen Timer nur mit `page.clock.runFor`. */
async function uhrStellen(page: Page) {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);
}

/** Startet eine Session ohne Thema. Bis zum Abschliessen kommt das Gespräch abgefangen, danach vom Server. */
async function sessionStarten(page: Page) {
  let abgeschlossen = false;
  await page.route("**/api/sessions/*/abschliessen", async (route) => {
    abgeschlossen = true;
    await route.fallback();
  });
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Das EKG", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    if (abgeschlossen) {
      await route.fallback();
      return;
    }
    const gespraech: Gespraech = {
      nachrichten: [],
      offen: { art: "einschaetzung", text: "Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst." },
      dokumente: [],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText("Schreibe alles auf, was du über „Das EKG“ weisst und wo du dich unsicher fühlst.")).toBeVisible();
}

async function abschliessen(page: Page) {
  // Ticket 252: "Abschliessen" steht im Fenster des Pomodoros.
  await page.getByRole("button", { name: de["pomodoro.oeffnen"] }).click();
  const fenster = page.getByRole("dialog", { name: de["pomodoro.titel"] });
  await expect(fenster.getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();
  await fenster.getByRole("button", { name: de["abschluss.abschliessen"], exact: true }).click();
  const frage = fenster.getByRole("dialog", { name: de["abschluss.frage"] });
  // "Zurück" nimmt die Rückfrage zurück, nichts ist abgeschlossen.
  await frage.getByRole("button", { name: de["abschluss.zurueck"] }).click();
  await expect(frage).toHaveCount(0);
  await fenster.getByRole("button", { name: de["abschluss.abschliessen"], exact: true }).click();
  await frage.getByRole("button", { name: de["abschluss.abschliessen"], exact: true }).click();
  await expect(fenster).toHaveCount(0);
  await expect(page.getByText(de["abschluss.schlussabruf"])).toBeVisible();
}

const weitermachen = (page: Page) => page.getByRole("region", { name: de["start.weitermachen"] });

/** Nacherzählung und Reibungsfrage überspringen. Danach ist die Session fertig, die Nacherzählung offen. */
async function beidesUeberspringen(page: Page) {
  await page.getByRole("button", { name: de["abschluss.ueberspringen"] }).click();
  await expect(page.getByText(de["abschluss.nacherzaehlung_uebersprungen"])).toBeVisible();
  await page.getByRole("button", { name: de["abschluss.reibung_ueberspringen"] }).click();
  await expect(page.getByText(de["abschluss.fertig_titel"])).toBeVisible();
}

test("Abschliessen startet die Nacherzählung, nach der Reibungsfrage steht der Pomodoro still", async ({ person: { page } }) => {
  await uhrStellen(page);
  await sessionStarten(page);
  await expect(page.getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();

  await abschliessen(page);

  // Während der Nacherzählung läuft die Session noch, und der Pomodoro mit ihr.
  await expect(page.getByRole("button", { name: de["pomodoro.anhalten"] })).toBeVisible();
  await page.getByRole("button", { name: de["pomodoro.oeffnen"] }).click();
  await expect(page.getByRole("dialog", { name: de["pomodoro.titel"] })).toBeVisible();
  await expect(page.getByTitle(de["abschluss.abschliessen_hilfe"])).toHaveCount(0);
  await page.getByRole("button", { name: de["pomodoro.oeffnen"] }).click();
  await beidesUeberspringen(page);
  await expect(page.getByRole("button", { name: de["pomodoro.starten"] })).toBeVisible();

  // Die übersprungene Nacherzählung ist gleich fällig und steht in der Liste.
  await page.getByRole("button", { name: de["abschluss.zur_uebersicht"] }).click();
  const eintrag = weitermachen(page).getByRole("listitem");
  await expect(eintrag).toHaveCount(1);
  await expect(eintrag.getByRole("button", { name: de["start.nacherzaehlen"] })).toBeVisible();
});

test("die übersprungene Nacherzählung lässt sich mit einer Skizze nachholen", async ({ person: { page } }) => {
  await sessionStarten(page);
  await abschliessen(page);
  await beidesUeberspringen(page);
  await page.getByRole("button", { name: de["abschluss.zur_uebersicht"] }).click();
  await weitermachen(page).getByRole("button", { name: de["start.nacherzaehlen"] }).click();

  await expect(page.getByText(de["abschluss.nachholen"])).toBeVisible();
  await expect(page.getByRole("button", { name: de["abschluss.ueberspringen"] })).toHaveCount(0);
  await page.getByRole("button", { name: de["abschluss.skizze"] }).click();
  const editor = page.getByRole("dialog", { name: de["skizze.titel"], exact: true });
  await editor.getByTestId("toolbar-rectangle").click({ force: true });
  const flaeche = await editor.locator("canvas.interactive").boundingBox();
  if (!flaeche) throw new Error("Zeichenfläche fehlt");
  await page.mouse.move(flaeche.x + 450, flaeche.y + 150);
  await page.mouse.down();
  await page.mouse.move(flaeche.x + 650, flaeche.y + 280, { steps: 8 });
  await page.mouse.up();
  await editor.getByRole("button", { name: de["skizze.senden"] }).click();
  await expect(page.getByText(de["abschluss.skizze_dabei"])).toBeVisible();

  // Turny ist nicht erreichbar: Die Bewertung kommt abgefangen, das Gespräch danach mit der Nacherzählung.
  let gesendet: unknown = null;
  let skizzeId = "";
  await page.route("**/api/sessions/*/nacherzaehlung", async (route: Route) => {
    gesendet = route.request().postDataJSON();
    skizzeId = (gesendet as { skizzeId: string }).skizzeId;
    const abschluss: Abschluss = {
      phase: "fertig",
      ausgelassen: [1],
      rueckmeldung: [{ nr: 1, name: "Das EKG", kam: "Die Ableitungen.", fehlte: "Nichts." }],
      nacherzaehlung: { text: null, skizzeId },
      nacherzaehlungOffen: false,
    };
    await page.route("**/api/sessions/*/gespraech", async (g) => {
      const echt = (await (await g.fetch()).json()) as Gespraech;
      await g.fulfill({ json: { ...echt, abschluss } });
    });
    await route.fulfill({ json: abschluss });
  });
  await page.getByRole("button", { name: de["abschluss.senden"] }).click();

  expect(gesendet).toEqual({ skizzeId });
  expect(skizzeId).not.toBe("");
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByRole("img", { name: de["abschluss.skizze_text"] })).toBeVisible();
  await expect(gespraech.getByText("Die Ableitungen.")).toBeVisible();
});

test("verlässt die Person die Session während der Nacherzählung, ist sie unterbrochen und geht dort weiter", async ({
  person: { page },
}) => {
  await sessionStarten(page);
  await abschliessen(page);

  await page.getByTitle(de["kopf.uebersicht"]).click();

  const eintrag = weitermachen(page);
  await expect(eintrag.getByRole("button", { name: de["start.fortsetzen"] })).toBeVisible();
  await eintrag.getByRole("button", { name: de["start.fortsetzen"] }).click();
  await expect(page.getByText(de["abschluss.schlussabruf"])).toBeVisible();
  await expect(page.getByRole("button", { name: de["abschluss.ueberspringen"] })).toBeVisible();
});
