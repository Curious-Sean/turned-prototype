import type { Page } from "@playwright/test";
import { kontextSchema, type Kontext } from "../src/shared/schemas";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 244: Die Übersicht des Viewers. Je Abschnitt ein Plus statt eines Textknopfs, die Abschnitte klappen ein, und
// im Standard liest Turny, was im Viewer liegt: Eine Zeile zeigt nur das Entfernen. Der Schalter je Zeile kommt mit der
// Einstellung "Kontext getrennt bestimmen" (03-lernablauf.md, "Kontext abwählen").

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

const DOKUMENT: Kontext["dokumente"][number] = {
  id: "00000000-0000-4000-8000-0000000000d1",
  kurz: "D1",
  dateiname: "Pharmakologie.pdf",
  art: "pdf",
  an: true,
  hinzugefuegt: false,
};

/** Fängt den Kontext der Session ab: ein Dokument aus dem Material. Gibt die gesendeten Änderungen zurück. */
async function kontextMitMaterial(page: Page, dokument = DOKUMENT): Promise<unknown[]> {
  let stand: Kontext = { tokens: null, grenze: 170_000, mitschriftAn: true, planAn: true, dokumente: [dokument], notizen: [], mitschriften: [] };
  const gesendet: unknown[] = [];
  await page.route("**/api/sessions/*/kontext", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { zustand: string };
      gesendet.push(body);
      stand = { ...stand, dokumente: body.zustand === "entfernt" ? [] : [{ ...dokument, an: body.zustand === "an" }] };
    }
    await route.fulfill({ json: stand });
  });
  return gesendet;
}

async function viewerOeffnen(page: Page) {
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true }).click();
  return page.getByRole("tabpanel");
}

test("das Plus bei Notizen legt eine Notiz an, die Turny sofort mitliest; fremde Notizen stehen nicht im Viewer", async ({ person: { page } }) => {
  const alt = (await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json()) as { id: string };
  await page.request.patch(`/api/notizen/${alt.id}`, { headers: ursprung, data: { titel: "Anderes Thema" } });
  const viewer = await viewerOeffnen(page);
  const notizen = viewer.getByRole("region", { name: de["notizen.reiter.liste"] });
  await expect(notizen.getByRole("button", { name: de["notizen.reiter.liste"] })).toContainText("0");
  await expect(viewer.getByRole("button", { name: "Anderes Thema" })).toBeHidden();

  const gelesen = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith("/kontext"));
  await notizen.getByRole("button", { name: de["leiste.inhalte.neue_notiz"] }).click();
  const kontext = kontextSchema.parse(await (await gelesen).json());
  expect(kontext.notizen).toMatchObject([{ an: true }]);
  await expect(viewer.getByRole("textbox", { name: de["notiz.titel"] })).toBeVisible();
  // Was Turny schon liest, bietet kein "An Turny schicken" mehr an.
  await expect(page.getByRole("button", { name: de["notizen.reiter.an_turny"] })).toBeHidden();

  await viewer.getByRole("button", { name: de["viewer.zur_uebersicht"] }).click();
  await expect(notizen.getByRole("button", { name: de["notizen.reiter.liste"] })).toContainText("1");
  await expect(notizen.getByRole("switch")).toHaveCount(0);
});

test("ein Abschnitt klappt ein, zeigt die Anzahl und bleibt eingeklappt, wenn die Person den Viewer wieder öffnet", async ({ person: { page } }) => {
  await kontextMitMaterial(page);
  const viewer = await viewerOeffnen(page);
  const kopf = viewer.getByRole("region", { name: de["kontext.titel"] }).getByRole("button", { name: de["kontext.titel"] });
  await expect(kopf).toContainText("1");
  await expect(kopf).toHaveAttribute("aria-expanded", "true");
  await kopf.click();
  await expect(kopf).toHaveAttribute("aria-expanded", "false");
  await expect(viewer.getByRole("button", { name: "Pharmakologie.pdf", exact: true })).toBeHidden();

  await page.getByRole("tab", { name: de["schritt.reiter.antwort"], exact: true }).click();
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true }).click();
  await expect(kopf).toHaveAttribute("aria-expanded", "false");
  await expect(viewer.getByRole("button", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();
});

