import type { Page } from "@playwright/test";
import { notizSchema, sessionSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, imViewerOeffnen, test, zurSessionHolen } from "./fixtures";

// Ticket 103: eigene Notizen neben dem Gespräch, seit Ticket 217 im Viewer, siehe 04-oberflaeche.md, "Seitenbereiche". Die Person öffnet und
// schreibt dort eigene Notizen und gibt sie Turny mit "An Turny schicken" zu lesen. Plan und Gespräch kommen
// abgefangen, Notizen und Kontext vom Server.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function sessionStarten(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "ACE-Hemmer", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [{ id: "00000000-0000-4000-8000-000000000002", rolle: "turny", text: "ACE-Hemmer senken die Nachlast.", sicherheit: null, zeitpunkt: new Date().toISOString() }],
      offen: { art: "lernzielfrage", text: "Was ändert sich für das Herz?", eigenschaften: [] },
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
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("ACE-Hemmer");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("ACE-Hemmer");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();
}

/** Wartet, bis eine Anfrage zum Speichern der Notiz mit `text` beantwortet ist. Vor dem Tippen aufrufen. */
function gespeichert(page: Page, text: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/api/notizen/") && (r.request().postData() ?? "").includes(text),
  );
}

test("im Viewer eine Notiz neu anlegen, schreiben und eine andere wählen", async ({ person: { page } }) => {
  const alt = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${alt.id}`, { headers: ursprung, data: { titel: "Vorlast" } });
  await sessionStarten(page);

  await zurSessionHolen(page, "Vorlast");
  const reiter = page.getByRole("tabpanel");
  await reiter.getByRole("button", { name: de["leiste.inhalte.neue_notiz"] }).click();
  const titel = reiter.getByRole("textbox", { name: de["notiz.titel"] });
  await expect(titel).toHaveValue("");
  const titelGespeichert = gespeichert(page, "Nachlast");
  await titel.fill("Nachlast");
  await titelGespeichert;
  const textGespeichert = gespeichert(page, "Widerstand der Aorta");
  await reiter.locator(".notiz-text [contenteditable='true']").click();
  await page.keyboard.type("Widerstand der Aorta");
  await textGespeichert;

  await reiter.getByRole("button", { name: de["viewer.zur_uebersicht"] }).click();
  await reiter.getByRole("button", { name: "Vorlast", exact: true }).click();
  await expect(titel).toHaveValue("Vorlast");
  // Die eben geschriebene Notiz steht in der Kopfzeile unter "Zuletzt geöffnet", mit ihrem neuen Titel.
  await reiter.getByRole("group", { name: de["viewer.zuletzt"] }).getByRole("button", { name: "Nachlast", exact: true }).click();
  await expect(titel).toHaveValue("Nachlast");
  await expect(reiter.locator(".notiz-text")).toContainText("Widerstand der Aorta");
});

test("mit Kontext getrennt bestimmen: eine ausgeschaltete Notiz bietet An Turny schicken, das schaltet sie wieder ein (Ticket 244)", async ({ person: { page } }) => {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel: "Merkzettel" } });
  expect((await page.request.patch("/api/ich", { headers: ursprung, data: { kontextGetrennt: true } })).ok()).toBe(true);
  await page.reload();
  await sessionStarten(page);
  await zurSessionHolen(page, "Merkzettel");

  // Was in der Session liegt, liest Turny: Die offene Notiz zeigt "Bei Turny" statt des Knopfs.
  const viewer = await imViewerOeffnen(page, "Merkzettel");
  await expect(page.getByText(de["notizen.reiter.bei_turny"])).toBeVisible();
  await expect(page.getByRole("button", { name: de["notizen.reiter.an_turny"] })).toBeHidden();

  await viewer.getByRole("button", { name: de["viewer.zur_uebersicht"] }).click();
  const schalter = page.getByRole("switch", { name: "Merkzettel" });
  await expect(schalter).toHaveAttribute("aria-checked", "true");
  await schalter.click();
  await page.getByRole("button", { name: de["kontext.ausschalten"] }).click();
  await expect(schalter).toHaveAttribute("aria-checked", "false");

  // Ausgeschaltet bietet die offene Notiz das Schicken wieder an, es schaltet die Notiz wieder ein.
  await viewer.getByRole("region", { name: de["notizen.reiter.liste"] }).getByRole("button", { name: "Merkzettel", exact: true }).click();
  await page.getByRole("button", { name: de["notizen.reiter.an_turny"] }).click();
  await viewer.getByRole("button", { name: de["viewer.zur_uebersicht"] }).click();
  await expect(schalter).toHaveAttribute("aria-checked", "true");
});
