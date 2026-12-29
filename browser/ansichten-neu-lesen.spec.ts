import type { Page } from "@playwright/test";
import { lernzielListeSchema, sessionSchema, themaSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, hochladenBisBereit, imThemaGross, kartenEinfuegen, kategorieWaehlen, leiste, leisteOeffnen, menuePunkt, sucheImVollbildOeffnen, test, TEXTSEITE } from "./fixtures";

// Ticket 667: Eine offene Ansicht liest neu, wenn die Person in der Seitenleiste etwas ändert, das sie zeigt.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function sessionAnlegen(page: Page, schwerpunkt: string): Promise<string> {
  const antwort = await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: null, schwerpunkt, dokumentIds: [] } });
  return sessionSchema.parse(await antwort.json()).id;
}

async function inhalteOeffnen(page: Page, art: "sessions" | "quellen") {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de[`leiste.inhalte.${art}`]}`) }).click();
  await expect(nav).toBeHidden();
  return page.getByRole("main");
}

/** Öffnet die Seitenleiste im Reiter "Ordner" und gibt die Zeile der Session zurück. */
async function sessionInLeiste(page: Page, name: string) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.ordner"] }).click();
  return nav.locator(".leiste-session").filter({ hasText: name });
}

async function leisteSchliessen(page: Page) {
  await leiste(page).getByRole("button", { name: de["leiste.schliessen"] }).click();
}

test("Inhalte und Papierkorb folgen dem, was die Person in der Seitenleiste umbenennt und löscht (Ticket 667)", async ({ person: { page } }) => {
  await sessionAnlegen(page, "Nachlast");
  const vorlast = await sessionAnlegen(page, "Vorlast");
  await page.evaluate((id) => {
    localStorage.setItem("turned.pomodoro.letzteSession", id);
  }, vorlast);
  await page.reload();

  const seite = await inhalteOeffnen(page, "sessions");
  await expect(seite.locator(".skizzen-karte")).toHaveCount(2);
  // Die Suche der Person bleibt beim neuen Lesen stehen.
  const suche = seite.getByRole("searchbox", { name: de["inhalte.suche.sessions"] });
  await suche.fill("last");

  let zeile = await sessionInLeiste(page, "Nachlast");
  await menuePunkt(zeile, de["leiste.session_umbenennen"]);
  await leiste(page).getByRole("textbox", { name: de["leiste.session_umbenennen"] }).fill("Pulslast");
  await leiste(page).getByRole("button", { name: de["leiste.ordner_umbenennen_fertig"] }).click();
  await expect(seite.locator(".skizzen-karte").filter({ hasText: "Pulslast" })).toHaveCount(1);

  zeile = leiste(page).locator(".leiste-session").filter({ hasText: "Pulslast" });
  await menuePunkt(zeile, de["leiste.session_loeschen"]);
  await zeile.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(seite.locator(".skizzen-karte")).toHaveCount(1);
  await expect(suche).toHaveValue("last");
  await leisteSchliessen(page);

  // Hier gelöscht, führt auch "Weiter" nicht mehr in die Session.
  await seite.locator(".skizzen-karte").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await seite.getByRole("alertdialog", { name: de["loeschen"] }).getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(seite.locator(".skizzen-karte")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("turned.pomodoro.letzteSession"))).toBeNull();

  await sessionAnlegen(page, "Kontraktilität");
  await (await leisteOeffnen(page)).getByRole("button", { name: de["papierkorb"] }).click();
  await expect(seite.getByRole("listitem")).toHaveCount(2);
  zeile = await sessionInLeiste(page, "Kontraktilität");
  await menuePunkt(zeile, de["leiste.session_loeschen"]);
  await zeile.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(seite.getByRole("listitem")).toHaveCount(3);
});

test("Quellen folgen einem Dokument, das die Person über die Suche löscht (Ticket 667)", async ({ person: { page } }) => {
  await hochladenBisBereit(page, "/api/dokumente", { name: "skript.pdf", buffer: pdfBauen([TEXTSEITE]) });
  await page.reload();
  const seite = await inhalteOeffnen(page, "quellen");
  await expect(seite.getByText("skript.pdf").first()).toBeVisible();

  const nav = await sucheImVollbildOeffnen(page);
  await kategorieWaehlen(nav, de["leiste.nicht_zugeordnet"]);
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await abschnitt.getByRole("button", { name: de["leiste.nicht_zugeordnet.loeschen"] }).click();
  await abschnitt.getByRole("alertdialog").getByRole("button", { name: de["leiste.nicht_zugeordnet.loeschen_ja"] }).click();
  await expect(abschnitt).toHaveText(de["leiste.suche.keine"]);
  await leisteSchliessen(page);
  await expect(seite.getByText("skript.pdf")).toHaveCount(0);
});

test('die Themenseite zeigt eine Karte aus "Neue Karteikarte" der Seitenleiste (Ticket 667)', async ({ person: { page } }) => {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } })).json());
  const ziele = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: { lernziele: [{ wortlaut: "die Nachlast erklären", denkstufe: "understand", erkennbarAn: "" }] },
      })
    ).json(),
  );
  await kartenEinfuegen(ziele, [{ frage: "Was ist die Vorlast?", antwort: "Die Dehnung der Kammer." }]);
  await page.route("**/api/themen/*/karten", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    return route.fulfill({ status: 201, json: await kartenEinfuegen(ziele, [{ frage: "Was ist die Nachlast?", antwort: "Der Widerstand." }]) });
  });
  await page.reload();
  let nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Herz", exact: true }).click();
  await imThemaGross(page, "karten");
  const karten = page.getByRole("region", { name: de["karten.titel"] });
  await expect(karten.getByRole("listitem")).toHaveCount(1);

  nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  const zeile = nav.locator(".zeile").filter({ has: page.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.karten"]}( \\d+)?$`) }) });
  await zeile.hover();
  await zeile.getByRole("button", { name: de["wiederholen.neue_karte"] }).click();
  const dialog = page.getByRole("dialog", { name: de["karten.erstellen"] });
  await dialog.getByRole("button", { name: de["karten.erstellen_anzahl"].replace("{anzahl}", "1"), exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(karten.getByRole("listitem")).toHaveCount(2);
});
