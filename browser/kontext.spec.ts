import type { Page } from "@playwright/test";
import { sessionSchema, type Gespraech, type Kontext, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, kategorieWaehlen, leiste, sessionMitAntwort, test } from "./fixtures";

// Ticket 174: der Reiter "Dokumente" neben dem Gespräch, siehe 04-oberflaeche.md, "Seitenbereiche", und 03-lernablauf.md,
// "Kontext abwählen". Plan, Gespräch und Kontext kommen abgefangen.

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

test("der Reiter Dokumente schaltet Dokumente erst nach der Warnung aus, an sofort, und der Kreis zeigt den Füllstand", async ({ person: { page } }) => {
  // Ticket 244: Den Schalter je Zeile gibt es nur mit der Einstellung "Kontext getrennt bestimmen".
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  expect((await page.request.patch("/api/ich", { headers: kopf, data: { kontextGetrennt: true } })).ok()).toBe(true);
  await page.reload();
  const dokument: Kontext["dokumente"][number] = {
    id: "00000000-0000-4000-8000-0000000000d1",
    kurz: "D1",
    dateiname: "Pharmakologie.pdf",
    art: "pdf",
    an: true,
    hinzugefuegt: false,
  };
  let stand: Kontext = { tokens: 85_000, grenze: 170_000, mitschriftAn: true, planAn: true, dokumente: [dokument], notizen: [], mitschriften: [] };
  const gesendet: unknown[] = [];
  await page.route("**/api/sessions/*/kontext", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { art: string; id: string; zustand: string };
      gesendet.push(body);
      stand = { ...stand, dokumente: [{ ...dokument, an: body.zustand === "an" }] };
    }
    await route.fulfill({ json: stand });
  });
  await sessionStarten(page);

  await expect(page.getByRole("img", { name: `${de["kontext.fuellstand.name"]}: 50 % voll` })).toBeVisible();
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true }).click();
  await expect(page.getByText(de["kontext.titel"])).toBeVisible();

  const schalter = page.getByRole("switch", { name: "Pharmakologie.pdf" });
  await expect(schalter).toHaveAttribute("aria-checked", "true");
  await schalter.click();
  await expect(page.getByText(de["kontext.warnung.grund"])).toBeVisible();
  expect(gesendet).toEqual([]);
  await page.getByRole("button", { name: de["kontext.abbrechen"] }).click();
  await expect(page.getByText(de["kontext.warnung.grund"])).toBeHidden();

  await schalter.click();
  await page.getByRole("button", { name: de["kontext.ausschalten"] }).click();
  await expect(schalter).toHaveAttribute("aria-checked", "false");
  await schalter.click();
  await expect(schalter).toHaveAttribute("aria-checked", "true");
  expect(gesendet).toEqual([
    { art: "dokument", id: dokument.id, zustand: "aus" },
    { art: "dokument", id: dokument.id, zustand: "an" },
  ]);
});

test("der Schalter Nach Plan im Reiter Plan schaltet nach der Warnung auf freies Lernen und wieder zurück (Ticket 180, 347)", async ({ person: { page } }) => {
  await sessionStarten(page);
  const planReiter = page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true });
  const antwortReiter = page.getByRole("tab", { name: de["schritt.reiter.antwort"], exact: true });
  await planReiter.click();
  const schalter = page.getByRole("switch", { name: de["session.diese_session"] });
  await expect(schalter).toHaveAttribute("aria-checked", "true");
  const frei = page.getByRole("textbox", { name: de["frei.eingabe"] });
  await expect(frei).toBeHidden();

  await schalter.click();
  await expect(page.getByText(de["session.diese_session_warnung_grund"])).toBeVisible();
  await page.getByRole("button", { name: de["kontext.ausschalten"] }).click();
  await expect(schalter).toHaveAttribute("aria-checked", "false");
  // Ticket 347: Statt des Pfads zeigt der Reiter, dass die Person frei lernt.
  await expect(page.getByText(de["session.plan_aus"])).toBeVisible();
  await antwortReiter.click();
  await expect(frei).toBeVisible();
  await planReiter.click();

  await schalter.click();
  await expect(schalter).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(de["session.plan_aus"])).toBeHidden();
  await antwortReiter.click();
  await expect(frei).toBeHidden();
  await expect(page.locator(".zug-frage")).toBeVisible();
});

test("Dokument hinzufügen öffnet die Suche im Vollbild; eine geholte Notiz steht danach unter Notizen in der Session (Ticket 200, 244)", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const { id } = (await (await page.request.post("/api/notizen", { headers: kopf, data: {} })).json()) as { id: string };
  const inhalt = [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Die Henle-Schleife konzentriert den Harn", styles: {} }], children: [] }];
  expect((await page.request.patch(`/api/notizen/${id}`, { headers: kopf, data: { titel: "Niere", inhalt } })).ok()).toBe(true);
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true }).click();

  await page.getByRole("button", { name: de["kontext.hinzufuegen"] }).click();
  const nav = leiste(page);
  await expect(nav.getByRole("button", { name: de["leiste.suche.klein"] })).toBeVisible();
  await expect(nav.getByRole("button", { name: de["upload.hochladen"] })).toBeVisible();
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("henle");
  await nav.getByRole("button", { name: `${de["leiste.suche.zur_session"]}: Niere` }).click();
  await expect(nav.getByText(de["leiste.suche.in_der_session"])).toBeVisible();
  // Ticket 207: Auch mit dem Filter "Nicht zugeordnet" und ohne Anfrage trägt jeder Treffer den Knopf oder "In der Session".
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("");
  await kategorieWaehlen(nav, de["leiste.nicht_zugeordnet"]);
  const lose = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await expect(lose.getByRole("listitem").filter({ hasText: "Niere" })).toContainText(de["leiste.suche.in_der_session"]);
  await nav.getByRole("button", { name: de["kontext.auswahl.fertig"] }).click();

  await expect(nav).toBeHidden();
  const notizen = page.getByRole("tabpanel").getByRole("region", { name: de["notizen.reiter.liste"] });
  await expect(notizen.getByRole("button", { name: "Niere", exact: true })).toBeVisible();
  await expect(notizen.getByRole("button", { name: `${de["kontext.entfernen"]}: Niere` })).toBeVisible();
});