test("im Standard zeigt eine Zeile nur das Entfernen; es gilt erst nach der Warnung", async ({ person: { page } }) => {
  const gesendet = await kontextMitMaterial(page);
  const viewer = await viewerOeffnen(page);
  await expect(viewer.getByRole("switch", { name: "Pharmakologie.pdf" })).toHaveCount(0);
  // Die Mitschrift der Session lässt sich nicht entfernen, sie behält ihren Schalter.
  await expect(viewer.getByRole("switch", { name: de["mitschrift.name"] })).toBeVisible();

  await viewer.getByRole("button", { name: `${de["kontext.entfernen"]}: Pharmakologie.pdf` }).click();
  await expect(page.getByText(de["kontext.warnung.entfernen_grund"])).toBeVisible();
  expect(gesendet).toEqual([]);
  await viewer.getByRole("alert").getByRole("button", { name: de["kontext.entfernen"], exact: true }).click();
  await expect(viewer.getByRole("button", { name: "Pharmakologie.pdf", exact: true })).toBeHidden();
  expect(gesendet).toEqual([{ art: "dokument", id: DOKUMENT.id, zustand: "entfernt" }]);
});

test("was in einer bestehenden Session aus ist, bleibt aus und zeigt den Schalter, bis die Person es einschaltet", async ({ person: { page } }) => {
  await kontextMitMaterial(page, { ...DOKUMENT, an: false });
  const viewer = await viewerOeffnen(page);
  const schalter = viewer.getByRole("switch", { name: "Pharmakologie.pdf" });
  await expect(schalter).toHaveAttribute("aria-checked", "false");
  await schalter.click();
  await expect(schalter).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: "Pharmakologie.pdf", exact: true })).toBeVisible();
});

test("mit der Einstellung Kontext getrennt bestimmen trägt jede Zeile den Schalter", async ({ person: { page } }) => {
  expect((await page.request.patch("/api/ich", { headers: ursprung, data: { kontextGetrennt: true } })).ok()).toBe(true);
  await page.reload();
  await kontextMitMaterial(page);
  const viewer = await viewerOeffnen(page);
  const schalter = viewer.getByRole("switch", { name: "Pharmakologie.pdf" });
  await expect(schalter).toHaveAttribute("aria-checked", "true");
  await expect(schalter).toHaveAttribute("title", de["kontext.schalter_hilfe"]);
});

// Ticket 372: Im geöffneten Eintrag steht kein zweiter Schalter. Ist der Schalter eines Eintrags aus, steht daneben ein
// Kreuz, das ihn nach derselben Warnung ganz aus der Session nimmt (04-oberflaeche.md, "Geöffneter Eintrag und Kontext").

test("die geöffnete Mitschrift zeigt keinen zweiten Schalter", async ({ person: { page } }) => {
  const viewer = await viewerOeffnen(page);
  await expect(viewer.getByRole("switch", { name: de["mitschrift.name"] })).toHaveCount(1);
  await viewer.getByRole("button", { name: de["viewer.mitschrift_eintrag"] }).click();
  await expect(viewer.getByRole("heading", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();
  await expect(viewer.getByRole("switch")).toHaveCount(0);
});

test("eine geöffnete Notiz, die aus ist, trägt ein Kreuz, das sie nach der Warnung aus der Session nimmt", async ({ person: { page } }) => {
  const notiz = (await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json()) as { id: string };
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel: "Niere" } });
  let stand: Kontext = { tokens: null, grenze: 170_000, mitschriftAn: true, planAn: true, dokumente: [], notizen: [{ id: notiz.id, titel: "Niere", an: false }], mitschriften: [] };
  const gesendet: unknown[] = [];
  await page.route("**/api/sessions/*/kontext", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { zustand: string };
      gesendet.push(body);
      if (body.zustand === "entfernt") stand = { ...stand, notizen: [] };
    }
    await route.fulfill({ json: stand });
  });
  const viewer = await viewerOeffnen(page);
  await viewer.getByRole("button", { name: "Niere", exact: true }).click();
  const kopf = viewer.locator(".viewer-kopf");
  await expect(viewer.getByRole("switch")).toHaveCount(0);

  await kopf.getByRole("button", { name: `${de["kontext.entfernen"]}: Niere` }).click();
  await expect(page.getByText(de["kontext.warnung.entfernen_grund"])).toBeVisible();
  expect(gesendet).toEqual([]);
  await viewer.getByRole("alert").getByRole("button", { name: de["kontext.entfernen"], exact: true }).click();
  expect(gesendet).toEqual([{ art: "notiz", id: notiz.id, zustand: "entfernt" }]);
});

test("eine geöffnete Notiz, die an ist, trägt kein Kreuz", async ({ person: { page } }) => {
  const viewer = await viewerOeffnen(page);
  await viewer.getByRole("button", { name: de["leiste.inhalte.neue_notiz"] }).click();
  await expect(viewer.getByRole("textbox", { name: de["notiz.titel"] })).toBeVisible();
  await expect(viewer.locator(".viewer-kopf").getByRole("button", { name: new RegExp(`^${de["kontext.entfernen"]}`) })).toHaveCount(0);
});
